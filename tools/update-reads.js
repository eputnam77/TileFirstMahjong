// The engine's reads of fixed positions, kept in test/fixtures/reads.json so a
// change to the engine or the card shows what it does to the coach's advice.
// After a change you meant to make, run this and look at the difference:
//   node tools/update-reads.js
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { playGame } from './play.js';
import { viewOf } from '../src/game.js';
import { analyze } from '../src/evaluate.js';

// Six decisions from each of four games, early to late. Rounded: Math.exp and
// the like may differ in the last places from one JavaScript engine to another.
export function reads() {
  const out = {};
  for (let seed = 700; seed < 704; seed++) {
    const views = [];
    playGame(seed, [1, 2, 1, 2], s => { if (s.phase === 'pass' || s.phase === 'discard') views.push(viewOf(s, s.phase === 'pass' ? seed % 4 : s.turn)); });
    for (let i = 0; i < 6; i++) {
      const v = views[Math.floor(i * (views.length - 1) / 5)], [best] = analyze(v, { samples: 200 }).moves;
      out[`game ${seed}, seq ${v.seq}, seat ${v.seat}`] = { best: best.key, chance: +best.p.toFixed(3), line: best.lines[0] ? best.lines[0].hand.line.id : null };
    }
  }
  return out;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = resolve(import.meta.dirname, '../test/fixtures');
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, 'reads.json'), `${JSON.stringify(reads(), null, 1)}\n`);
}

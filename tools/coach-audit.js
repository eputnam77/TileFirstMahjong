// Checks the coach's grades. At decisions from Magpie's games it grades every
// choice as the page would, then again from a deep read with other shuffles.
//   node tools/coach-audit.js [seconds]   default 45
// Prints how the choices are graded, how often a "mistake" holds up, how often
// a "best" or "good" one turns out to be a mistake, and how long a read takes.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { playGame } from './play.js';
import { viewOf } from '../src/game.js';
import { analyze } from '../src/evaluate.js';
import { gradeMove, GRADES, isMistake, hintsFor } from '../src/coach.js';

const DEEP = 4000;
if (!isMainThread) {
  const { until, start, stride } = workerData, out = { grades: {}, flagged: 0, held: 0, fine: 0, slipped: 0, hints: 0, badHints: 0, ms: 0, slow: 0, reads: 0 };
  for (let n = start; Date.now() < until; n += stride) {
    const spots = [];
    playGame(70000 + n, [2, 2, 2, 2], s => { if (s.phase !== 'vote') spots.push(s); });
    // A few decisions from each game, spread out.
    for (let i = n % 7; i < spots.length && Date.now() < until; i += 11) {
      const s = spots[i], seat = s.phase === 'discard' ? s.turn : s.phase === 'call' ? (s.last.seat + 1) % 4 : n % 4, view = viewOf(s, seat);
      const t = performance.now(), an = analyze(view), ms = performance.now() - t;
      if (an.moves.length < 2) continue;
      out.reads++; out.ms += ms; out.slow = Math.max(out.slow, ms);
      const kind = out.grades[view.phase] ||= {}, deep = analyze(view, { samples: DEEP, salt: 1, also: an.moves.filter(m => m.move.type === 'give').map(m => m.move) });
      for (const m of an.moves) {
        const g = gradeMove(an, m.move).key, d = gradeMove(deep, m.move);
        kind[g] = (kind[g] || 0) + 1;
        if (isMistake(g)) { out.flagged++; if (d.key !== 'best' && d.key !== 'good') out.held++; } else if (g !== 'inaccuracy') { out.fine++; if (isMistake(d.key)) out.slipped++; }
      }
      for (const h of hintsFor(an, view)) { out.hints++; if (isMistake(gradeMove(deep, h.move).key)) out.badHints++; }
    }
  }
  parentPort.postMessage(out);
} else {
  const until = Date.now() + (+process.argv[2] || 45) * 1000, stride = Math.max(1, Math.min(12, Math.floor(availableParallelism() / 2)));
  const parts = await Promise.all(Array.from({ length: stride }, (_, start) => new Promise((ok, bad) => { const w = new Worker(new URL(import.meta.url), { workerData: { until, start, stride } }); w.on('message', ok); w.on('error', bad); })));
  const sum = k => parts.reduce((s, p) => s + p[k], 0), pct = (a, b) => `${a}/${b} (${(100 * a / b).toFixed(1)}%)`;
  for (const phase of ['pass', 'courtesy', 'discard', 'call']) {
    const n = GRADES.map(g => parts.reduce((s, p) => s + (p.grades[phase]?.[g.key] || 0), 0)), all = n.reduce((a, b) => a + b, 0);
    console.log(`${phase}: ${GRADES.map((g, i) => `${g.label} ${(100 * n[i] / all).toFixed(0)}%`).join(', ')} of ${all} choices`);
  }
  console.log(`flagged as a mistake, and not fine on a deep read: ${pct(sum('held'), sum('flagged'))}`);
  console.log(`called best or good, but a mistake on a deep read: ${pct(sum('slipped'), sum('fine'))}`);
  console.log(`shown as a best move, but a mistake on a deep read: ${pct(sum('badHints'), sum('hints'))}`);
  console.log(`a read takes ${(sum('ms') / sum('reads')).toFixed(0)} ms on average, ${Math.max(...parts.map(p => p.slow)).toFixed(0)} ms at most, over ${sum('reads')} decisions`);
}

// Level against level: two seats each, places swapped every game. Runs on
// several processes for about a minute.
//   node tools/levels.js [seconds] [low high]   default: 50, every neighboring pair
// Prints each side's share of the games somebody won, and for the last pair
// how often a game is still going by tiles left in the wall (evaluate.js GOING).
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { playGame } from './play.js';
import { LEVELS } from '../src/ai.js';

if (!isMainThread) {
  const { pairs, until, start, stride } = workerData, tally = pairs.map(() => ({ games: 0, low: 0, high: 0, wall: 0, lines: {}, ends: Array(11).fill(0) }));
  for (let n = start; Date.now() < until; n += stride) {
    pairs.forEach(([low, high], i) => {
      if (Date.now() > until) return;
      const flip = Math.floor(n / 4) % 2, levels = [0, 1, 2, 3].map(s => (s + flip) % 2 ? high : low);
      const s = playGame(1000 + n, levels), t = tally[i];
      t.games++;
      if (s.result.wall) t.wall++;
      else { t[levels[s.result.winner] === high ? 'high' : 'low']++; t.lines[s.result.line] = (t.lines[s.result.line] || 0) + 1; t.ends[Math.ceil(s.wall.length / 10)]++; }
    });
  }
  parentPort.postMessage(tally);
} else {
  const [seconds = 50, low, high] = process.argv.slice(2).map(Number);
  const pairs = high === undefined ? LEVELS.slice(1).map((_, i) => [i, i + 1]) : [[low, high]];
  const stride = Math.max(1, Math.min(12, Math.floor(availableParallelism() / 2))), until = Date.now() + seconds * 1000;
  const parts = await Promise.all(Array.from({ length: stride }, (_, start) => new Promise((ok, bad) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { pairs, until, start, stride } });
    w.on('message', ok); w.on('error', bad);
  })));
  pairs.forEach(([a, b], i) => {
    const sum = k => parts.reduce((s, p) => s + p[i][k], 0), games = sum('games'), h = sum('high'), l = sum('low'), n = h + l;
    const share = h / n, margin = 1.96 * Math.sqrt(share * (1 - share) / n);
    console.log(`${LEVELS[b].name} against ${LEVELS[a].name}: ${h}-${l}, ${(100 * share).toFixed(1)}% ± ${(100 * margin).toFixed(1)} of ${n} won games (${games} played, ${(100 * sum('wall') / games).toFixed(0)}% wall games)`);
    if (i === pairs.length - 1) {
      let left = games;
      const ends = Array.from({ length: 11 }, (_, k) => parts.reduce((s, p) => s + p[i].ends[k], 0)), still = Array(11).fill(1);
      for (let k = 10; k >= 0; k--) { left -= ends[k]; still[Math.max(0, k - 1)] = +(left / games).toFixed(2); }
      console.log(`  still going at 0, 10, ... tiles left: ${still.join(' ')}`);
      const lines = {};
      for (const p of parts) for (const [k, v] of Object.entries(p[i].lines)) lines[k] = (lines[k] || 0) + v;
      console.log(`  won with: ${Object.entries(lines).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    }
  });
}

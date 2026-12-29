// Whether the chance to win the coach reports comes true: Crane plays itself,
// and each best choice's chance is compared with how that seat's game ended.
//   node tools/calibrate.js [seconds] [level 0-4]   default: 40 3
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { playGame } from './play.js';
import { viewOf } from '../src/game.js';
import { analyze } from '../src/evaluate.js';

if (!isMainThread) {
  const { until, start, stride, level } = workerData, bins = Array.from({ length: 20 }, () => [0, 0, 0]);
  for (let n = start; Date.now() < until; n += stride) {
    const seen = [];
    const end = playGame(50000 + n, Array(4).fill(level), s => {
      if (s.phase === 'discard' && s.seq % 3 === 0) seen.push([s.turn, analyze(viewOf(s, s.turn), { samples: 100 }).moves[0].p]);
    });
    for (const [seat, p] of seen) { const b = bins[Math.min(19, Math.floor(Math.sqrt(p) * 20))]; b[0]++; b[1] += p; if (end.result.winner === seat) b[2]++; }
  }
  parentPort.postMessage(bins);
} else {
  const seconds = +(process.argv[2] || 40), level = +(process.argv[3] || 3), stride = Math.max(1, Math.min(12, Math.floor(availableParallelism() / 2)));
  const until = Date.now() + seconds * 1000;
  const parts = await Promise.all(Array.from({ length: stride }, (_, start) => new Promise((ok, bad) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { until, start, stride, level } });
    w.on('message', ok); w.on('error', bad);
  })));
  console.log('said    came true   times');
  for (let i = 0; i < 20; i++) {
    const [n, p, w] = [0, 1, 2].map(k => parts.reduce((s, b) => s + b[i][k], 0));
    if (n) console.log(`${(100 * p / n).toFixed(1).padStart(3)}%    ${(100 * w / n).toFixed(0).padStart(3)}%       ${n}`);
  }
}

// The engine as the page uses it: asks go to a Web Worker, and if that can't
// run, the same code runs here instead. An answer is a plain read or move.
import { analyze, handById } from './evaluate.js';
import { choose } from './ai.js';

// A read crosses from the worker with hands named by number.
export const pack = an => ({ ...an, moves: an.moves.map(m => ({ ...m, lines: m.lines.map(l => ({ p: l.p, hand: l.hand.id })) })) });
export const unpack = an => ({ ...an, moves: an.moves.map(m => ({ ...m, lines: m.lines.map(l => ({ p: l.p, hand: handById(l.hand) })) })) });
export const answer = ({ kind, view, options, level }) => kind === 'analyze' ? pack(analyze(view, options)) : choose(view, level);

export function createEngine(makeWorker) {
  let worker = null, next = 1;
  const waiting = new Map();
  const local = job => Promise.resolve().then(() => answer(job));
  const giveUp = () => { worker = null; for (const { job, done } of waiting.values()) local(job).then(done); waiting.clear(); };
  try {
    worker = makeWorker();
    worker.onmessage = ({ data }) => {
      const w = waiting.get(data.id);
      if (!w) return;
      waiting.delete(data.id);
      if (data.error) local(w.job).then(w.done); else w.done(data.result);
    };
    worker.onerror = giveUp;
  } catch { worker = null; }
  const ask = job => worker ? new Promise(done => { const id = next++; waiting.set(id, { job, done }); worker.postMessage({ id, job }); }) : local(job);
  return {
    analyze: (view, options) => ask({ kind: 'analyze', view, options }).then(unpack),
    choose: (view, level) => ask({ kind: 'choose', view, level }),
  };
}

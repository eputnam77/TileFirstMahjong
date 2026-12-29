// The engine as the page uses it: asks go to a Web Worker, and if that can't
// run, or goes quiet, the same code runs here instead. Every request ends in an
// answer or an EngineError. An answer is a plain read or move.
import { analyze, handById } from './evaluate.js';
import { choose } from './ai.js';
import { EngineError } from './errors.js';

// A read crosses from the worker with hands named by number.
export const pack = an => ({ ...an, moves: an.moves.map(m => ({ ...m, lines: m.lines.map(l => ({ p: l.p, hand: l.hand.id })) })) });
export const unpack = an => ({ ...an, moves: an.moves.map(m => ({ ...m, lines: m.lines.map(l => ({ p: l.p, hand: handById(l.hand) })) })) });
export const answer = ({ kind, view, options, level }) => kind === 'analyze' ? pack(analyze(view, options)) : choose(view, level);

// The longest to wait for the worker. A read takes a fraction of a second, and
// trainer.js lets a move through unchecked after 12.
const LIMIT_MS = 10000;

/** @param {() => any} makeWorker @param {{ limit?: number, onGiveUp?: (why: string) => void }} [options] @returns {import('./types.js').Engine} */
export function createEngine(makeWorker, { limit = LIMIT_MS, onGiveUp = () => {} } = {}) {
  let worker = null, next = 1;
  const waiting = new Map();
  const local = job => Promise.resolve().then(() => answer(job)).catch(error => { throw new EngineError(`The engine couldn't answer (${job.kind}): ${error.message}`, { cause: error }); });
  const take = id => { const w = waiting.get(id); if (w) { waiting.delete(id); clearTimeout(w.timer); } return w; };
  const here = w => local(w.job).then(w.done, w.fail);
  // For good: a worker that failed once isn't trusted again.
  const giveUp = why => {
    if (!worker) return;
    onGiveUp(why);
    const old = worker;
    worker = null;
    if (old && old.terminate) old.terminate();
    for (const id of [...waiting.keys()]) here(take(id));
  };
  try {
    worker = makeWorker();
    worker.onmessage = ({ data }) => {
      const w = take(data.id);
      if (!w) return;
      if (data.error) here(w); else w.done(data.result);
    };
    worker.onerror = () => giveUp('stopped');
    worker.onmessageerror = () => giveUp('unreadable answer');
  } catch { worker = null; }
  const ask = job => worker ? new Promise((done, fail) => {
    const id = next++;
    waiting.set(id, { job, done, fail, timer: setTimeout(() => giveUp('no answer in time'), limit) });
    try { worker.postMessage({ id, job }); } catch { giveUp('request refused'); }
  }) : local(job);
  return {
    analyze: (view, options) => ask({ kind: 'analyze', view, options }).then(unpack),
    choose: (view, level) => ask({ kind: 'choose', view, level }),
  };
}

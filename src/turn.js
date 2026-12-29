// One coached decision, as a reducer: the coach asks, the player proposes a
// move, a serious mistake is challenged, and then the move is made. Adapted
// from GoYomi's turn.js.
//
//   waiting -> reading -> asking -> choosing -> after -> checking -> playing
//                                      ^     (if planned)   |
//                                      +---- challenged <---+
//
// It never touches the game or the engine: trainer.js does. Events that don't
// fit the stage do nothing, and late answers name the decision they're for
// (node). Pure.
import { gradeAnswer, afterQuestion } from './questions.js';
import { MAX_CHALLENGES } from './challenge.js';
import { keyOf } from './evaluate.js';

/** @type {Readonly<import('./types.js').Turn>} */
export const initialTurn = Object.freeze({
  stage: 'waiting', node: null,
  questions: [],     // still to ask before the move, the current one first
  after: false,      // whether to ask about the move once it's on the table
  afterAsked: null, response: null, answers: [], expected: null,
  clue: null,        // "Give me a clue", kept as the record of asking
  showed: false,     // whether the best moves were shown
  proposal: null, attempts: [], challenge: null,
  recent: [],        // steps asked in each of the last two decisions
});

export const currentQuestion = t => t.stage === 'asking' ? t.questions[0] || null : t.stage === 'after' ? t.afterAsked : null;
export const canPropose = t => ['reading', 'choosing', 'challenged'].includes(t.stage) || (t.stage === 'asking' && t.questions[0].input === 'choice');
export const canAskHelp = t => ['asking', 'choosing', 'challenged'].includes(t.stage);

function advance(t, { result, text = '' }) {
  const [q, ...questions] = t.questions;
  return { ...t, stage: questions.length ? 'asking' : 'choosing', questions, response: text ? { result, text } : null, answers: [...t.answers, { step: q.step, result }] };
}
function submit(t, answer) {
  if (t.stage === 'after') return { ...t, stage: 'checking', afterAsked: null, after: false, expected: { question: t.afterAsked, answer } };
  return advance(t, gradeAnswer(t.questions[0], answer));
}
const skipAll = t => ({ ...t, stage: 'choosing', questions: [], answers: [...t.answers, ...t.questions.map(q => ({ step: q.step, result: 'skipped' }))] });

const handlers = {
  WAIT: t => ({ ...initialTurn, recent: t.recent }),
  // quiet: moves are still checked, but nothing is asked.
  STARTED: (t, { node, quiet = false }) => ({ ...initialTurn, recent: t.recent, stage: quiet ? 'choosing' : 'reading', node }),
  READ: (t, { node, questions, after }) => t.stage === 'reading' && node === t.node ? { ...t, stage: questions.length ? 'asking' : 'choosing', questions, after } : t,
  TILE: (t, { tile }) => { const q = currentQuestion(t); return q && q.input === 'tile' ? submit(t, { items: [tile] }) : t; },
  CHOSE: (t, { value }) => { const q = currentQuestion(t); return q && q.input === 'choice' && q.choices.some(c => c.value === value) ? submit(t, { value }) : t; },
  SKIPPED: t => {
    if (t.stage === 'after') return { ...t, stage: 'checking', after: false, answers: [...t.answers, { step: t.afterAsked.step, result: 'skipped' }], afterAsked: null };
    return t.stage === 'asking' ? advance(t, { result: 'skipped' }) : t;
  },
  // Help skips the questions left, so it can't answer them.
  HELPED: (t, { clue = t.clue, showed = t.showed }) => canAskHelp(t) ? { ...(t.stage === 'asking' ? skipAll(t) : t), response: null, clue, showed } : t,
  PROPOSED: (t, { move }) => {
    if (!canPropose(t)) return t;
    const s = t.stage === 'asking' ? skipAll(t) : t, ask = s.after && !s.attempts.length ? afterQuestion(move) : null;
    return { ...s, stage: ask ? 'after' : 'checking', afterAsked: ask, proposal: move, response: null, challenge: null, expected: null };
  },
  WITHDRAWN: t => t.stage === 'after' || t.stage === 'checking' ? { ...t, stage: 'choosing', proposal: null, afterAsked: null, expected: null } : t,
  // check: challenge.js priceMove, or null when the move couldn't be read.
  CHECKED: (t, { node, check, challenge = null }) => {
    if (t.stage !== 'checking' || node !== t.node || (check && check.key !== keyOf(t.proposal))) return t;
    const attempts = check ? [...t.attempts, check] : t.attempts;
    return challenge && attempts.length <= MAX_CHALLENGES ? { ...t, stage: 'challenged', attempts, challenge } : { ...t, stage: 'playing', attempts, challenge: null };
  },
  INSISTED: t => t.stage === 'challenged' || t.stage === 'checking' ? { ...t, stage: 'playing', challenge: null } : t,
  PLAYED: t => t.stage === 'playing' ? { ...initialTurn, recent: [t.answers.map(a => a.step).concat(t.expected ? t.expected.question.step : []), ...t.recent].slice(0, 2) } : t,
};
/** @type {(t: import('./types.js').Turn, event: any) => import('./types.js').Turn} */
export const turnReducer = (t, event) => handlers[event.type] ? handlers[event.type](t, event) : t;

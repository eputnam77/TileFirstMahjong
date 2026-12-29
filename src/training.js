// Adapted from GoYomi's training.js.
// What the coach remembers: one row per coached turn, and what the rows add up
// to: which questions to ask more, and the one thing to work on next. Only the
// rows are stored; the rest is worked out each time. Pure but for the store.
import { STEPS } from './questions.js';

const KEY = 'tileFirst.training.v1';
const KEPT = 900;    // rows stored: about thirty games
const RECENT = 80;   // turns that count as "lately": about three games

// Every field read below is checked: a damaged row is dropped, or it would stop
// the game from starting each time the page opens.
const isObject = v => !!v && typeof v === 'object';
const isChoice = c => c == null || (isObject(c) && typeof c.grade === 'string');
const isRow = r => isObject(r) && typeof r.id === 'string' && typeof r.game === 'string' && Number.isFinite(r.at)
  && isChoice(r.first) && isChoice(r.played) && (r.missed == null || typeof r.missed === 'string')
  && Array.isArray(r.answers) && r.answers.every(a => isObject(a) && typeof a.step === 'string' && typeof a.result === 'string');

// storage: storage.js safeStorage. A full or blocked one only forgets.
export function trainingStore(storage) {
  let rows = [];
  try { const d = JSON.parse(storage.getItem(KEY)); if (Array.isArray(d)) rows = d.filter(isRow); } catch { /* none, or junk */ }
  const write = () => { try { storage.setItem(KEY, JSON.stringify(rows)); } catch { /* kept until the page closes */ } };
  return {
    get rows() { return rows; },
    // The first try at a turn is what counts: a replay after a take back isn't added.
    add(row) { if (!rows.some(r => r.id === row.id)) { rows = [...rows, row].slice(-KEPT); write(); } },
    clear() { rows = []; write(); },
  };
}

// turn: turn.js state in its "playing" stage. missed: the habit that would
// have caught a mistake in the first choice, or null. prediction: the result
// of the 'after' question, if it can be judged.
export function recordTurn(turn, { game, seq, at, missed, prediction }) {
  const [first] = turn.attempts, last = turn.attempts.at(-1) || null;
  const brief = c => c ? { move: c.key, grade: c.grade.key, loss: Math.round(c.grade.loss * 1000) / 1000 } : null;
  return { id: `${game}|${seq}`, game, seq, at, first: brief(first), played: brief(last), tries: turn.attempts.length, missed,
    helped: !!turn.clue || turn.showed, answers: [...turn.answers, ...(turn.expected && prediction ? [{ step: turn.expected.question.step, result: prediction }] : [])] };
}

// Per step: how often it was answered, and how much was missed. A mistake in a
// real game says more than a wrong answer to a question.
const MISSED = { wrong: 1, partial: 0.5 };
function tally(rows) {
  const out = Object.fromEntries(Object.keys(STEPS).map(step => [step, { step, right: 0, answered: 0, mistakes: 0, missed: 0 }]));
  for (const r of rows) {
    if (out[r.missed]) { out[r.missed].mistakes++; out[r.missed].missed += 2; }
    for (const { step, result } of r.answers) {
      // Advice and skips say nothing about what the player can do.
      if (!out[step] || !['right', 'partial', 'wrong'].includes(result)) continue;
      out[step].answered++;
      if (result === 'right') out[step].right++;
      out[step].missed += MISSED[result] || 0;
    }
  }
  return out;
}

// How much more to ask about each step: 1 is normal, up to 4 for one often
// missed. Right answers bring it down.
export const missWeights = rows => Object.fromEntries(Object.values(tally(rows.slice(-RECENT)))
  .map(({ step, right, missed }) => [step, 1 + 3 * missed / (missed + right + 3)]));

function mostMissed(rows) {
  const worst = Object.values(tally(rows)).sort((a, b) => b.missed - a.missed)[0];
  return worst.missed > 0 ? worst.step : null;
}

// The one thing to work on: from this game, or if it went well, from lately.
export function focusAfter(rows, game) {
  const step = mostMissed(rows.filter(r => r.game === game)) || mostMissed(rows.slice(-RECENT));
  return step ? { step, ...STEPS[step] } : null;
}

// What to open a game with: what the game before it showed.
export function focusFor(rows, game) {
  const earlier = rows.filter(r => r.game !== game);
  return earlier.length ? focusAfter(earlier, earlier.at(-1).game) : null;
}

const isMistake = r => !!r.first && ['mistake', 'blunder'].includes(r.first.grade);
const rate = rows => 10 * rows.filter(isMistake).length / rows.length;

// A game's review, or null when none of its turns were coached. rate: first
// choices that were mistakes, per ten moves; before: the same for up to five
// earlier games. caught: of those, how many were put right before playing.
export function reviewOf(rows, game) {
  const mine = rows.filter(r => r.game === game && r.first);
  if (!mine.length) return null;
  const games = [...new Set(rows.filter(r => r.game !== game && r.at <= mine[0].at).map(r => r.game))].slice(-5);
  const earlier = rows.filter(r => games.includes(r.game) && r.first);
  const bad = mine.filter(isMistake);
  return {
    turns: mine.length, mistakes: bad.length, caught: bad.filter(r => r.played && !['mistake', 'blunder'].includes(r.played.grade)).length,
    rate: rate(mine), before: earlier.length >= 10 ? rate(earlier) : null, helped: mine.filter(r => r.helped).length,
    steps: Object.values(tally(mine)).filter(s => s.answered).map(s => ({ ...s, name: STEPS[s.step].name })),
    focus: focusAfter(rows, game),
  };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrainer } from '../src/trainer.js';
import { trainingStore, reviewOf, focusFor, missWeights } from '../src/training.js';
import { analyze } from '../src/evaluate.js';
import { newGame, viewOf } from '../src/game.js';
import { trainerHtml, feedbackHtml, reviewHtml, cardHtml, patternHtml } from '../src/panel.js';
import { feedbackFor, hintsFor, whatsNext } from '../src/coach.js';
import { LINES } from '../src/card.js';

const DEN = [31, 31, 31, 31, 32, 32, 32, 33, 33, 33, 34, 34, 34];
const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
// A game stopped at one decision, with timers run by hand.
function setup({ guide = 'every', random = () => 0.99, storage = memory() } = {}) {
  const s = { ...newGame({ seed: 4 }), phase: 'discard', turn: 0 };
  s.hands = [[4, ...DEN], ...s.hands.slice(1)];
  const view = viewOf(s, 0), played = [], heard = [], timers = [], store = trainingStore(storage);
  let analysis = null;
  const t = createTrainer({ active: () => !played.length, view: () => view, analysis: () => analysis, price: () => {}, quiet: () => false, guide: () => guide, gameId: () => 'g1', store,
    play: (move, notes) => played.push({ move, notes }), announce: x => heard.push(x), hush() {}, render() {} },
  { random, now: () => 1, later: (f, ms) => timers.push({ f, ms }), cancel() {} });
  const run = () => { while (timers.length) { const { f, ms } = timers.shift(); if (!ms) f(); } };
  t.sync();
  return { t, view, played, heard, store, run, ready() { analysis = analyze(view, { samples: 150 }); t.onRead(); return analysis; }, skip() { while (t.question) t.act({ type: 'SKIPPED' }); } };
}

test('a good move goes through and is remembered', () => {
  const x = setup();
  assert.equal(x.t.turn.stage, 'reading');
  x.ready();
  assert.equal(x.t.turn.stage, 'asking');
  x.skip();
  assert.equal(x.t.turn.stage, 'choosing');
  x.t.act({ type: 'PROPOSED', move: { type: 'discard', tile: 4 } });
  x.skip(); x.run();
  assert.deepEqual(x.played[0].move, { type: 'discard', tile: 4 });
  assert.equal(x.store.rows[0].first.grade, 'best');
});
test('a serious mistake is challenged twice, and can always be played', () => {
  const x = setup({ guide: 'stop' }), bad = { type: 'discard', tile: 34 };
  x.ready();
  assert.equal(x.t.turn.stage, 'choosing');
  x.t.act({ type: 'PROPOSED', move: bad });
  assert.equal(x.t.turn.stage, 'challenged');
  const first = x.t.turn.challenge.text;
  x.t.act({ type: 'PROPOSED', move: bad });
  assert.equal(x.t.turn.stage, 'challenged');
  assert.notEqual(x.t.turn.challenge.text, first);
  x.t.act({ type: 'INSISTED' });
  x.run();
  assert.deepEqual(x.played[0].move, bad);
});
test('a second look that helps is praised', () => {
  const x = setup({ guide: 'stop' });
  x.ready();
  x.t.act({ type: 'PROPOSED', move: { type: 'discard', tile: 34 } });
  x.t.act({ type: 'PROPOSED', move: { type: 'discard', tile: 4 } });
  x.run();
  assert.match(x.played[0].notes[0], /Good second look/);
  assert.equal(x.store.rows[0].missed, 'spare');
});
test('a move made before the read is in waits for it', () => {
  const x = setup();
  x.t.act({ type: 'PROPOSED', move: { type: 'discard', tile: 4 } });
  assert.equal(x.t.turn.stage, 'checking');
  assert.ok(x.t.withdraw());
  x.t.act({ type: 'PROPOSED', move: { type: 'discard', tile: 4 } });
  x.ready(); x.run();
  assert.equal(x.played.length, 1);
});
test('help skips the questions and is remembered', () => {
  const x = setup();
  x.ready();
  x.t.clue();
  assert.equal(x.t.turn.stage, 'choosing');
  assert.equal(x.t.turn.clue.areas.length, 3);
  x.t.act({ type: 'PROPOSED', move: { type: 'discard', tile: 4 } });
  x.skip(); x.run();
  assert.equal(x.store.rows[0].helped, true);
});
test('nothing on the panel gives the move away unless asked', () => {
  const x = setup({ guide: 'stop' }), ctx = { phase: 'discard', waiting: '', hints: null, name: 'throw Flower', opening: false };
  const an = x.ready();
  assert.doesNotMatch(trainerHtml(x.t, ctx), /5 Crak/);
  x.t.act({ type: 'PROPOSED', move: { type: 'discard', tile: 34 } });
  assert.doesNotMatch(trainerHtml(x.t, ctx), /5 Crak/);
  x.t.showBest();
  assert.match(trainerHtml(x.t, { ...ctx, hints: hintsFor(an, x.view) }), /Throw 5 Crak<\/b> \(best\)/);
});
test('memory: what is missed is asked more, and becomes the focus', () => {
  const row = (i, game, missed) => ({ id: `${game}|${i}`, game, seq: i, at: i, first: { move: 'd1', grade: missed ? 'mistake' : 'best' }, played: { move: 'd1', grade: 'best' }, tries: 1, missed, answers: [{ step: 'plan', result: 'right' }] });
  const rows = [row(1, 'a', 'spare'), row(2, 'a', 'spare'), row(3, 'a', null)];
  assert.ok(missWeights(rows).spare > missWeights(rows).plan);
  assert.equal(focusFor(rows, 'b').step, 'spare');
  const r = reviewOf(rows, 'a');
  assert.equal(r.mistakes, 2);
  assert.equal(r.caught, 2);
  assert.match(reviewHtml(r, []), /Next game, work on: Spare tiles/);
});
test('damaged memory is dropped', () => {
  const s = memory();
  s.setItem('tileFirst.training.v1', '[{"id":1},null,"x"]');
  assert.deepEqual(trainingStore(s).rows, []);
  s.setItem('tileFirst.training.v1', '{{');
  assert.deepEqual(trainingStore(s).rows, []);
});
test('feedback and the card draw without gaps', () => {
  const x = setup(), an = x.ready(), f = feedbackFor(an, { type: 'discard', tile: 34 }, x.view);
  f.notes = []; f.next = whatsNext({ ...an.moves[0], unseen: an.unseen });
  for (const html of [feedbackHtml(f, { showNext: true }), cardHtml(null), cardHtml(new Map([['den', 1]])), ...LINES.map(patternHtml)]) assert.doesNotMatch(html, /undefined|NaN|null/);
});

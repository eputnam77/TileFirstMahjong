import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/evaluate.js';
import { newGame, viewOf } from '../src/game.js';
import { gradeMove, isMistake, hintsFor, feedbackFor, whatsNext, whyBad, whyGood, nearest } from '../src/coach.js';
import { buildQuestion, gradeAnswer, gradeAhead, pickQuestions, clueFor, STEPS } from '../src/questions.js';
import { priceMove, shouldChallenge, buildChallenge } from '../src/challenge.js';
import { JOKER, countsOf, tileName } from '../src/tiles.js';
import { playGame } from '../tools/play.js';

// Real decisions from two games, read lightly.
const spots = [];
for (const seed of [21, 22]) playGame(seed, [1, 1, 1, 1], s => {
  if (s.phase === 'vote' || s.seq % 4) return;
  const seat = s.phase === 'discard' ? s.turn : s.phase === 'call' ? (s.last.seat + 1) % 4 : 0, view = viewOf(s, seat), analysis = analyze(view, { samples: 60 });
  if (analysis.moves.length > 1) spots.push({ view, analysis });
});
const start = (hand, over = {}) => { const s = { ...newGame({ seed: 4 }), phase: 'discard', turn: 0, ...over }; s.hands = [hand, ...s.hands.slice(1)]; const view = viewOf(s, 0); return { view, analysis: analyze(view, { samples: 200 }) }; };
const DEN = [31, 31, 31, 31, 32, 32, 32, 33, 33, 33, 34, 34, 34];

test('there are enough spots of each kind', () => { for (const p of ['pass', 'discard', 'call']) assert.ok(spots.some(s => s.view.phase === p), p); });
test('a move shown as best is never graded a mistake', () => {
  for (const { view, analysis } of spots) {
    const hints = hintsFor(analysis, view);
    assert.ok(hints.length >= 1);
    for (const h of hints) { const g = gradeMove(analysis, h.move); assert.ok(['best', 'good'].includes(g.key)); assert.ok(!shouldChallenge(priceMove(analysis, h.move))); assert.ok(h.why, h.name); }
  }
});
test('a clue holds the best choice and doesn\'t say which it is', () => {
  for (const ctx of spots) {
    const clue = clueFor(ctx), best = ctx.analysis.moves[0].move;
    assert.ok(clue.areas.length >= 1 && clue.areas.length <= 3);
    assert.doesNotMatch(clue.areas.map(a => a.fact).join(), /best|uses/);
    if (best.type === 'discard') { assert.ok(clue.areas.some(a => a.tile === best.tile)); assert.deepEqual(clue.areas.map(a => a.tile), clue.areas.map(a => a.tile).sort((a, b) => a - b)); }
    if (best.type === 'give' && best.tiles.length) assert.ok(clue.areas.some(a => best.tiles.includes(a.tile)));
  }
});
test('challenges never name the better move', () => {
  for (const { view, analysis } of spots) for (const m of analysis.moves) {
    const c = priceMove(analysis, m.move);
    if (!shouldChallenge(c)) continue;
    for (const attempt of [1, 2]) {
      const { text, step } = buildChallenge(c, analysis, view, attempt), best = analysis.moves[0].move;
      assert.ok(STEPS[step], step);
      if (best.type === 'discard' && !(m.move.tile === best.tile)) assert.ok(!text.includes(tileName(best.tile)), text);
    }
  }
});
test('throwing part of a finished hand is a mistake, and the reason names the line', () => {
  const { view, analysis } = start([4, ...DEN]), g = gradeMove(analysis, { type: 'discard', tile: 34 });
  assert.ok(isMistake(g.key));
  assert.match(whyBad(analysis, g.m, view)[0], /The Whole Den needs that Flower/);
  assert.match(feedbackFor(analysis, { type: 'discard', tile: 34 }, view).better.name, /5 Crak/);
});
test('missing mahjong is a big mistake, and the challenge doesn\'t give it away at once', () => {
  const { view, analysis } = start([...DEN, 33].sort((a, b) => a - b)), c = priceMove(analysis, { type: 'discard', tile: 34 });
  assert.equal(c.grade.key, 'blunder');
  assert.doesNotMatch(buildChallenge(c, analysis, view, 1).text, /mahjong/i);
});
test('what\'s next names the tiles that win', () => {
  const { analysis } = start([4, ...DEN]), m = analysis.moves[0], n = whatsNext({ ...m, unseen: analysis.unseen });
  assert.match(n.plan, /The Whole Den/);
  assert.match(n.watch[0], /White Dragon/);
  assert.deepEqual(n.tiles, [33, JOKER]);
});
test('throwing a joker is explained by what the hand still needs', () => {
  // Weather Vane: all pairs, one tile short.
  const { view, analysis } = start([0, 0, 9, 9, 18, 27, 27, 28, 28, 29, 29, 30, 30, JOKER]), joker = analysis.moves.find(m => m.key === `d${JOKER}`);
  assert.equal(analysis.moves[0], joker);
  assert.match(whyGood(analysis, joker, view)[0], /Weather Vane only needs pairs or singles/);
});
test('what\'s next never talks about discards while tiles are still being passed', () => {
  for (const { analysis } of spots.filter(s => s.view.phase === 'pass')) {
    const n = whatsNext({ ...analysis.moves[0], unseen: analysis.unseen, passing: true });
    assert.ok(!/thrown|call|discard/i.test([...n.watch, n.next].join(' ')), JSON.stringify(n));
    assert.match(n.next, /Pass tiles/);
  }
  assert.ok(spots.some(s => s.view.phase === 'pass'));
});
test('what\'s next always has a plan', () => { for (const { analysis } of spots) for (const m of analysis.moves.slice(0, 3)) if (m.key !== 'mahjong') assert.ok(whatsNext({ ...m, unseen: analysis.unseen }).plan); });

test('every question has one right answer it accepts', () => {
  const seen = new Set();
  for (const ctx of spots) for (const step of Object.keys(STEPS)) {
    const q = step !== 'ahead' && buildQuestion(step, ctx);
    if (!q) continue;
    seen.add(step);
    if (q.input === 'choice') assert.ok(q.choices.some(c => gradeAnswer(q, { value: c.value }).result === 'right'), `${step}: ${JSON.stringify(q)}`);
    else for (const t of ctx.view.hand) assert.ok(gradeAnswer(q, { items: [t] }).text);
    for (const c of q.choices || []) assert.ok(gradeAnswer(q, { value: c.value }).text);
  }
  for (const step of ['plan', 'distance', 'spare', 'left', 'watch', 'call']) assert.ok(seen.has(step), step);
});
test('a spare tile is wrong only when every closest line uses it', () => {
  const ctx = start([4, ...DEN]), q = buildQuestion('spare', ctx);
  assert.equal(gradeAnswer(q, { items: [4] }).result, 'right');
  assert.equal(gradeAnswer(q, { items: [31] }).result, 'wrong');
  assert.equal(gradeAnswer(q, { items: [JOKER] }).result, 'wrong');
});
test('distance and looking ahead are counted exactly', () => {
  const ctx = start([4, ...DEN]), q = buildQuestion('distance', ctx);
  assert.equal(q.answer, 1);
  assert.equal(gradeAnswer(q, { value: 1 }).result, 'right');
  assert.equal(gradeAnswer(q, { value: 2 }).result, 'partial');
  assert.equal(gradeAnswer(q, { value: 4 }).result, 'wrong');
  assert.equal(gradeAhead({ value: 1 }, 1).result, 'right');
  assert.equal(nearest(ctx.analysis, countsOf(DEN), [])[0].dist, 1);
});
test('the joker question knows when a trade is possible', () => {
  const over = { exposures: [[], [{ tile: 4, size: 3, jokers: 1 }], [], []] };
  assert.equal(gradeAnswer(buildQuestion('jokers', start([4, ...DEN], over)), { value: 'yes' }).result, 'right');
  assert.equal(gradeAnswer(buildQuestion('jokers', start([5, ...DEN], over)), { value: 'yes' }).result, 'wrong');
});
test('one to three questions a turn, none when they\'re off', () => {
  let r = 0.05;
  const random = () => (r = (r * 7.13 + 0.17) % 1);
  for (const ctx of spots) {
    const { questions, after } = pickQuestions(ctx, { random }), n = questions.length + after;
    assert.ok(n <= 3);
    assert.ok(n >= 1, ctx.view.phase);
    assert.deepEqual(pickQuestions(ctx, { often: 'stop', random }), { questions: [], after: false });
  }
});

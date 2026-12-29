import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, readGame, readSettings, writeGame } from '../src/saved.js';
import { newGame } from '../src/game.js';
import { playGame } from '../tools/play.js';

const COMMENT = { grade: { key: 'best', label: 'Best', color: '#6fcf97', loss: 0, chance: 0.4 }, did: 'throw 1 Bam', text: ['Fine.'], notes: [], better: null, next: { plan: 'Go.', watch: [], next: '', tiles: [] } };
const saved = (game, over = {}) => ({ game, gameId: 'g', feedback: [COMMENT], points: [{ chance: 0.4, key: 'best', color: '#6fcf97' }], counted: false, ...over });

test('good settings are kept, and each bad one goes back to its default', () => {
  const mine = { ...DEFAULTS, level: 4, guide: 'off', speak: true, rate: 1.2, pace: 250, score: -75, folds: { card: false } };
  assert.deepEqual(readSettings(JSON.stringify(mine)), mine);
  for (const text of [null, '', '{{', 'null', '[]', '7']) assert.deepEqual(readSettings(text), DEFAULTS);
  for (const [key, bad] of Object.entries({ level: 9, guide: 'bogus', speak: 'yes', rate: 0, pace: -1, ladder: 1, keys: null, dist: {}, score: 'x', folds: null })) {
    assert.deepEqual(readSettings(JSON.stringify({ ...mine, [key]: bad })), { ...mine, [key]: DEFAULTS[key] }, key);
  }
  assert.equal(readSettings('{"other":1}').other, undefined);
});
test('a game can be saved and read back at every point, to the end', () => {
  for (let seed = 0; seed < 6; seed++) {
    const check = s => { const g = saved(s); assert.deepEqual(readGame(writeGame(g)), g); };
    check(playGame(seed, [0, 1, 2, 1], check));
  }
});
test('nothing saved is no game', () => assert.equal(readGame(null), null));
test('a game saved before the card had a version is kept, and one from another card is dropped', () => {
  const g = saved(newGame());
  assert.ok(readGame(JSON.stringify(g)));
  assert.throws(() => readGame(JSON.stringify({ ...g, card: 99 })), { name: 'SavedDataError' });
});
test('a damaged game is refused', () => {
  const g = newGame({ seed: 4 }), damage = {
    version: { v: 2 }, phase: { phase: 'nonsense' }, 'a tile': { hands: [[99, ...g.hands[0].slice(1)], ...g.hands.slice(1)] }, 'a text tile': { hands: [['3', ...g.hands[0].slice(1)], ...g.hands.slice(1)] },
    'an empty hand': { hands: [g.hands[0], [], ...g.hands.slice(2)] }, 'no wall': { wall: null }, 'a short wall': { wall: g.wall.slice(1) }, 'no last discard': { phase: 'call' }, 'no result': { phase: 'over' },
    'a tile in the wrong hand': { hands: [[...g.hands[0], g.hands[1][0]], g.hands[1].slice(1), ...g.hands.slice(2)] }, group: { exposures: [[{ tile: 0, size: 9, jokers: 0 }], [], [], []] }, seat: { turn: 4 }, exposures: { exposures: null },
  };
  for (const [name, over] of Object.entries(damage)) assert.throws(() => readGame(JSON.stringify(saved({ ...g, ...over }))), { name: 'SavedDataError' }, name);
  for (const text of ['', '{{', 'null', '[]', '{}']) assert.throws(() => readGame(text), { name: 'SavedDataError' }, text);
});
test('comments that aren\'t ours are dropped, and the game is kept', () => {
  const g = newGame(), bad = [{ ...COMMENT, did: '<img src=x onerror=alert(1)>' }, { ...COMMENT, next: { plan: 'a & b', watch: [], next: '' } }, { ...COMMENT, grade: { key: 'zzz' } }, null, 'x'];
  for (const f of bad) { const r = readGame(JSON.stringify(saved(g, { feedback: [f] }))); assert.deepEqual(r.feedback, []); assert.deepEqual(r.game, g); }
  const painted = { ...COMMENT, grade: { ...COMMENT.grade, color: 'red;background:url(x)', label: '<b>' } };
  assert.deepEqual(readGame(JSON.stringify(saved(g, { feedback: [painted] }))).feedback, [COMMENT]);
});

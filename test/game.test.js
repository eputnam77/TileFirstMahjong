import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, apply, viewOf, callOptions, swapsFor, unseenBy } from '../src/game.js';
import { JOKER, countsOf, fullSet, sorted } from '../src/tiles.js';
import { playGame } from '../tools/play.js';

const all = s => sorted([...s.wall, ...s.hands.flat(), ...s.discards.map(d => d.tile), ...(s.phase === 'call' ? [s.last.tile] : []),
  ...s.exposures.flat().flatMap(e => [...Array(e.size - e.jokers).fill(e.tile), ...Array(e.jokers).fill(JOKER)])]);
const plain = h => h.filter(t => t !== JOKER).slice(0, 3);
// A state in the middle of play with chosen hands.
const playing = (over = {}) => ({ ...newGame({ seed: 3 }), phase: 'discard', turn: 0, ...over });

test('East gets 14 tiles, the others 13, and the same seed deals the same', () => {
  const s = newGame({ seed: 5, dealer: 2 });
  assert.deepEqual(s.hands.map(h => h.length), [13, 13, 14, 13]);
  assert.equal(s.wall.length, 99);
  assert.deepEqual(newGame({ seed: 5, dealer: 2 }), s);
  assert.notDeepEqual(newGame({ seed: 6, dealer: 2 }).wall, s.wall);
});
test('no tile is ever lost or made, through whole games', () => {
  for (let seed = 0; seed < 12; seed++) playGame(seed, [0, 1, 2, 1], s => assert.deepEqual(all(s), sorted(fullSet())));
});
test('the Charleston goes right, across, left, and then back', () => {
  let s = newGame({ seed: 1 });
  for (const to of [1, 2, 3]) {
    const picks = s.hands.map(plain), before = countsOf(s.hands[to]);
    s = apply(s, { type: 'pass', picks });
    const want = [...before];
    for (const t of picks[to]) want[t]--;
    for (const t of picks[0]) want[t]++;
    assert.deepEqual(countsOf(s.hands[to]), want);
  }
  assert.equal(s.phase, 'vote');
  assert.equal(apply(s, { type: 'vote', yes: false }).phase, 'courtesy');
  s = apply(s, { type: 'vote', yes: true });
  for (const to of [3, 2, 1]) {
    const picks = s.hands.map(plain);
    s = apply(s, { type: 'pass', picks });
    if (to === 1) assert.deepEqual(s.received, sorted(picks[3]));
  }
  assert.equal(s.phase, 'courtesy');
});
test('jokers can\'t be passed', () => {
  const s = newGame({ seed: 1 });
  s.hands[0][0] = JOKER;
  assert.throws(() => apply(s, { type: 'pass', picks: [[JOKER, s.hands[0][1], s.hands[0][2]], ...s.hands.slice(1).map(plain)] }), /jokers/);
});
test('a courtesy trade is the smaller of the two offers', () => {
  const s = { ...newGame({ seed: 1 }), phase: 'courtesy' }, p = s.hands.map(plain);
  const n = apply(s, { type: 'courtesy', picks: [p[0], [], p[2].slice(0, 1), p[3]] });
  assert.deepEqual(n.hands.map(h => h.length), s.hands.map(h => h.length));
  assert.deepEqual(n.received, [p[2][0]]);
  assert.deepEqual(n.hands[1], sorted(s.hands[1]));
});
test('apply never changes the state it is given', () => {
  const s = playing(), copy = JSON.stringify(s);
  apply(s, { type: 'discard', tile: s.hands[0][0] });
  assert.equal(JSON.stringify(s), copy);
});
test('mahjong beats an exposure, and the nearest seat wins a tie', () => {
  // Seat 3 needs one 9 Dot for The Whole Den... and seats 1 and 2 both hold three of the tile.
  const den = [34, 34, 34, 31, 31, 31, 31, 32, 32, 32, 33, 33, 33];
  const s = playing({ phase: 'call', last: { tile: 33, seat: 0 }, hands: [[0], [33, 33, 33, 1], den, den] });
  const n = apply(s, { type: 'resolve', claims: [null, { type: 'expose', size: 4 }, { type: 'mahjong' }, { type: 'mahjong' }] });
  assert.equal(n.phase, 'over');
  assert.equal(n.result.winner, 2);
  assert.equal(n.result.from, 0);
});
test('calling uses real tiles first and leaves the caller to discard', () => {
  const s = playing({ phase: 'call', last: { tile: 27, seat: 0 }, hands: [[0], [27, 27, JOKER, JOKER, 1, 2, 3], [], []] });
  const n = apply(s, { type: 'resolve', claims: [null, { type: 'expose', size: 4 }, null, null] });
  assert.deepEqual(n.exposures[1], [{ tile: 27, size: 4, jokers: 1 }]);
  assert.deepEqual(sorted(n.hands[1]), [1, 2, 3, JOKER]);
  assert.equal(n.turn, 1);
  assert.equal(n.phase, 'discard');
});
test('a discarded joker can\'t be called', () => {
  const s = playing({ phase: 'call', last: { tile: JOKER, seat: 0 } });
  assert.deepEqual(callOptions(viewOf(s, 1)), { mahjong: false, sizes: [] });
  assert.throws(() => apply(s, { type: 'resolve', claims: [null, { type: 'expose', size: 3 }, null, null] }));
});
test('a real tile can be traded for a joker in anyone\'s group', () => {
  const s = playing({ hands: [[27, 1, 2], [], [], []], exposures: [[], [{ tile: 27, size: 3, jokers: 1 }], [], []] });
  assert.deepEqual(swapsFor(s.hands[0], s.exposures), [{ owner: 1, index: 0, tile: 27 }]);
  const n = apply(s, { type: 'swap', owner: 1, index: 0 });
  assert.deepEqual(n.hands[0], [1, 2, JOKER]);
  assert.equal(n.exposures[1][0].jokers, 0);
  assert.throws(() => apply(n, { type: 'swap', owner: 1, index: 0 }));
});
test('a false mahjong is refused', () => assert.throws(() => apply(playing(), { type: 'mahjong' }), /isn't on the card/));
test('the game ends without a winner when the wall is empty', () => {
  const s = playing({ phase: 'call', wall: [], last: { tile: 0, seat: 0 } });
  assert.deepEqual(apply(s, { type: 'resolve', claims: [null, null, null, null] }).result, { wall: true });
});
test('a view holds nothing hidden', () => {
  const s = playing(), v = JSON.stringify(viewOf(s, 0));
  const other = { ...s, wall: [...s.wall].reverse(), hands: [s.hands[0], s.hands[2], s.hands[3], s.hands[1]] };
  assert.equal(JSON.stringify(viewOf(other, 0)), v);
  assert.equal(viewOf({ ...s, turn: 1, drawn: 5 }, 0).drawn, null);
  assert.equal(unseenBy(viewOf(s, 0)).reduce((a, b) => a + b, 0), 152 - s.hands[0].length);
});
test('an action that doesn\'t exist is refused', () => { for (const type of ['nonsense', 'toString']) assert.throws(() => apply(playing(), { type }), { name: 'RuleError' }); });

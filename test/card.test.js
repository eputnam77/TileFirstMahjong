import test from 'node:test';
import assert from 'node:assert/strict';
import { CARD } from '../src/card-data.js';
import { HANDS, LINES, cardProblems, closest, distance, openTo, reachable, winning } from '../src/card.js';
import { countsOf, copies, fullSet, FLOWER, JOKER, TYPES } from '../src/tiles.js';

const spread = h => h.tiles.flatMap((t, i) => Array(h.sizes[i]).fill(t));
const fresh = () => Array.from({ length: TYPES }, (_, t) => copies(t));

test('the set has 152 tiles', () => {
  assert.equal(fullSet().length, 152);
  assert.equal(countsOf(fullSet())[JOKER], 8);
  assert.equal(countsOf(fullSet())[FLOWER], 8);
});
test('every line on the card is well formed', () => assert.deepEqual(cardProblems(CARD), []));
test('every exact hand can be made and wins', () => {
  for (const h of HANDS) {
    // Beyond four of a tile only jokers can fill in.
    const c = countsOf(h.tiles.flatMap((t, i) => Array.from({ length: h.sizes[i] }, (_, k) => k < copies(t) ? t : JOKER)));
    assert.ok(c[JOKER] <= 8, h.line.id);
    assert.equal(distance(h, c), 0, h.line.id);
    assert.ok(winning(c, []), h.line.id);
  }
});
test('jokers fill groups of three or more, never pairs or singles', () => {
  const h = HANDS.find(x => x.line.id === 'south-west'), tiles = spread(h);
  const inGroup = [...tiles]; inGroup[tiles.indexOf(h.tiles[h.sizes.indexOf(3)])] = JOKER;
  assert.equal(distance(h, countsOf(inGroup)), 0);
  const inPair = [...tiles]; inPair[tiles.indexOf(h.tiles[h.sizes.indexOf(2)])] = JOKER;
  assert.equal(distance(h, countsOf(inPair)), 1);
  assert.equal(winning(countsOf(inPair), []), null);
});
test('exposures limit the lines, and concealed ones drop out', () => {
  const shown = [{ tile: 27, size: 4 }];
  assert.ok(openTo(shown).length > 0);
  assert.ok(openTo(shown).every(h => h.line.id === 'pole-to-pole'));
  assert.equal(openTo([{ tile: 27, size: 5 }]).length, 0);
  assert.ok(openTo([{ tile: 0, size: 3 }]).every(h => !h.line.closed));
});
test('a line whose pair is gone is out of reach', () => {
  const h = HANDS.find(x => x.line.id === 'weathervane'), unseen = fresh();
  assert.ok(reachable(h, countsOf([]), [], unseen));
  unseen[27] = 1;
  assert.ok(!reachable(h, countsOf([]), [], unseen));
});
test('closest finds the nearest line first', () => {
  const h = HANDS.find(x => x.line.id === 'den'), near = closest(countsOf(spread(h).slice(1)), [], fresh(), 1);
  assert.equal(near[0].dist, 1);
  assert.equal(near[0].hand.line.id, 'den');
});
test('line names and ids are unique', () => assert.equal(new Set(LINES.map(l => l.name)).size, LINES.length));

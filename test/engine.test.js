import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, chance, futures, keyOf } from '../src/evaluate.js';
import { createEngine, pack, unpack } from '../src/engine.js';
import { newGame, viewOf } from '../src/game.js';
import { choose, LEVELS } from '../src/ai.js';
import { JOKER, TYPES, copies } from '../src/tiles.js';

const start = (hand, over = {}) => { const s = { ...newGame({ seed: 4 }), phase: 'discard', turn: 0, drawn: null, ...over }; s.hands = [hand, ...s.hands.slice(1)]; return viewOf(s, 0); };
// The Whole Den, one tile short, with one tile it has no use for.
const DEN = [31, 31, 31, 31, 32, 32, 32, 33, 33, 33, 34, 34, 34];

test('the same view gives the same read', () => {
  const v = viewOf(newGame({ seed: 9 }), 1);
  assert.deepEqual(analyze(v, { samples: 80 }), analyze(v, { samples: 80 }));
});
test('it throws the tile the hand has no use for', () => {
  const [best] = analyze(start([4, ...DEN]), { samples: 200 }).moves;
  assert.equal(best.key, 'd4');
  assert.ok(best.p > 0.4);
});
test('a complete hand is declared by the read and by every level', () => {
  const v = start([...DEN, 33].sort((a, b) => a - b));
  assert.equal(analyze(v, { samples: 50 }).moves[0].key, 'mahjong');
  LEVELS.forEach((_, i) => assert.deepEqual(choose(v, i), { type: 'mahjong' }));
});
test('and claimed from a discard', () => {
  const v = start(DEN, { phase: 'call', last: { tile: 33, seat: 2 } });
  LEVELS.forEach((_, i) => assert.deepEqual(choose(v, i), { type: 'mahjong' }));
});
test('every level always makes a legal pass', () => {
  for (let seed = 0; seed < 5; seed++) LEVELS.forEach((_, i) => {
    const v = viewOf(newGame({ seed }), seed % 4), { tiles } = choose(v, i);
    assert.equal(tiles.length, 3);
    assert.ok(!tiles.includes(JOKER));
  });
});
test('a move the player made up is read along with the rest', () => {
  const v = viewOf(newGame({ seed: 2 }), 0), tiles = v.hand.filter(t => t !== JOKER).slice(-3), move = { type: 'give', tiles };
  const plain = analyze(v, { samples: 60 }), more = analyze(v, { samples: 60, also: [move] });
  assert.ok(more.moves.some(m => m.key === keyOf(move)));
  for (const m of plain.moves) assert.equal(more.moves.find(x => x.key === m.key).value, m.value);
});
test('futures only deal tiles that are unseen', () => {
  const unseen = Array(TYPES).fill(0);
  unseen[3] = 2; unseen[JOKER] = 1;
  const f = futures({ unseen, wall: 40, offset: 0, samples: 20, seed: 1 });
  for (let s = 0; s < 20; s++) for (let t = 0; t < TYPES; t++) if (!unseen[t]) assert.equal(f.own[s * f.size + t * 8], 99);
  assert.equal(copies(3), 4);
});
test('the chance shown keeps the order of the raw values', () => {
  let last = -1;
  for (let v = -0.3; v <= 1; v += 0.01) { const c = chance(v); assert.ok(c >= last && c >= 0 && c <= 1, `${v}`); last = c; }
  assert.equal(chance(1), 1);
});
test('a read survives the trip from the worker, and a broken worker is replaced', async () => {
  const v = viewOf(newGame({ seed: 7 }), 0), an = analyze(v, { samples: 30 });
  assert.deepEqual(unpack(structuredClone(pack(an))), an);
  const engine = createEngine(() => { throw new Error('no workers here'); });
  assert.deepEqual(await engine.analyze(v, { samples: 30 }), an);
  const dying = { postMessage() { setTimeout(() => dying.onerror(), 5); } };
  assert.deepEqual(await createEngine(() => dying).analyze(v, { samples: 30 }), an);
});
test('a worker that goes quiet, or sends junk, is replaced', async () => {
  const v = viewOf(newGame({ seed: 7 }), 0), an = analyze(v, { samples: 30 });
  let ended = 0, sent = 0;
  const quiet = { postMessage() { sent++; }, terminate() { ended++; } }, engine = createEngine(() => quiet, { limit: 20 });
  assert.deepEqual(await Promise.all([engine.analyze(v, { samples: 30 }), engine.choose(v, 0)]), [an, choose(v, 0)]);
  assert.equal(ended, 1);
  assert.deepEqual(await engine.analyze(v, { samples: 30 }), an);
  assert.equal(sent, 2, 'it is not asked again');
  const garbled = { postMessage() { setTimeout(() => garbled.onmessageerror(), 5); } };
  assert.deepEqual(await createEngine(() => garbled).analyze(v, { samples: 30 }), an);
  const refusing = { postMessage() { throw new Error('can\'t be copied'); } };
  assert.deepEqual(await createEngine(() => refusing).analyze(v, { samples: 30 }), an);
});
test('a request that can\'t be answered anywhere fails, and doesn\'t hang', async () => {
  const failing = { postMessage({ id }) { setTimeout(() => failing.onmessage({ data: { id, error: 'broken' } }), 5); } };
  for (const make of [() => failing, () => { throw new Error('no workers here'); }]) await assert.rejects(createEngine(make).analyze({}, {}), { name: 'EngineError' });
});

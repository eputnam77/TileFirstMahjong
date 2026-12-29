import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession, pointsFor, resultText } from '../src/session.js';
import { createEngine } from '../src/engine.js';
import { createLog } from '../src/log.js';
import { trainingStore } from '../src/training.js';
import { readSettings, readGame, writeGame } from '../src/saved.js';
import { analyze } from '../src/evaluate.js';
import { choose } from '../src/ai.js';
import { newGame } from '../src/game.js';
import { JOKER } from '../src/tiles.js';

const DEN = [31, 31, 31, 31, 32, 32, 32, 33, 33, 33, 34, 34, 34];
const quick = { analyze: async (view, o) => analyze(view, { samples: 20, ...o }), choose: async view => choose(view, 0) };
// A session with no page: what it says, saves and complains of is kept.
function setup({ engine = quick, settings = {}, render = () => {} } = {}) {
  const heard = [], flashed = [], saves = [], trouble = [], memory = new Map(), log = createLog();
  const page = { engine: { ...engine }, settings: { ...readSettings(null), guide: 'off', pace: 0, ...settings }, store: trainingStore({ getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) }), log,
    save: s => saves.push(writeGame(s)), savePrefs() {}, announce: t => heard.push(t), hush() {}, flash: t => flashed.push(t), render, newTurn() {}, newFeedback() {}, showTrouble: e => trouble.push(e) };
  const s = createSession(page, { newSeed: () => 7, now: () => 1, wait: async () => {} });
  const until = async (ok, what = ok) => { for (let i = 0; i < 100000; i++) { if (ok()) return; await new Promise(r => setImmediate(r)); } assert.fail(`Never happened: ${what}`); };
  const ready = () => until(() => s.failure || s.game.phase === 'over' || s.game.phase === 'vote' || (!s.busy && s.mine() && s.analysis));
  const over = o => ({ ...newGame({ seed: 4 }), phase: 'discard', turn: 0, ...o });
  return { s, page, heard, flashed, saves, trouble, log, until, ready, over };
}
const give = s => ({ type: 'give', tiles: s.game.hands[0].filter(t => t !== JOKER).slice(0, 3) });

test('a whole game plays to its end, and every save can be read back', async () => {
  const x = setup();
  x.s.start();
  for (let i = 0; i < 200; i++) {
    await x.ready();
    assert.equal(x.s.failure, null);
    if (x.s.game.phase === 'over') break;
    if (x.s.game.phase === 'vote') x.s.vote(i % 2 === 0); else x.s.propose(x.s.analysis.moves[0].move);
  }
  assert.equal(x.s.game.phase, 'over');
  assert.ok(x.heard.includes(resultText(x.s.game.result)));
  assert.equal(x.page.settings.score, pointsFor(x.s.game.result));
  for (const text of x.saves) assert.ok(readGame(text));
});
test('an engine that fails stops the game and says so, and trying again goes on', async () => {
  const x = setup();
  x.page.engine.analyze = async () => { throw new Error('broken'); };
  x.s.start();
  await x.until(() => x.s.failure);
  assert.equal(x.trouble.length, 1);
  assert.ok(x.s.busy);
  const { game } = x.s;
  x.s.propose(give(x.s)); x.s.declare(); x.s.vote(true);
  assert.equal(x.s.game, game, 'nothing can be played meanwhile');
  x.page.engine.analyze = quick.analyze;
  x.s.retry();
  await x.ready();
  assert.equal(x.s.failure, null);
  assert.equal(x.s.game, game);
});
test('a move that fails halfway leaves the game as it was before it', async () => {
  const x = setup();
  x.s.start();
  await x.ready();
  const { game } = x.s;
  x.page.engine.choose = async () => { throw new Error('broken'); };
  x.s.propose(give(x.s));
  await x.until(() => x.s.failure);
  assert.equal(x.s.game, game);
  assert.equal(x.s.canTakeBack, false);
  assert.deepEqual([x.s.feedback.length, x.s.points.length], [0, 0]);
  x.page.engine.choose = quick.choose;
  x.s.retry();
  await x.ready();
  x.s.propose(give(x.s));
  await x.until(() => x.s.game !== game);
  assert.equal(x.s.feedback.length, 1);
});
test('an opponent who can\'t move is a failure, and taking back gets out of it', async () => {
  const x = setup();
  x.s.set(x.over());
  await x.ready();
  const { game } = x.s;
  x.page.engine.choose = async () => ({ type: 'nonsense' });
  x.s.propose({ type: 'discard', tile: game.hands[0][0] });
  await x.until(() => x.s.failure);
  assert.ok(x.s.canTakeBack);
  x.page.engine.choose = quick.choose;
  x.s.takeBack();
  await x.ready();
  assert.equal(x.s.failure, null);
  assert.equal(x.s.game, game);
});
test('a page that can\'t be drawn still reports the trouble, once', async () => {
  const x = setup({ render: () => { throw new Error('no drawing'); } });
  x.s.start();
  await x.until(() => x.s.failure);
  x.s.fail(new Error('and another'));
  assert.equal(x.trouble.length, 1);
});
test('answers and errors from before a new game are ignored', async () => {
  const x = setup(), late = [];
  x.page.engine.analyze = () => new Promise((ok, no) => { late.push({ ok, no }); });
  x.s.start();
  x.s.start();
  assert.equal(late.length, 2);
  late[0].no(new Error('late'));
  await new Promise(r => setTimeout(r, 5));
  assert.equal(x.s.failure, null);
  late[1].ok(await quick.analyze(x.s.view()));
  await x.ready();
  assert.equal(x.s.failure, null);
});
test('a silent worker doesn\'t stop the game', async () => {
  const x = setup({ engine: createEngine(() => ({ postMessage() {} }), { limit: 10 }) });
  x.s.start();
  await x.ready();
  x.s.propose(give(x.s));
  await x.until(() => x.s.game.seq === 1);
});
test('mahjong can be declared, taken back, and pays by who threw it', async () => {
  const x = setup();
  x.s.set(x.over({ hands: [[...DEN, 33].sort((a, b) => a - b), [], [], []] }));
  await x.ready();
  x.s.declare();
  await x.until(() => x.s.game.phase === 'over');
  assert.equal(x.page.settings.score, 6 * x.s.game.result.points);
  assert.equal(x.page.settings.level, 2);
  assert.deepEqual([{ winner: 0, from: 2 }, { winner: 1, from: null }, { winner: 1, from: 0 }, { winner: 1, from: 2 }, { wall: true }].map(r => pointsFor({ points: 25, ...r })), [100, -50, -50, -25, 0]);
});
test('a false mahjong and a trade with nothing to trade are explained', async () => {
  const x = setup();
  x.s.set(x.over());
  await x.ready();
  x.s.declare(); x.s.trade(); x.s.takeBack();
  assert.match(x.flashed[0], /don't match/);
  assert.match(x.flashed[1], /no joker/);
  assert.match(x.flashed[2], /Nothing to take back/);
});
test('the problem report holds the error, the game and what led to it', async () => {
  const x = setup();
  x.page.engine.analyze = async () => { throw new Error('broken'); };
  x.s.start();
  await x.until(() => x.s.failure);
  const text = x.log.report({ error: x.s.failure, about: { Build: 'x' }, state: x.s.game });
  for (const want of [/Build: x/, /broken/, /pass seq 0/, /"seed":7/]) assert.match(text, want);
  const log = createLog({ kept: 3 });
  for (let i = 0; i < 9; i++) log.add(String(i));
  assert.deepEqual(log.rows.map(r => r.what), ['6', '7', '8']);
});

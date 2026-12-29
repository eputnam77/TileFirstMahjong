// Runs the coached decision (turn.js) on the live game. The app passes in what
// it needs, so this has no DOM and is tested in node. Adapted from GoYomi.
import { nearest, findMove } from './coach.js';
import { pickQuestions, gradeAhead, clueFor } from './questions.js';
import { priceMove, shouldChallenge, buildChallenge, recoveredNote, MAX_CHALLENGES } from './challenge.js';
import { initialTurn, turnReducer, currentQuestion, canPropose, canAskHelp } from './turn.js';
import { recordTurn, missWeights, focusFor } from './training.js';

export const GUIDES = [
  { key: 'every', label: 'Ask before every move' },
  { key: 'key', label: 'Ask at key moments' },
  { key: 'stop', label: 'Only stop my mistakes' },
  { key: 'off', label: 'Comment after moves' },
];
const CHECK_MS = 12000; // the longest a move waits to be checked

// app: { active(), view(), analysis(), price(move), quiet(), guide(), gameId(), store, play(move, notes), announce(text), hush(), render() }
// analysis(): the read of this decision, or null while it's being made.
// price(move): asks for a move the read left out; onRead() follows.
export function createTrainer(app, { random = Math.random, now = () => Date.now(), later = (f, ms) => setTimeout(f, ms), cancel = clearTimeout } = {}) {
  /** @type {import('./types.js').Turn} */
  let turn = initialTurn;
  let timer = 0, said = { response: null, prompt: '' };

  const promptText = () => {
    const q = currentQuestion(turn), v = app.view();
    if (q) return q.text;
    if (turn.stage === 'challenged') return turn.challenge.text;
    if (turn.stage !== 'choosing') return '';
    return { pass: 'Choose three tiles to pass.', courtesy: 'Choose up to three tiles to trade, or none.', discard: 'Your turn. Choose a tile to throw.', call: 'Do you want this tile?' }[v.phase] || '';
  };
  function speak() {
    const prompt = promptText(), key = prompt && `${turn.node}|${turn.attempts.length}|${prompt}`;
    if (turn.response && turn.response !== said.response) app.announce(turn.response.text);
    if (key && key !== said.prompt) app.announce(prompt);
    said = { response: turn.response, prompt: key || said.prompt };
  }
  function dispatch(event) {
    const before = turn;
    turn = turnReducer(turn, event);
    if (turn === before) return false;
    if (turn.stage !== before.stage) {
      cancel(timer);
      const { stage, node } = turn;
      if (stage === 'checking') timer = later(() => { if (dispatch({ type: 'CHECKED', node, check: null })) app.render(); }, CHECK_MS);
      if (stage === 'playing') later(() => finish(node), 0);
    }
    speak();
    return true;
  }
  function ask() {
    const analysis = app.analysis();
    if (turn.stage !== 'reading' || !analysis) return;
    dispatch({ type: 'READ', node: turn.node, ...pickQuestions({ view: app.view(), analysis }, { often: app.guide(), recent: turn.recent.flat(), misses: missWeights(app.store.rows), random }) });
  }
  function check() {
    const an = app.analysis(), move = turn.proposal, view = app.view();
    if (turn.stage !== 'checking' || !an) return;
    if (!findMove(an, move)) { app.price(move); return; }
    const priced = priceMove(an, move), attempt = turn.attempts.length + 1;
    dispatch({ type: 'CHECKED', node: turn.node, check: priced, challenge: attempt <= MAX_CHALLENGES && shouldChallenge(priced) ? buildChallenge(priced, an, view, attempt) : null });
  }
  function finish(node) {
    if (turn.stage !== 'playing' || turn.node !== node) return;
    const an = app.analysis(), view = app.view(), move = turn.proposal, [first] = turn.attempts, played = turn.attempts.at(-1) || null, notes = [];
    let verdict = null;
    if (turn.expected && played) verdict = gradeAhead(turn.expected.answer, nearest(an, played.grade.m.counts, played.grade.m.exposures)[0]?.dist ?? 14);
    if (first) { const note = recoveredNote(first, played, an, view); if (note) notes.push(note); }
    if (verdict) notes.push(verdict.text);
    if (!app.quiet()) {
      const missed = shouldChallenge(first) ? buildChallenge(first, an, view, 1).step : null;
      app.store.add(recordTurn(turn, { game: app.gameId(), seq: view.seq, at: now(), missed, prediction: verdict && verdict.result }));
    }
    dispatch({ type: 'PLAYED' });
    app.play(move, notes);
  }
  function act(event) {
    app.hush();
    const changed = dispatch(event);
    if (turn.stage === 'checking') check();
    app.render();
    return changed;
  }
  return {
    get turn() { return turn; },
    get question() { return currentQuestion(turn); },
    get prompt() { return promptText(); },
    get focus() { return app.guide() === 'off' ? null : focusFor(app.store.rows, app.gameId()); },
    canPropose: () => canPropose(turn),
    canHelp: () => canAskHelp(turn) && !!app.analysis(),
    act,
    // Follows the game: called before every redraw.
    sync() {
      if (!app.active()) { if (turn.stage !== 'waiting') dispatch({ type: 'WAIT' }); return; }
      const node = `${app.gameId()}|${app.view().seq}`;
      if (turn.node === node) return;
      dispatch({ type: 'STARTED', node, quiet: app.quiet() || app.guide() === 'stop' });
      ask();
    },
    onRead() { ask(); check(); },
    clue() {
      if (!canAskHelp(turn) || !app.analysis()) return;
      const clue = turn.clue || clueFor({ view: app.view(), analysis: app.analysis() });
      act({ type: 'HELPED', clue });
      app.announce(`${clue.intro} ${clue.areas.map(a => `${a.name}: ${a.fact}.`).join(' ')}`);
    },
    showBest() { act({ type: 'HELPED', showed: !turn.showed }); },
    withdraw() { return (turn.stage === 'after' || turn.stage === 'checking') && act({ type: 'WITHDRAWN' }); },
  };
}

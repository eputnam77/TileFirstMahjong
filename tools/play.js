// Plays whole games between AI levels, for tools/levels.js and the tests.
import { newGame, apply, viewOf } from '../src/game.js';
import { choose, asClaim } from '../src/ai.js';

const SEATS = [0, 1, 2, 3];
// One step of the game with every seat played by levels[seat].
export function step(s, levels) {
  const pick = seat => choose(viewOf(s, seat), levels[seat]);
  if (s.phase === 'pass' || s.phase === 'courtesy') return apply(s, { type: s.phase, picks: SEATS.map(i => pick(i).tiles) });
  if (s.phase === 'vote') return apply(s, { type: 'vote', yes: true });
  if (s.phase === 'discard') return apply(s, pick(s.turn));
  return apply(s, { type: 'resolve', claims: SEATS.map(i => i === s.last.seat ? null : asClaim(pick(i))) });
}
export function playGame(seed, levels, onStep = () => {}) {
  let s = newGame({ seed, dealer: seed % 4 });
  while (s.phase !== 'over') { onStep(s); s = step(s, levels); }
  return s;
}

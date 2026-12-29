// The shapes the modules pass to each other, for `npm run types` and for
// reading. A tile is a number, 0-35 (tiles.js). There's no code here.
/**
 * A group on the table. jokers: how many of it are jokers.
 * @typedef {{ tile: number, size: number, jokers: number }} Exposure
 *
 * The whole game (game.js). hands and exposures: by seat. received: what the
 * last pass brought seat 0. last: the latest discard.
 * @typedef {{ v: 1, seed: number, dealer: number, seq: number, wall: number[], hands: number[][], exposures: Exposure[][],
 *   discards: { tile: number, seat: number }[], phase: 'pass'|'vote'|'courtesy'|'discard'|'call'|'over', passNo: number, turn: number,
 *   drawn: number|null, received: number[], last: { tile: number, seat: number }|null, result: any }} State
 *
 * What one seat can see (game.js viewOf). wall: how many tiles are left.
 * @typedef {{ seat: number, phase: State['phase'], seq: number, dealer: number, passNo: number, turn: number, hand: number[], drawn: number|null,
 *   exposures: Exposure[][], discards: number[], wall: number, last: State['last'] }} View
 *
 * What a player does.
 * @typedef {{ type: 'give', tiles: number[] } | { type: 'discard', tile: number } | { type: 'swap', owner: number, index: number }
 *   | { type: 'expose', size: number } | { type: 'skip' } | { type: 'mahjong' }} Move
 *
 * One exact hand of one line (card.js HANDS).
 * @typedef {{ id: number, line: any, tiles: number[], sizes: number[] }} Hand
 *
 * A choice, judged (evaluate.js). counts, exposures: what the player has after it.
 * @typedef {{ key: string, move: Move, value: number, p: number, danger: number, lines: { hand: Hand, p: number }[], counts: number[], exposures: Exposure[], then?: number }} Choice
 *
 * A read: every choice in one view, best first.
 * @typedef {{ seat: number, seq: number, phase: State['phase'], moves: Choice[], unseen: number[], samples: number }} Read
 *
 * One coached decision (turn.js), which lists the stages.
 * @typedef {{ stage: 'waiting'|'reading'|'asking'|'choosing'|'after'|'checking'|'challenged'|'playing', node: string|null, questions: any[], after: boolean, afterAsked: any,
 *   response: { result: string, text: string }|null, answers: { step: string, result: string }[], expected: any, clue: any, showed: boolean, proposal: Move|null, attempts: any[], challenge: any, recent: string[][] }} Turn
 *
 * What session.js and the page ask for reads and moves.
 * @typedef {{ analyze(view: View, options?: { samples?: number, also?: Move[] }): Promise<Read>, choose(view: View, level: number): Promise<Move> }} Engine
 */
export {};

// The rules: a whole hand of American mahjong as plain data. apply() returns a
// new state and never changes the old one, so any state can be kept or gone
// back to. Seats 0-3; play goes 0, 1, 2, 3, and seat + 1 is the player on the
// right. Pure: no DOM, testable in node.
import { JOKER, TYPES, copies, countsOf, fullSet, rng, shuffle, sorted, uniq, without } from './tiles.js';
import { RuleError } from './errors.js';
import { openTo, distance, reachable, closest, winning } from './card.js';

// The Charleston: how many seats to the right each pass goes.
export const PASSES = [
  { dir: 'right', by: 1 }, { dir: 'across', by: 2 }, { dir: 'left', by: 3 },
  { dir: 'left', by: 3 }, { dir: 'across', by: 2 }, { dir: 'right', by: 1 },
];

// phase: 'pass' (passNo says which) -> 'vote' after the third -> 'courtesy'
//   -> 'discard' (turn has 14 tiles) -> 'call' (others may claim) -> ... -> 'over'
/** @returns {import('./types.js').State} */
export function newGame({ seed = 1, dealer = 0 } = {}) {
  const wall = shuffle(fullSet(), rng(seed)), hands = [0, 1, 2, 3].map(() => []);
  for (let s = 0; s < 4; s++) hands[(dealer + s) % 4] = sorted(wall.splice(0, s === 0 ? 14 : 13));
  return { v: 1, seed, dealer, seq: 0, wall, hands, exposures: [[], [], [], []], discards: [], phase: 'pass', passNo: 0, turn: dealer, drawn: null, received: [], last: null, result: null };
}

const remove = (hand, tiles) => {
  const out = without(hand, tiles);
  if (!out) throw new RuleError('That tile isn\'t in the hand.');
  return out;
};

function draw(s, seat) {
  s.turn = seat;
  s.received = [];
  if (!s.wall.length) { s.phase = 'over'; s.result = { wall: true }; s.drawn = null; return; }
  s.drawn = s.wall.shift();
  s.hands[seat] = sorted([...s.hands[seat], s.drawn]);
  s.phase = 'discard';
}

function win(s, seat, from) {
  const hand = winning(countsOf(s.hands[seat]), s.exposures[seat]);
  if (!hand) throw new RuleError('That hand isn\'t on the card.');
  s.phase = 'over';
  s.result = { winner: seat, from, line: hand.line.id, name: hand.line.name, section: hand.line.sectionName, points: hand.line.points, tiles: hand.tiles, sizes: hand.sizes };
}

export const passable = (tiles, n) => tiles.length === n && !tiles.includes(JOKER);

const actions = {
  // picks: three tiles from each seat, passed at the same time.
  pass(s, { picks }) {
    if (s.phase !== 'pass' || !picks.every(p => passable(p, 3))) throw new RuleError('Pass three tiles, and no jokers.');
    const by = PASSES[s.passNo].by, left = s.hands.map((h, i) => remove(h, picks[i]));
    s.hands = left.map((h, i) => sorted([...h, ...picks[(i - by + 4) % 4]]));
    s.received = sorted(picks[(4 - by) % 4]);
    s.phase = s.passNo === 2 ? 'vote' : s.passNo === 5 ? 'courtesy' : 'pass';
    s.passNo++;
  },
  vote(s, { yes }) {
    if (s.phase !== 'vote') throw new RuleError('Nothing to vote on.');
    s.phase = yes ? 'pass' : 'courtesy';
    s.received = [];
  },
  // Up to three tiles with the player across; the smaller offer decides how many.
  courtesy(s, { picks }) {
    if (s.phase !== 'courtesy' || !picks.every(p => p.length <= 3 && passable(p, p.length))) throw new RuleError('Offer up to three tiles, and no jokers.');
    const n = [0, 1, 0, 1].map(i => Math.min(picks[i].length, picks[i + 2].length)), give = picks.map((p, i) => p.slice(0, n[i]));
    s.hands = s.hands.map((h, i) => sorted([...remove(h, give[i]), ...give[(i + 2) % 4]]));
    s.received = sorted(give[2]);
    s.phase = 'discard';
    s.turn = s.dealer;
  },
  // Trades a real tile for the joker in anyone's exposed group.
  swap(s, { owner, index }) {
    const e = s.exposures[owner][index];
    if (s.phase !== 'discard' || !e || !e.jokers) throw new RuleError('No joker to trade for there.');
    s.hands[s.turn] = sorted([...remove(s.hands[s.turn], [e.tile]), JOKER]);
    s.exposures[owner] = s.exposures[owner].map((x, i) => i === index ? { ...x, jokers: x.jokers - 1 } : x);
  },
  mahjong(s) {
    if (s.phase !== 'discard') throw new RuleError('It isn\'t your turn.');
    win(s, s.turn, null);
  },
  discard(s, { tile }) {
    if (s.phase !== 'discard') throw new RuleError('Nothing to discard now.');
    s.hands[s.turn] = remove(s.hands[s.turn], [tile]);
    s.last = { tile, seat: s.turn };
    s.drawn = null;
    s.received = [];
    s.phase = 'call';
  },
  // claims: per seat, null or { type: 'mahjong' } or { type: 'expose', size }.
  // Mahjong comes first, then whoever is next in turn.
  resolve(s, { claims }) {
    if (s.phase !== 'call') throw new RuleError('No discard to claim.');
    const { tile, seat } = s.last, order = [1, 2, 3].map(i => (seat + i) % 4).filter(i => claims[i]);
    const who = order.find(i => claims[i].type === 'mahjong') ?? order[0];
    if (who === undefined) { s.discards = [...s.discards, { tile, seat }]; draw(s, (seat + 1) % 4); return; }
    if (tile === JOKER) throw new RuleError('A discarded joker can\'t be claimed.');
    if (claims[who].type === 'mahjong') { s.hands[who] = sorted([...s.hands[who], tile]); win(s, who, seat); return; }
    const { size } = claims[who], own = Math.min(size - 1, s.hands[who].filter(t => t === tile).length), jokers = size - 1 - own;
    const exposure = { tile, size, jokers };
    if (size < 3 || !openTo([...s.exposures[who], exposure]).length) throw new RuleError('No line on the card uses that group.');
    s.hands[who] = remove(s.hands[who], [...Array(own).fill(tile), ...Array(jokers).fill(JOKER)]);
    s.exposures[who] = [...s.exposures[who], exposure];
    s.turn = who;
    s.phase = 'discard';
  },
};

/** @param {import('./types.js').State} state @param {any} action @returns {import('./types.js').State} */
export function apply(state, action) {
  if (!Object.hasOwn(actions, action.type)) throw new RuleError(`There's no "${action.type}" action.`);
  const s = { ...state, hands: [...state.hands], exposures: [...state.exposures], wall: [...state.wall], seq: state.seq + 1 };
  actions[action.type](s, action);
  return s;
}

// ------------------------------------------------------------------ what one seat can see

// Everything the AI and the coach may use: nothing here depends on another
// player's hidden tiles or on the order of the wall.
/** @param {import('./types.js').State} s @param {number} seat @returns {import('./types.js').View} */
export function viewOf(s, seat) {
  return {
    seat, phase: s.phase, seq: s.seq, dealer: s.dealer, passNo: s.passNo, turn: s.turn, hand: s.hands[seat], drawn: s.turn === seat ? s.drawn : null,
    exposures: s.exposures, discards: s.discards.map(d => d.tile), wall: s.wall.length, last: s.phase === 'call' ? s.last : null,
  };
}

// Tiles by type that this seat hasn't seen: in the wall or another player's hand.
/** @param {import('./types.js').View} view @returns {number[]} */
export function unseenBy(view) {
  const u = Array.from({ length: TYPES }, (_, t) => copies(t));
  for (const t of view.hand) u[t]--;
  for (const t of view.discards) u[t]--;
  if (view.last) u[view.last.tile]--;
  for (const list of view.exposures) for (const e of list) { u[e.tile] -= e.size - e.jokers; u[JOKER] -= e.jokers; }
  return u;
}

// How far off calling has to leave a group's line before it isn't offered.
const WORTH_ASKING = 2;

// What this seat may do with the discard: { mahjong, sizes }. sizes: groups it
// can expose that fit a line it could still reasonably make.
/** @param {import('./types.js').View} view @returns {{ mahjong: boolean, sizes: number[] }} */
export function callOptions(view) {
  const none = { mahjong: false, sizes: [] };
  if (view.phase !== 'call' || view.last.seat === view.seat || view.last.tile === JOKER) return none;
  const { tile } = view.last, mine = view.exposures[view.seat], counts = countsOf(view.hand), unseen = unseenBy(view);
  const full = countsOf([...view.hand, tile]), mahjong = !!winning(full, mine);
  const now = closest(counts, mine, unseen)[0], sizes = [];
  for (const size of [3, 4, 5]) {
    const own = Math.min(size - 1, counts[tile]), jokers = size - 1 - own;
    // Calling with the whole hand would leave nothing to discard: that's mahjong.
    if (jokers > counts[JOKER] || view.hand.length < size) continue;
    const after = [...counts], shown = [...mine, { tile, size, jokers }];
    after[tile] -= own;
    after[JOKER] -= jokers;
    const limit = (now ? now.dist : 14) + WORTH_ASKING;
    if (openTo(shown).some(h => distance(h, after, shown) <= limit && reachable(h, after, shown, unseen))) sizes.push(size);
  }
  return { mahjong, sizes };
}

// Jokers on the table this hand has the tile for: [{ owner, index, tile }].
export const swapsFor = (hand, exposures) => exposures.flatMap((list, owner) => list.map((e, index) => ({ owner, index, tile: e.tile, jokers: e.jokers })))
  .filter(e => e.jokers && hand.includes(e.tile)).map(({ owner, index, tile }) => ({ owner, index, tile }));

export const canWin = (hand, exposures) => winning(countsOf(hand), exposures);
export const discardable = hand => uniq(hand);

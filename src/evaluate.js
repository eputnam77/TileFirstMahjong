// The engine: how good each choice is for one seat, from what it can see.
//
// There is no Stockfish or KataGo for American mahjong, so this is our own. It
// measures the hand against every exact hand on the card, then plays the rest
// of the wall out many times with the unseen tiles shuffled, and counts how
// often each choice gets there before somebody else wins. The same shuffles
// are used for every choice, and the seed comes from the position, so the same
// question always gets the same answer. Pure: no DOM, testable in node.
import { JOKER, TYPES, countsOf, hash, rng, sorted, uniq, without } from './tiles.js';
import { openTo, HANDS, winning } from './card.js';
import { unseenBy, callOptions } from './game.js';

const NEVER = 99;
const EMPTY = [];

// ------------------------------------------------------------------ at a glance

// Rough effort to finish a hand: missing tiles, harder when few are left or
// when they can't be called. Infinity: can't be done.
const costs = new Float64Array(16);
function effort(hand, c, u, shown) {
  let total = 0, n = 0, jokers = c[JOKER], spare = c[JOKER] + u[JOKER];
  const { tiles, sizes } = hand, closed = hand.line.closed;
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    if (shown && shown[t]) continue;
    const miss = sizes[i] - c[t];
    if (miss <= 0) continue;
    const left = u[t];
    if (sizes[i] < 3) {
      if (miss > left) return Infinity;
      total += miss * (1.75 + 0.55 * (4 - Math.min(4, left)));
    } else {
      if (miss > left && (spare -= miss - left) < 0) return Infinity;
      for (let k = 0; k < miss && n < 16; k++) costs[n++] = k < left ? (closed ? 1.6 : 1) + 0.3 * (4 - Math.min(4, left - k)) : 2.4;
    }
  }
  // Jokers go where they save the most.
  while (jokers-- > 0 && n > 0) {
    let at = 0;
    for (let k = 1; k < n; k++) if (costs[k] > costs[at]) at = k;
    costs[at] = costs[--n];
  }
  for (let k = 0; k < n; k++) total += costs[k];
  return total;
}

const SHARP = 1.5; // how much one unit of effort counts
const maskOf = exposures => { if (!exposures.length) return null; const m = new Uint8Array(TYPES); for (const e of exposures) m[e.tile] = 1; return m; };

// One number for a hand's prospects: many easy lines beat one. Higher is better.
export function glance(c, exposures, u, hands = openTo(exposures)) {
  const shown = maskOf(exposures);
  let sum = 1e-12;
  for (const h of hands) { const e = effort(h, c, u, shown); if (e < 14) sum += Math.exp(-SHARP * e); }
  return Math.log(sum);
}

// ------------------------------------------------------------------ playing it out

// How likely a game still going with `a` tiles in the wall is still going at
// `b`: measured from the AIs' own games (tools/levels.js prints it).
const GOING = [0.05, 0.09, 0.17, 0.31, 0.50, 0.72, 0.88, 0.96, 1, 1, 1];
const going = wall => { const x = Math.min(9.99, Math.max(0, wall / 10)), i = Math.floor(x); return GOING[i] + (GOING[i + 1] - GOING[i]) * (x - i); };
// The chance that a tile an opponent draws shows up as a discard we could claim.
const SHOWN = 0.55;
const SLOTS = 8;

// The futures: for each one, when each kind of tile comes to us (own) and when
// one is thrown (out), counted in our own draws.
export function futures({ unseen, wall, offset, extra = 0, samples, seed }) {
  const deck = [];
  for (let t = 0; t < TYPES; t++) for (let i = 0; i < unseen[t]; i++) deck.push(t);
  const random = rng(seed), size = TYPES * SLOTS, own = new Uint8Array(samples * size).fill(NEVER), out = new Uint8Array(samples * size).fill(NEVER);
  const nOwn = new Uint8Array(TYPES), nOut = new Uint8Array(TYPES), length = Math.min(deck.length, wall + extra);
  for (let s = 0; s < samples; s++) {
    nOwn.fill(0); nOut.fill(0);
    let round = 0;
    for (let j = 0; j < length; j++) {
      const k = j + Math.floor(random() * (deck.length - j)), t = deck[k];
      deck[k] = deck[j]; deck[j] = t;
      const at = s * size + t * SLOTS;
      if (j < extra) { if (nOwn[t] < SLOTS) own[at + nOwn[t]++] = 0; continue; }
      if ((j - extra) % 4 === offset) { round++; if (nOwn[t] < SLOTS) own[at + nOwn[t]++] = round; }
      else if (random() < SHOWN && t !== JOKER && nOut[t] < SLOTS) out[at + nOut[t]++] = round;
    }
  }
  const rounds = Math.ceil(wall / 4) + 1, alive = new Float64Array(NEVER + 1);
  for (let r = 0; r <= rounds; r++) alive[r] = going(Math.max(0, wall - r * 4)) / going(wall);
  return { own, out, size, samples, alive };
}

const big = new Uint8Array(32);
// The round in which future s completes this hand, NEVER if it doesn't.
function finish(hand, c, shown, f, s) {
  const base = s * f.size, { tiles, sizes } = hand, closed = hand.line.closed, { own, out } = f;
  let n = 0, last = 0, second = 0, lastTile = -1;
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    if (shown && shown[t]) continue;
    const miss = sizes[i] - c[t];
    if (miss <= 0) continue;
    const at = base + t * SLOTS;
    if (sizes[i] < 3) {
      const when = miss > SLOTS ? NEVER : own[at + miss - 1];
      if (when >= last) { second = Math.max(last, miss > 1 ? own[at + miss - 2] : 0); last = when; lastTile = t; } else if (when > second) second = when;
      continue;
    }
    for (let k = 0; k < miss; k++) {
      let when = k < SLOTS ? own[at + k] : NEVER;
      // The tile that completes a group can be called.
      if (k === miss - 1 && !closed) {
        const from = k ? own[at + k - 1] : 0;
        for (let q = 0; q < SLOTS && out[at + q] < when; q++) if (out[at + q] >= from) { when = out[at + q]; break; }
      }
      big[n++] = when;
    }
  }
  if (n) {
    // Latest first; jokers held, and then jokers drawn, stand in for the slowest.
    for (let i = 1; i < n; i++) { const v = big[i]; let j = i - 1; while (j >= 0 && big[j] < v) { big[j + 1] = big[j]; j--; } big[j + 1] = v; }
    let k = c[JOKER], best = k < n ? big[k] : 0;
    for (let q = 0; q < SLOTS && k + q < n; q++) {
      const drawn = own[base + JOKER * SLOTS + q];
      if (drawn >= best) break;
      best = Math.min(best, Math.max(drawn, k + q + 1 < n ? big[k + q + 1] : 0));
    }
    if (best > last) return best;
    if (best > second) second = best;
  }
  // The very last tile of the hand can be anybody's discard, even for a pair.
  if (lastTile >= 0 && last > second && second < NEVER) {
    const at = base + lastTile * SLOTS;
    for (let q = 0; q < SLOTS && out[at + q] < last; q++) if (out[at + q] >= second) return out[at + q];
  }
  return last;
}

const NEAR = 44; // exact hands played out for each choice
// Knowing the future lets a hand pick the line that happens to come in, so the
// chance of the single best line counts too. The mix was set by self-play.
const FORESIGHT = 0.45;

// { p: chance to win, lines: [{ hand, p }] best first }
function playOut(c, exposures, u, f) {
  const shown = maskOf(exposures), list = [];
  for (const h of openTo(exposures)) { const e = effort(h, c, u, shown); if (e < 16) list.push({ hand: h, e }); }
  list.sort((a, b) => a.e - b.e || a.hand.id - b.hand.id);
  if (list.length > NEAR) list.length = NEAR;
  const sums = new Float64Array(list.length);
  let any = 0;
  for (let s = 0; s < f.samples; s++) {
    let top = 0;
    for (let i = 0; i < list.length; i++) {
      const v = f.alive[finish(list[i].hand, c, shown, f, s)];
      if (v) { sums[i] += v; if (v > top) top = v; }
    }
    any += top;
  }
  const lines = list.map((x, i) => ({ hand: x.hand, p: sums[i] / f.samples })).sort((a, b) => b.p - a.p);
  const one = lines.length ? lines[0].p : 0;
  return { p: FORESIGHT * any / f.samples + (1 - FORESIGHT) * one, lines: lines.slice(0, 6) };
}

// ------------------------------------------------------------------ danger

// For each opponent showing tiles: how likely each tile is to be the one they need.
export function dangers(view, unseen) {
  const out = new Float64Array(TYPES);
  view.exposures.forEach((list, seat) => {
    if (seat === view.seat || !list.length) return;
    const shownTiles = list.reduce((n, e) => n + e.size, 0), late = Math.sqrt(1 - Math.min(99, view.wall) / 99);
    const ready = (shownTiles >= 10 ? 0.8 : shownTiles >= 7 ? 0.5 : 0.2) * late;
    const mask = maskOf(list), zero = new Array(TYPES).fill(0);
    let total = 0;
    const wants = new Float64Array(TYPES);
    for (const h of openTo(list)) {
      const e = effort(h, zero, unseen, mask);
      if (e === Infinity) continue;
      const w = Math.exp(-0.25 * e), rest = h.tiles.filter(t => !mask[t]);
      total += w;
      for (const t of rest) wants[t] += w / rest.length;
    }
    if (total) for (let t = 0; t < TYPES; t++) out[t] = 1 - (1 - out[t]) * (1 - ready * wants[t] / total);
  });
  return out;
}

// ------------------------------------------------------------------ every choice

const seedOf = view => hash(`${view.seat}|${view.phase}|${view.passNo}|${view.wall}|${view.hand}|${view.discards}|${view.last ? view.last.tile : ''}|${JSON.stringify(view.exposures)}`);
export const keyOf = m => m.type === 'discard' ? `d${m.tile}` : m.type === 'give' ? `g${sorted(m.tiles)}` : m.type === 'expose' ? `e${m.size}` : m.type;

// Sets of three to give away, most promising first.
function givingChoices(view, unseen, count) {
  const counts = countsOf(view.hand), free = uniq(view.hand).filter(t => t !== JOKER), seen = new Set(), out = [];
  const near = openTo(EMPTY).map(h => ({ h, e: effort(h, counts, unseen, null) })).sort((a, b) => a.e - b.e).slice(0, 160).map(x => x.h);
  for (const a of free) for (const b of free) for (const c of free) {
    if (a > b || b > c) continue;
    const tiles = [a, b, c], key = tiles.join();
    if (seen.has(key) || !without(view.hand, tiles)) continue;
    seen.add(key);
    const after = [...counts];
    for (const t of tiles) after[t]--;
    out.push({ tiles, v: glance(after, EMPTY, unseen, near) });
  }
  return out.sort((x, y) => y.v - x.v).slice(0, count).map(x => x.tiles);
}

// Reads every choice in view, plus any in `also` (moves the player made up).
// moves: [{ key, move, value, p, danger, lines, counts, exposures }], best first.
// value is what choices are compared by: the chance to win, less the risk of
// throwing somebody else their last tile.
// salt: other shuffles, to check one read against another (tools/coach-audit.js).
/** @param {import('./types.js').View} view @param {{ samples?: number, also?: import('./types.js').Move[], salt?: number }} [options] @returns {import('./types.js').Read} */
export function analyze(view, { samples = 600, also = [], salt = 0 } = {}) {
  const unseen = unseenBy(view), counts = countsOf(view.hand), mine = view.exposures[view.seat], seed = seedOf(view) + salt, after = view.dealer + 1;
  const risk = view.phase === 'discard' || view.phase === 'call' ? dangers(view, unseen) : new Float64Array(TYPES);
  const make = new Map(), moves = [];
  const future = (offset, extra) => {
    const key = `${offset}|${extra}`;
    if (!make.has(key)) make.set(key, futures({ unseen, wall: view.wall, offset, extra, samples, seed }));
    return make.get(key);
  };
  const rate = (move, c, exposures, offset, { extra = 0, throws = null } = {}) => {
    const { p, lines } = playOut(c, exposures, unseen, future(offset, extra)), danger = throws === null ? 0 : risk[throws];
    return { key: keyOf(move), move, p, danger, value: p * (1 - danger) - 0.3 * danger, lines, counts: c, exposures };
  };
  const bestDiscard = (move, c, exposures) => {
    let best = null;
    for (let t = 0; t < TYPES; t++) {
      if (!c[t] || (t === JOKER && c.some((n, i) => n && i !== JOKER))) continue;
      const left = [...c];
      left[t]--;
      const r = rate(move, left, exposures, 3, { throws: t });
      if (!best || r.value > best.value) best = { ...r, then: t };
    }
    return best;
  };

  if (view.phase === 'pass' || view.phase === 'courtesy') {
    const offset = (view.seat - after + 8) % 4, choices = givingChoices(view, unseen, view.phase === 'pass' ? 14 : 5);
    if (view.phase === 'courtesy') {
      const extra = choices.slice(0, 3).flatMap(ts => [ts.slice(0, 2), ts.slice(1), [ts[0], ts[2]], [ts[0]], [ts[1]], [ts[2]]]);
      choices.push([], ...extra);
    }
    const all = new Map([...choices, ...also.flatMap(m => m.type === 'give' ? [m.tiles] : [])].map(ts => [sorted(ts).join(), sorted(ts)]));
    for (const tiles of all.values()) {
      const c = [...counts];
      for (const t of tiles) c[t]--;
      moves.push(rate({ type: 'give', tiles }, c, EMPTY, offset, { extra: tiles.length }));
    }
  } else if (view.phase === 'discard') {
    if (winning(counts, mine)) moves.push({ key: 'mahjong', move: { type: 'mahjong' }, p: 1, danger: 0, value: 1, lines: [{ hand: winning(counts, mine), p: 1 }], counts, exposures: mine });
    for (const tile of uniq(view.hand)) {
      const c = [...counts];
      c[tile]--;
      moves.push(rate({ type: 'discard', tile }, c, mine, 3, { throws: tile }));
    }
  } else if (view.phase === 'call') {
    const { mahjong, sizes } = callOptions(view), { tile, seat } = view.last;
    if (mahjong) { const c = [...counts]; c[tile]++; moves.push({ key: 'mahjong', move: { type: 'mahjong' }, p: 1, danger: 0, value: 1, lines: [{ hand: winning(c, mine), p: 1 }], counts: c, exposures: mine }); }
    moves.push(rate({ type: 'skip' }, counts, mine, (view.seat - seat - 1 + 4) % 4));
    for (const size of sizes) {
      const own = Math.min(size - 1, counts[tile]), jokers = size - 1 - own, c = [...counts];
      c[tile] -= own;
      c[JOKER] -= jokers;
      moves.push(bestDiscard({ type: 'expose', size }, c, [...mine, { tile, size, jokers }]));
    }
  }
  moves.sort((a, b) => b.value - a.value || (a.key < b.key ? -1 : 1));
  return { seat: view.seat, seq: view.seq, phase: view.phase, moves, unseen, samples };
}

export const handById = id => HANDS[id];

// The raw numbers run low, so what the coach says is what came true when Crane
// played itself (tools/calibrate.js): [said, came true].
const CAME_TRUE = [[-1, 0], [0, 0], [0.006, 0.02], [0.016, 0.06], [0.031, 0.11], [0.051, 0.17], [0.075, 0.23], [0.106, 0.29], [0.14, 0.34], [0.18, 0.38], [0.225, 0.41],
  [0.276, 0.46], [0.33, 0.52], [0.39, 0.56], [0.456, 0.58], [0.6, 0.62], [0.75, 0.66], [0.84, 0.8], [1, 1]];
export function chance(value) {
  const i = Math.max(1, CAME_TRUE.findIndex(([x]) => x >= value)), [a, p] = CAME_TRUE[i - 1], [b, q] = CAME_TRUE[i];
  return value >= 1 ? 1 : p + (q - p) * (value - a) / (b - a);
}

// Reads the card (card-data.js): every line spelled out as each exact set of
// tiles that completes it, and how far a hand is from each one. Pure.
import { CARD } from './card-data.js';
import { FLOWER, JOKER, RED, tileName, copies } from './tiles.js';

const FIXED = { F: FLOWER, N: 27, E: 28, W: 29, S: 30, Rd: 31, Gr: 32, Wh: 33 };

export const parseGroups = text => text.split(' ').map(g => {
  const [tile, n] = g.split('*');
  return { tile, size: +n };
});

// The tile a group stands for, given the suits of A, B and C and the number x. -1: off the end.
function tileFor(spec, suits, x) {
  if (spec in FIXED) return FIXED[spec];
  if (spec[0] === 'd') return RED + suits['ABC'.indexOf(spec[1])];
  const rest = spec.slice(1), n = rest === 'x' ? x : rest === 'm' ? 10 - x : rest[0] === 'x' ? x + +rest.slice(1) : +rest;
  return n >= 1 && n <= 9 ? suits['ABC'.indexOf(spec[0])] * 9 + n - 1 : -1;
}

const ORDERS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

// Every exact hand of a line: [{ line, tiles, sizes }], repeats left out.
export function expand(line) {
  const groups = parseGroups(line.groups), seen = new Set(), out = [];
  for (const suits of ORDERS) {
    for (const x of line.x || [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      const tiles = groups.map(g => tileFor(g.tile, suits, x));
      if (tiles.includes(-1) || new Set(tiles).size < tiles.length) continue;
      const key = groups.map((g, i) => `${tiles[i]}*${g.size}`).sort().join();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ line, tiles, sizes: groups.map(g => g.size) });
    }
  }
  return out;
}

export const LINES = CARD.sections.flatMap(s => s.lines.map(l => ({ ...l, section: s.id, sectionName: s.name })));
/** @type {import('./types.js').Hand[]} */
export const HANDS = LINES.flatMap(expand).map((h, id) => ({ ...h, id }));
export const sectionName = id => CARD.sections.find(s => s.id === id).name;

// ------------------------------------------------------------------ what a hand can still become

const cache = new Map();
// The exact hands these exposures still allow. exposures: [{ tile, size }].
export function openTo(exposures) {
  if (!exposures.length) return HANDS;
  const key = exposures.map(e => `${e.tile}*${e.size}`).sort().join();
  if (!cache.has(key)) {
    if (cache.size > 3000) cache.clear();
    cache.set(key, HANDS.filter(h => !h.line.closed && exposures.every(e => { const i = h.tiles.indexOf(e.tile); return i >= 0 && h.sizes[i] === e.size; })));
  }
  return cache.get(key);
}

// How many tiles short of `hand` these are. counts: tiles held by type,
// jokers included; exposures count as finished groups. Jokers fill only groups of 3 or more.
export function distance(hand, counts, exposures = []) {
  let small = 0, big = 0;
  for (let i = 0; i < hand.tiles.length; i++) {
    const t = hand.tiles[i], n = hand.sizes[i];
    if (exposures.length && exposures.some(e => e.tile === t)) continue;
    const miss = n - counts[t];
    if (miss > 0) { if (n >= 3) big += miss; else small += miss; }
  }
  return small + Math.max(0, big - counts[JOKER]);
}

// Whether it can still be finished: tiles that are gone can only be replaced by
// jokers, and only in groups of 3 or more. unseen: tiles by type not seen yet.
export function reachable(hand, counts, exposures, unseen) {
  let jokers = counts[JOKER] + unseen[JOKER];
  for (let i = 0; i < hand.tiles.length; i++) {
    const t = hand.tiles[i];
    if (exposures.length && exposures.some(e => e.tile === t)) continue;
    const short = hand.sizes[i] - counts[t] - unseen[t];
    if (short > 0 && (hand.sizes[i] < 3 || (jokers -= short) < 0)) return false;
  }
  return true;
}

// The tiles still wanted: [{ tile, n, big }]: n of them, before jokers are used.
export function missing(hand, counts, exposures = []) {
  const out = [];
  hand.tiles.forEach((t, i) => {
    if (exposures.some(e => e.tile === t)) return;
    const n = hand.sizes[i] - counts[t];
    if (n > 0) out.push({ tile: t, n, big: hand.sizes[i] >= 3 });
  });
  return out;
}

// The closest hands, nearest first: [{ hand, dist }], `within` of the best.
export function closest(counts, exposures, unseen, within = 0) {
  const all = [];
  let best = 99;
  for (const hand of openTo(exposures)) {
    const dist = distance(hand, counts, exposures);
    if (dist > best + within || !reachable(hand, counts, exposures, unseen)) continue;
    if (dist < best) best = dist;
    all.push({ hand, dist });
  }
  return all.filter(h => h.dist <= best + within).sort((a, b) => a.dist - b.dist || b.hand.line.points - a.hand.line.points);
}

// The exact hand these 14 tiles make, worth the most, or null.
export function winning(counts, exposures) {
  const total = counts.reduce((s, n) => s + n, 0) + exposures.reduce((s, e) => s + e.size, 0);
  if (total !== 14) return null;
  let best = null;
  for (const h of openTo(exposures)) if (distance(h, counts, exposures) === 0 && (!best || h.line.points > best.line.points)) best = h;
  return best;
}

export const handText = hand => hand.tiles.map((t, i) => `${hand.sizes[i]} × ${tileName(t)}`).join(', ');

// What's wrong with a card, for the tests: [] when nothing is.
export function cardProblems(card) {
  const out = [], ids = new Set();
  for (const s of card.sections) for (const l of s.lines) {
    const groups = parseGroups(l.groups);
    if (ids.has(l.id)) out.push(`${l.id}: used twice`);
    ids.add(l.id);
    if (groups.reduce((n, g) => n + g.size, 0) !== 14) out.push(`${l.id}: not 14 tiles`);
    const hands = expand(l);
    if (!hands.length) out.push(`${l.id}: no hands`);
    for (const h of hands) h.tiles.forEach((t, i) => { if (h.sizes[i] < 3 && h.sizes[i] > copies(t)) out.push(`${l.id}: impossible`); });
  }
  return out;
}

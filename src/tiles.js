// The 152 tiles. A tile is its type, 0-35: Craks 1-9, Bams 1-9, Dots 1-9, winds,
// dragons, flower, joker. Pure: no DOM, testable in node.
export const NORTH = 27, EAST = 28, WEST = 29, SOUTH = 30, RED = 31, GREEN = 32, WHITE = 33, FLOWER = 34, JOKER = 35, TYPES = 36;
export const SUITS = ['Crak', 'Bam', 'Dot'];
const HONORS = ['North', 'East', 'West', 'South', 'Red Dragon', 'Green Dragon', 'White Dragon', 'Flower', 'Joker'];

export const copies = t => t >= FLOWER ? 8 : 4;
export const suitOf = t => t < 27 ? Math.floor(t / 9) : -1;
export const rankOf = t => t < 27 ? t % 9 + 1 : 0;
export const tileName = t => t < 27 ? `${rankOf(t)} ${SUITS[suitOf(t)]}` : HONORS[t - 27];
export const plural = (n, w) => `${n} ${n === 1 ? w : `${w}s`}`;
export const join = xs => xs.length < 2 ? xs[0] || '' : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
export const cap = s => s && s[0].toUpperCase() + s.slice(1);

export function countsOf(tiles) {
  const c = new Array(TYPES).fill(0);
  for (const t of tiles) c[t]++;
  return c;
}
export const sorted = tiles => [...tiles].sort((a, b) => a - b);
export const uniq = tiles => [...new Set(tiles)];
// `from` with one copy of each of `tiles` taken out; null when one isn't there.
export function without(from, tiles) {
  const out = [...from];
  for (const t of tiles) {
    const i = out.indexOf(t);
    if (i < 0) return null;
    out.splice(i, 1);
  }
  return out;
}

// A seeded generator (mulberry32), so games and reads can be repeated exactly.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
export function shuffle(list, random) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export function fullSet() {
  const out = [];
  for (let t = 0; t < TYPES; t++) for (let i = 0; i < copies(t); i++) out.push(t);
  return out;
}

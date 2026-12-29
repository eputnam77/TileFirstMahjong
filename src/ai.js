// The AI players. The first three levels judge at a glance; the top
// two play the wall out (evaluate.js). All see only their own seat's view. Pure.
import { JOKER, countsOf, hash, rng, uniq } from './tiles.js';
import { winning } from './card.js';
import { unseenBy, callOptions, swapsFor } from './game.js';
import { analyze, glance } from './evaluate.js';

// noise, waver: how loosely it judges. eager: how much it likes calling. samples: futures played out.
export const LEVELS = [
  { name: 'Seedling', blurb: 'Just learned the rules. Plays by feel.', noise: 2.6, eager: 1.2 },
  { name: 'Sparrow', blurb: 'Knows the card, but breaks up good hands.', noise: 1.1, eager: 0.5 },
  { name: 'Magpie', blurb: 'Keeps its best lines together.', noise: 0.6, eager: 0.2 },
  { name: 'Crane', blurb: 'Counts what\'s left and stays flexible.', samples: 40, waver: 0.008 },
  { name: 'Phoenix', blurb: 'Reads far ahead and watches your exposures.', samples: 300, waver: 0 },
];

const gauss = random => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

// The action a seat takes: { type: 'give', tiles }, 'discard', 'swap', 'mahjong',
// 'skip' or 'expose'.
/** @param {import('./types.js').View} view @param {number} level @returns {import('./types.js').Move} */
export function choose(view, level) {
  const L = LEVELS[level], random = rng(hash(`${level}|${view.seq}|${view.seat}|${view.hand}|${view.wall}`));
  const counts = countsOf(view.hand), mine = view.exposures[view.seat], unseen = unseenBy(view), noisy = v => v + L.noise * gauss(random);

  const playedOut = () => {
    const moves = analyze(view, { samples: L.samples }).moves.map(m => ({ m, v: m.key === 'mahjong' ? 9 : m.value + L.waver * gauss(random) }));
    return moves.reduce((a, b) => b.v > a.v ? b : a).m.move;
  };

  if (view.phase === 'pass' || view.phase === 'courtesy') {
    if (L.samples) return playedOut();
    const c = [...counts], tiles = [], now = glance(c, [], unseen);
    for (let i = 0; i < 3; i++) {
      let best = null;
      for (const t of uniq(view.hand)) {
        if (t === JOKER || !c[t]) continue;
        c[t]--;
        const v = noisy(glance(c, [], unseen));
        c[t]++;
        if (!best || v > best.v) best = { t, v };
      }
      if (view.phase === 'courtesy' && best.v < now - 0.25) break;
      c[best.t]--;
      tiles.push(best.t);
    }
    return { type: 'give', tiles };
  }

  if (view.phase === 'discard') {
    if (winning(counts, mine)) return { type: 'mahjong' };
    for (const s of swapsFor(view.hand, view.exposures)) {
      const c = [...counts];
      c[s.tile]--;
      c[JOKER]++;
      if (glance(c, mine, unseen) >= glance(counts, mine, unseen)) return { type: 'swap', ...s };
    }
    if (L.samples) return playedOut();
    let best = null;
    for (const t of uniq(view.hand)) {
      if (t === JOKER && view.hand.some(x => x !== JOKER)) continue;
      const c = [...counts];
      c[t]--;
      const v = noisy(glance(c, mine, unseen));
      if (!best || v > best.v) best = { t, v };
    }
    return { type: 'discard', tile: best.t };
  }

  const { mahjong, sizes } = callOptions(view);
  if (mahjong) return { type: 'mahjong' };
  if (!sizes.length) return { type: 'skip' };
  if (L.samples) return playedOut();
  const { tile } = view.last;
  /** @type {{ move: import('./types.js').Move, v: number }} */
  let best = { move: { type: 'skip' }, v: noisy(glance(counts, mine, unseen)) };
  for (const size of sizes) {
    const own = Math.min(size - 1, counts[tile]), jokers = size - 1 - own, shown = [...mine, { tile, size, jokers }], c = [...counts];
    c[tile] -= own;
    c[JOKER] -= jokers;
    // The best it can be after throwing something.
    let top = -Infinity;
    for (const t of uniq(view.hand)) if (t !== JOKER && c[t]) { c[t]--; top = Math.max(top, glance(c, shown, unseen)); c[t]++; }
    const v = noisy(top) + L.eager - 0.6;
    if (v > best.v) best = { move: { type: 'expose', size }, v };
  }
  return best.move;
}

export const asClaim = move => move.type === 'skip' ? null : move;

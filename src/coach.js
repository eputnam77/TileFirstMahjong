// Grades a choice and says why. Facts come from the card and the read
// (evaluate.js); every sentence is backed by one. Pure: no DOM, testable in node.
import { JOKER, countsOf, tileName, join, plural, uniq } from './tiles.js';
import { closest, missing, winning, openTo } from './card.js';
import { chance, keyOf } from './evaluate.js';

export const SEAT_NAMES = ['You', 'Right', 'Across', 'Left'];

// A choice loses the difference in chance to win between it and the best one.
// The chance shown flattens out for strong hands, where the raw value still
// tells choices apart, so whichever difference is bigger counts.
const lossOf = (best, m) => Math.max(0, chance(best.value) - chance(m.value), best.value - m.value);
export const GRADES = [
  { key: 'best', label: 'Best', upTo: 0.006, color: '#6fcf97' },
  { key: 'good', label: 'Good', upTo: 0.03, color: '#a8d5a2' },
  { key: 'inaccuracy', label: 'Slightly off', upTo: 0.06, color: '#f2d16b' },
  { key: 'mistake', label: 'Mistake', upTo: 0.12, color: '#f0a35e' },
  { key: 'blunder', label: 'Big mistake', upTo: Infinity, color: '#ec7a6c' },
];
export const isMistake = key => key === 'mistake' || key === 'blunder';

export const findMove = (an, move) => an.moves.find(m => m.key === keyOf(move)) || null;
export function gradeMove(an, move) {
  const m = findMove(an, move);
  if (!m) return null;
  const loss = lossOf(an.moves[0], m), g = GRADES.find(x => loss < x.upTo);
  return { key: g.key, label: g.label, color: g.color, loss, chance: chance(m.p), bestChance: chance(an.moves[0].p), m, best: an.moves[0] };
}

export const listTiles = tiles => join(uniq(tiles).map(t => { const n = tiles.filter(x => x === t).length; return n > 1 ? `${n} × ${tileName(t)}` : tileName(t); }));
export function moveName(move, tile = null) {
  switch (move.type) {
    case 'discard': return `throw ${tileName(move.tile)}`;
    case 'give': return move.tiles.length ? `pass ${listTiles(move.tiles)}` : 'pass nothing';
    case 'expose': return `call for a group of ${move.size}`;
    case 'mahjong': return 'declare mahjong';
    default: return tile === null ? 'let it go' : `let the ${tileName(tile)} go`;
  }
}

// The closest hands to these tiles, `within` of the best.
export const nearest = (an, counts, exposures, within = 0) => closest(counts, exposures, an.unseen, within);
const distOf = (an, m) => nearest(an, m.counts, m.exposures)[0]?.dist ?? 14;
const uses = (hand, t) => hand.tiles.includes(t);
const pct = p => `${Math.round(100 * p)}%`;
const lineOf = m => m.lines[0] && m.lines[0].hand.line.name;
const away = n => n === 0 ? 'complete' : `${plural(n, 'tile')} from mahjong`;

// The tiles a choice gives up that the best choice's lines still need: [{ tile, line }].
function broken(an, m, best) {
  const gone = m.move.type === 'discard' ? [m.move.tile] : m.move.type === 'give' ? m.move.tiles : [];
  return uniq(gone).flatMap(tile => {
    const line = best.lines.slice(0, 3).find(({ hand }) => { const i = hand.tiles.indexOf(tile); return i >= 0 && m.counts[tile] < hand.sizes[i]; });
    return line ? [{ tile, line: line.hand.line.name }] : [];
  });
}

const whoNeeds = (view, tile) => view.exposures.flatMap((list, seat) => seat !== view.seat && list.length && openTo(list).some(h => uses(h, tile) && !list.some(e => e.tile === tile)) ? [seat] : []);

// Why a choice is worth making, best reason first.
export function whyGood(an, m, view) {
  const { move } = m, out = [], before = countsOf(view.hand), d = distOf(an, m), top = lineOf(m);
  if (move.type === 'mahjong') return [`Your hand is complete: ${m.lines[0].hand.line.name}.`];
  if (move.type === 'expose') {
    const was = nearest(an, before, view.exposures[view.seat])[0]?.dist ?? 14;
    if (d < was) out.push(`It takes you from ${was} to ${away(d)}.`);
    const left = an.unseen[view.last.tile];
    if (left <= 1) out.push(left ? 'Only one more is out there.' : 'It\'s the last one.');
    if (top) out.push(`${top} still works with the group on show.`);
    return out;
  }
  if (move.type === 'skip') {
    const was = d, calls = an.moves.filter(x => x.move.type === 'expose');
    if (calls.length && calls.every(x => distOf(an, x) >= was)) out.push('Calling wouldn\'t bring you any closer.');
    else out.push('Calling would lock you into fewer lines.');
    if (top) out.push(`You keep ${top} open${m.lines[0].hand.line.closed ? ', which has to stay concealed' : ''}.`);
    return out;
  }
  const gone = move.type === 'discard' ? [move.tile] : move.tiles;
  if (!gone.length) return ['Every tile you hold is doing something.'];
  if (gone[0] === JOKER) {
    const stuck = m.lines[0] && m.lines[0].p > 0 && !missing(m.lines[0].hand, m.counts, m.exposures).some(n => n.big);
    return [stuck ? `${top} only needs pairs or singles now, and a joker can't stand in for those.` : 'Your hand has little chance left.', 'Nobody can call a joker, so it\'s a safe throw.'];
  }
  const near = nearest(an, before, m.exposures, 1), idle = uniq(gone).filter(t => !near.some(({ hand }) => uses(hand, t)));
  if (idle.length === uniq(gone).length) out.push(`None of your closest lines uses ${gone.length > 1 ? 'them' : 'it'}.`);
  else if (idle.length) out.push(`None of your closest lines uses ${listTiles(idle)}.`);
  if (top) out.push(`It keeps ${top} going: you're ${away(d)}.`);
  if (move.type === 'discard') {
    const others = an.moves.some(x => x.danger > 0.06);
    if (others && m.danger < 0.02) out.push('It looks safe against what\'s showing.');
  }
  return out;
}

// What a choice costs, in words. [] when it costs nothing worth saying.
export function whyBad(an, m, view) {
  const best = an.moves[0], { move } = m, out = [];
  if (m === best) return out;
  if (best.move.type === 'mahjong') return [`You had mahjong: ${best.lines[0].hand.line.name}.`];
  if (move.type === 'discard' && move.tile === JOKER) out.push('A joker fits any group of three or more, so it\'s nearly always worth keeping.');
  const lost = broken(an, m, best), d = distOf(an, m), b = distOf(an, best);
  if (lost.length) out.push(`${lost[0].line} needs ${lost.length > 1 && lost[1].line === lost[0].line ? join(lost.filter(x => x.line === lost[0].line).map(x => tileName(x.tile))) : `that ${tileName(lost[0].tile)}`}.`);
  if (d > b) out.push(`It leaves you ${away(d)} instead of ${b}.`);
  if (m.danger > best.danger + 0.04) {
    const [seat] = whoNeeds(view, move.tile);
    if (seat !== undefined) out.push(`${SEAT_NAMES[seat]} may be waiting for it: their exposed tiles fit lines that use it.`);
  }
  if (move.type === 'expose' && !out.length) out.push('The group is locked once it\'s on show, and that rules out lines you still had.');
  if (move.type === 'skip' && best.move.type === 'expose' && !out.length) out.push(`Calling would have moved ${lineOf(best) || 'your hand'} along.`);
  if (!out.length) out.push(`It leaves fewer ways to finish: about ${pct(chance(m.p))} to win, against ${pct(chance(best.p))}.`);
  return out;
}

// The comment on a move that has been made: { grade, text: [sentences], better }.
export function feedbackFor(an, move, view) {
  const g = gradeMove(an, move);
  if (!g) return null;
  const off = g.key !== 'best' && g.key !== 'good', tile = view.last && view.last.tile;
  return {
    grade: { key: g.key, label: g.label, color: g.color, loss: g.loss, chance: g.chance },
    did: moveName(move, tile), text: off ? whyBad(an, g.m, view).slice(0, 2) : whyGood(an, g.m, view).slice(0, 2),
    better: off ? { name: moveName(g.best.move, tile), why: whyGood(an, g.best, view).slice(0, 2) } : null,
  };
}

// ------------------------------------------------------------------ best moves

const MAX_HINTS = 3;
// The choices worth showing, best first. Judged by the same read that grades
// them once made, so nothing shown here is ever called a mistake.
export function hintsFor(an, view) {
  const kept = [];
  for (const m of an.moves) {
    const g = gradeMove(an, m.move);
    if (kept.length >= MAX_HINTS || (g.key !== 'best' && g.key !== 'good')) break;
    kept.push({ move: m.move, name: moveName(m.move, view.last && view.last.tile), best: !kept.length, chance: g.chance, why: whyGood(an, m, view).slice(0, 2).join(' ') });
  }
  return kept;
}

// ------------------------------------------------------------------ what's next

// Tiles that would complete this hand right now.
export const winners = (counts, exposures, unseen) => unseen.flatMap((n, t) => {
  if (!n) return [];
  const c = [...counts];
  c[t]++;
  return winning(c, exposures) ? [t] : [];
});

// The plan after a move: { plan, watch: [..], next, tiles }. counts and
// exposures: what the player has after it; lines: that move's best lines.
// passing: the Charleston isn't over, so nothing can be thrown or called yet.
export function whatsNext({ counts, exposures, lines, unseen, passing = false }) {
  const line = lines.find(l => l.p > 0) || lines[0];
  if (!line) return { plan: 'No line on the card can still be finished. Play safe: throw tiles that are already on the table.', watch: [], next: '', tiles: [] };
  const { hand } = line, need = missing(hand, counts, exposures), dist = closestDist(hand, counts, exposures);
  const second = lines.find(l => l.hand.line.id !== hand.line.id && l.p > line.p * 0.35), jokers = counts[JOKER];
  const plan = `Aim for ${hand.line.name}: ${dist === 1 ? 'one more tile' : `${dist} more tiles`}. ${hand.line.note}${second ? ` ${second.hand.line.name} is your backup.` : ''}`;
  const last = winners(counts, exposures, unseen);
  if (last.length) {
    return { plan, tiles: last, watch: [`Any ${join(last.map(tileName)).replace(/ and /, ' or ')} wins, drawn or thrown.`], next: 'You\'re one tile away. Check every discard, and call mahjong when you see it.' };
  }
  const call = hand.line.closed ? [] : need.filter(n => n.big && n.n <= 1 + jokers), draw = need.filter(n => !call.includes(n)), left = n => `${tileName(n.tile)} (${unseen[n.tile]} not seen)`;
  if (passing) {
    return { plan, tiles: need.map(n => n.tile), watch: [`Still needed: ${join(need.map(left))}.`], next: `Keep what ${second ? 'both lines use' : 'this line uses'}. Pass tiles ${second ? 'neither needs' : 'it doesn\'t need'}.` };
  }
  const watch = [
    call.length && `Call these if they're thrown: ${join(call.map(left))}.`,
    draw.length && `${hand.line.closed ? 'Draw these yourself, as this hand stays concealed' : 'You can\'t call these yet'}: ${join(draw.map(left))}.`,
  ].filter(Boolean);
  const pairs = need.filter(n => !n.big);
  const next = hand.line.closed ? 'Don\'t call anything except your last tile. Keep what both lines share, and let the rest go.'
    : pairs.length ? `Finish ${join(pairs.map(n => tileName(n.tile)))} early: jokers can't stand in for pairs or singles, and you can only call them for mahjong.`
    : call.length ? 'Have your answer ready before the next discard, so you know at once whether to call.'
    : 'Build your bigger groups first. Hold on to jokers, and let go of tiles your plan doesn\'t use.';
  return { plan, watch, next, tiles: need.map(n => n.tile) };
}
function closestDist(hand, counts, exposures) {
  let small = 0, big = 0;
  for (const n of missing(hand, counts, exposures)) if (n.big) big += n.n; else small += n.n;
  return small + Math.max(0, big - counts[JOKER]);
}

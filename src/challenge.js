// What the coach says about a serious mistake before it's made: a question
// first, then a pointer. It never names the better move. Pure.
import { JOKER, countsOf, tileName } from './tiles.js';
import { gradeMove, isMistake, nearest, whyBad } from './coach.js';

export const MAX_CHALLENGES = 2;
// check: { key, move, grade } from priceMove.
export const priceMove = (an, move) => { const grade = gradeMove(an, move); return grade && { key: grade.m.key, move, grade }; };
export const shouldChallenge = check => !!check && isMistake(check.grade.key);

function diagnose({ move, grade }, an, view) {
  const best = grade.best, counts = countsOf(view.hand), mine = view.exposures[view.seat];
  if (best.move.type === 'mahjong') {
    return { step: 'distance', ask: 'Look again: how many tiles does your closest line still need?', point: `Check your whole hand, tile by tile, against ${best.lines[0].hand.line.sectionName}.`, tiles: [] };
  }
  if (move.type === 'expose') {
    return { step: 'call', ask: 'If you call, that group is locked and everyone sees it. Which lines could you still play?', point: 'Count again: is your best line really closer with this group on show, or does it need these tiles another way?', tiles: [] };
  }
  if (move.type === 'skip') {
    return { step: 'call', ask: `If you let it go, how will you get another ${tileName(view.last.tile)}?`, point: `Only ${an.unseen[view.last.tile]} more ${an.unseen[view.last.tile] === 1 ? 'is' : 'are'} out there. See which of your lines wants a group of them.`, tiles: [] };
  }
  const gone = move.type === 'discard' ? [move.tile] : move.tiles;
  if (gone.includes(JOKER)) return { step: 'jokers', ask: 'That\'s a joker. What could it stand in for?', point: 'A joker fits any group of three or more in every line you\'re playing for.', tiles: [JOKER] };
  if (grade.m.danger > best.danger + 0.05) {
    return { step: 'watch', ask: `Before you throw ${tileName(move.tile)}: what are the others showing?`, point: 'Someone\'s exposed groups fit a line that uses this tile.', tiles: gone };
  }
  const near = nearest(an, counts, mine, 1), used = gone.filter(t => near.some(({ hand }) => { const i = hand.tiles.indexOf(t); return i >= 0 && grade.m.counts[t] < hand.sizes[i]; }));
  if (used.length) {
    const one = tileName(used[0]);
    return { step: 'spare', ask: move.type === 'give' ? 'Before you pass these: does a line you\'re close to use any of them?' : `Before you throw ${one}: does a line you're close to use it?`,
      point: `Look again at your ${one}. A line you're close to needs it.`, tiles: [used[0]] };
  }
  return { step: 'plan', ask: 'Which line are you playing for, and does this move help it?', point: 'Another choice keeps more lines open. Which tiles belong to none of them?', tiles: [] };
}

export function buildChallenge(check, an, view, attempt) {
  const d = diagnose(check, an, view);
  return { step: d.step, text: attempt === 1 ? d.ask : d.point, tiles: attempt === 1 ? [] : d.tiles };
}

// After a second look that helped.
export function recoveredNote(first, played, an, view) {
  if (!shouldChallenge(first) || !played || shouldChallenge(played) || first.key === played.key) return '';
  const [why] = first.grade.best.move.type === 'mahjong' ? [] : whyBad(an, first.grade.m, view);
  return `Good second look. Your first choice was a mistake${why ? `: ${/^(It|A|The|Calling)\b/.test(why) ? why[0].toLowerCase() + why.slice(1) : why}` : '.'}`;
}

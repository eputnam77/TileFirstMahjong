// What the page keeps between visits, checked as it's read: damaged settings go
// back to their defaults one by one, and a game that can't be played on is
// dropped. The storage is shared with every page on the same site, and an older
// version may have written it, so nothing in it is trusted. Pure.
import { CARD } from './card-data.js';
import { LINES, openTo } from './card.js';
import { JOKER, TYPES, countsOf, fullSet } from './tiles.js';
import { LEVELS } from './ai.js';
import { GRADES } from './coach.js';
import { THEMES } from './theme.js';
import { GUIDES } from './trainer.js';
import { SavedDataError } from './errors.js';

const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isWhole = (v, from, to) => Number.isInteger(v) && v >= from && v <= to;
const isSeat = v => isWhole(v, 0, 3);
const isTile = v => isWhole(v, 0, TYPES - 1);
const listOf = (v, check) => Array.isArray(v) && v.every(check);
const parse = text => { try { return JSON.parse(text); } catch { return null; } };

// ------------------------------------------------------------------ settings

export const DEFAULTS = { level: 1, guide: 'every', speak: false, rate: 1, pace: 700, ladder: true, keys: true, dist: false, score: 0, theme: 'auto', folds: {} };
const VALID = {
  level: v => isWhole(v, 0, LEVELS.length - 1), guide: v => GUIDES.some(g => g.key === v),
  rate: v => Number.isFinite(v) && v >= 0.5 && v <= 2, pace: v => Number.isFinite(v) && v >= 0 && v <= 5000, score: v => Number.isSafeInteger(v),
  theme: v => THEMES.includes(v),
  folds: v => isObject(v) && Object.values(v).every(x => typeof x === 'boolean'),
};
export function readSettings(text) {
  const saved = parse(text), out = { ...DEFAULTS, folds: {} };
  if (!isObject(saved)) return out;
  for (const key of Object.keys(DEFAULTS)) {
    const ok = VALID[key] || (v => typeof v === 'boolean');
    if (Object.hasOwn(saved, key) && ok(saved[key])) out[key] = saved[key];
  }
  return out;
}

// ------------------------------------------------------------------ the game

const need = (ok, what) => { if (!ok) throw new SavedDataError(`Saved game: ${what}.`); };
const PASSING = ['pass', 'vote', 'courtesy'];
const sum = list => list.reduce((n, x) => n + x, 0);

// Every tile in the state, wherever it is.
export const tilesIn = s => [...s.wall, ...s.hands.flat(), ...s.discards.map(d => d.tile), ...(s.phase === 'call' ? [s.last.tile] : []),
  ...s.exposures.flat().flatMap(e => [...Array(e.size - e.jokers).fill(e.tile), ...Array(e.jokers).fill(JOKER)])];

function checkResult(s) {
  const r = s.result;
  need(isObject(r), 'the result is missing');
  if (r.wall === true) return;
  const line = LINES.find(l => l.id === r.line);
  need(isSeat(r.winner) && (r.from === null || isSeat(r.from)) && line && r.name === line.name && r.points === line.points, 'the result doesn\'t make sense');
  need(listOf(r.tiles, isTile) && listOf(r.sizes, v => isWhole(v, 1, 5)) && r.tiles.length === r.sizes.length, 'the winning hand is damaged');
}

function checkGame(s) {
  need(isObject(s) && s.v === 1, 'not a game this version knows');
  need([...PASSING, 'discard', 'call', 'over'].includes(s.phase), 'unknown phase');
  need(isWhole(s.seq, 0, 1e6) && Number.isFinite(s.seed) && isSeat(s.dealer) && isSeat(s.turn), 'a number is out of range');
  need(isWhole(s.passNo, 0, s.phase === 'pass' ? 5 : 6), 'no such pass');
  need(listOf(s.wall, isTile) && listOf(s.received, isTile) && (s.drawn === null || isTile(s.drawn)), 'a tile is damaged');
  need(Array.isArray(s.hands) && s.hands.length === 4 && s.hands.every(h => listOf(h, isTile)), 'a hand is damaged');
  need(listOf(s.discards, d => isObject(d) && isTile(d.tile) && isSeat(d.seat)), 'the discards are damaged');
  need(s.last === null ? s.phase !== 'call' : isObject(s.last) && isTile(s.last.tile) && isSeat(s.last.seat), 'the last discard is damaged');
  need(Array.isArray(s.exposures) && s.exposures.length === 4 && s.exposures.every(l => listOf(l, e => isObject(e) && isTile(e.tile) && e.tile !== JOKER && isWhole(e.size, 3, 5) && isWhole(e.jokers, 0, e.size))), 'a group is damaged');
  need(s.exposures.every(l => openTo(l).length), 'a group isn\'t on this card');
  need(countsOf(tilesIn(s)).join() === countsOf(fullSet()).join(), 'tiles are missing');
  // Thirteen each, and one more for whoever is to throw, or has won.
  const extra = PASSING.includes(s.phase) ? s.dealer : s.phase === 'discard' ? s.turn : s.phase === 'over' && isObject(s.result) && !s.result.wall ? s.result.winner : -1;
  need(s.hands.every((h, i) => h.length + sum(s.exposures[i].map(e => e.size)) === (i === extra ? 14 : 13)), 'a hand has the wrong number of tiles');
  if (s.phase === 'over') checkResult(s);
}

// The coach's comments are drawn as HTML. Ours never hold markup, so any that do
// aren't ours.
const isText = v => typeof v === 'string' && !/[<>&]/.test(v);
const isChance = v => Number.isFinite(v) && v >= 0 && v <= 1;
const gradeOf = key => GRADES.find(g => g.key === key);
const isNext = n => n == null || (isObject(n) && isText(n.plan) && isText(n.next) && listOf(n.watch, isText));
const isFeedback = f => isObject(f) && isObject(f.grade) && gradeOf(f.grade.key) && isChance(f.grade.chance) && Number.isFinite(f.grade.loss) && isText(f.did)
  && listOf(f.text, isText) && listOf(f.notes, isText) && (f.better === null || (isObject(f.better) && isText(f.better.name) && listOf(f.better.why, isText))) && isNext(f.next);
const isPoint = p => isObject(p) && isChance(p.chance) && gradeOf(p.key);
// Labels and colors come from the page, not from what was saved.
const regrade = g => ({ ...g, label: gradeOf(g.key).label, color: gradeOf(g.key).color });

export const writeGame = ({ game, gameId, feedback, points, counted }) => JSON.stringify({ card: CARD.version, game, gameId, feedback: feedback.slice(-80), points, counted });

// { game, gameId, feedback, points, counted }, or null when nothing was saved.
// Throws a SavedDataError when what's there can't be used.
export function readGame(text) {
  if (text === null || text === undefined) return null;
  const saved = parse(text);
  need(isObject(saved), 'it can\'t be read');
  // Games saved before the card's version was kept were on the first card.
  need((saved.card ?? 1) === CARD.version, 'it was on another card');
  checkGame(saved.game);
  need(typeof saved.gameId === 'string' && saved.gameId, 'it has no name');
  // Comments are extra: a game is still worth playing without them.
  const ok = listOf(saved.feedback, isFeedback) && listOf(saved.points, isPoint);
  return { game: saved.game, gameId: saved.gameId, counted: saved.counted === true,
    feedback: ok ? saved.feedback.map(f => ({ ...f, grade: regrade(f.grade) })) : [], points: ok ? saved.points.map(p => ({ ...p, color: gradeOf(p.key).color })) : [] };
}

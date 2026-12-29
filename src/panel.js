// The page's pieces as HTML: tiles, the coach's panel, the card, the review.
// Pure functions: no DOM, testable in node.
import { CARD } from './card-data.js';
import { parseGroups } from './card.js';
import { FLOWER, JOKER, suitOf, rankOf, tileName, plural } from './tiles.js';

// ------------------------------------------------------------------ tiles

const GLYPHS = [
  '<svg viewBox="0 0 24 24"><path d="M5 5h14M12 2v6M7 9h10v6H7zM7 12h10M5 18h14M9 15l-3 7M15 15v5q0 2 4 2" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  '<svg viewBox="0 0 24 24"><g fill="currentColor"><rect x="9" y="1" width="6" height="10" rx="2.5"/><rect x="9" y="13" width="6" height="10" rx="2.5"/><path d="M15 9q6-1 6-6-5 0-6 6zM9 17q-6-1-6-6 5 0 6 6z"/></g></svg>',
  '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="2.5"/><circle cx="12" cy="12" r="4.5" fill="currentColor"/></svg>',
];
const FLOWER_ART = '<svg class="art" viewBox="0 0 24 24"><g fill="#d9628c"><circle cx="12" cy="5.5" r="4.3"/><circle cx="18.2" cy="10" r="4.3"/><circle cx="15.8" cy="17.3" r="4.3"/><circle cx="8.2" cy="17.3" r="4.3"/><circle cx="5.8" cy="10" r="4.3"/></g><circle cx="12" cy="12" r="3.6" fill="#f2c14e"/></svg>';
const JOKER_ART = '<svg class="art" viewBox="0 0 24 24"><path d="M12 2l2.9 6.4 7 .7-5.3 4.6 1.6 6.8L12 16.9 5.8 20.5l1.6-6.8L2.1 9.1l7-.7z" fill="#7a4fc4"/></svg>';
const HONOR = { 27: ['N', 'North'], 28: ['E', 'East'], 29: ['W', 'West'], 30: ['S', 'South'] };
const DRAGON = { 31: 'Red', 32: 'Green', 33: 'White' };
const DRAGON_ART = '<svg class="art" viewBox="0 0 24 24"><path d="M12 1.5L21 12l-9 10.5L3 12z" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="M12 7l4 5-4 5-4-5z" fill="currentColor"/></svg>';
const SOAP_ART = '<svg class="art" viewBox="0 0 24 24"><rect x="4" y="2" width="16" height="20" rx="2" fill="none" stroke="currentColor" stroke-width="2.5"/></svg>';

export function faceHtml(t) {
  if (t === FLOWER) return `${FLOWER_ART}<small>Flower</small>`;
  if (t === JOKER) return `${JOKER_ART}<small>Joker</small>`;
  if (HONOR[t]) return `<b>${HONOR[t][0]}</b><small>${HONOR[t][1]}</small>`;
  if (DRAGON[t]) return `${t === 33 ? SOAP_ART : DRAGON_ART}<small>${DRAGON[t]}</small>`;
  return `<b>${rankOf(t)}</b>${GLYPHS[suitOf(t)]}`;
}
export const tileClass = t => t < 27 ? `s${suitOf(t)}` : t < 31 ? 'wind' : t === 31 ? 's0' : t === 32 ? 's1' : t === 33 ? 's2' : 'plain';
// What a tile is, for someone who hasn't met it: shown when the pointer rests on it.
const KINDS = ['Craks are the red suit, numbered 1 to 9', 'Bams are the green suit, numbered 1 to 9', 'Dots are the blue suit, numbered 1 to 9'];
export const tileAbout = t => `${tileName(t)}. ${t < 27 ? KINDS[suitOf(t)] : t < 31 ? 'One of the four winds' : t === FLOWER ? 'All eight flowers are the same' : t === JOKER ? 'Stands in for any tile in a group of three or more' : `The dragon that goes with ${['Craks', 'Bams', 'Dots'][t - 31]}`}.`;
export const tileHtml = (t, cls = '') => `<span class="tile ${tileClass(t)} ${cls}" role="img" aria-label="${tileName(t)}" title="${tileAbout(t)}">${faceHtml(t)}</span>`;
export const exposureHtml = e => `<span class="group" role="group" aria-label="${e.size} × ${tileName(e.tile)}${e.jokers ? `, ${plural(e.jokers, 'joker')}` : ''}">${Array.from({ length: e.size }, (_, i) => tileHtml(i < e.size - e.jokers ? e.tile : JOKER)).join('')}</span>`;

// ------------------------------------------------------------------ the coach's panel

const button = (act, label, { id = '', primary = false } = {}) => `<button data-act="${act}"${id === '' ? '' : ` data-id="${id}"`} data-k="${act}${id}"${primary ? ' class="primary"' : ''}>${label}</button>`;
const actions = list => { const shown = list.filter(Boolean); return shown.length ? `<div class="tr-actions">${shown.join('')}</div>` : ''; };
const ask = text => `<p class="tr-ask">${text}</p>`;
const help = text => text ? `<p class="muted small">${text}</p>` : '';

const clueHtml = c => c ? `<div class="tr-areas"><p>${c.intro}</p><ul class="explain">${c.areas.map(a => `<li><b>${a.name}</b>: ${a.fact}.</li>`).join('')}</ul></div>` : '';
const hintsHtml = hints => `<div class="tr-hints"><p>Best moves, and why:</p><ol>${hints.map(h => `<li><b>${h.name[0].toUpperCase()}${h.name.slice(1)}</b>${h.best ? ' (best)' : ''}, about ${Math.round(h.chance * 100)}% to win. ${h.why}</li>`).join('')}</ol></div>`;

const HOW = {
  pass: 'Tap three tiles, then press Pass. Jokers can\'t be passed.', courtesy: 'You each trade the smaller of your two offers.',
  discard: 'Tap a tile to throw it.', call: 'Answer with the buttons under your tiles.',
};
// ctx: { phase, waiting: text, hints: list or null, name: of the proposed move, opening }
export function trainerHtml(trainer, ctx) {
  const { turn, question: q } = trainer, response = turn.response ? `<p class="tr-response ${turn.response.result}">${turn.response.text}</p>` : '';
  const helpers = [!turn.clue && button('clue', 'Give me a clue'), button('best', turn.showed ? 'Hide best moves' : 'Show best moves')];
  const shown = clueHtml(turn.clue) + (turn.showed && ctx.hints ? hintsHtml(ctx.hints) : '');
  switch (turn.stage) {
    case 'waiting': return ask(ctx.waiting) + help('Watch what they throw and what they show.');
    case 'reading': return ask('Look over your tiles.') + help('I\'m reading the position. You can also just play.');
    case 'asking': case 'after': return (turn.stage === 'asking' ? response : '') + ask(q.text) + help(q.help) + actions([
      ...(q.choices || []).map((c, i) => button('choose', c.label, { id: i })), button('skip', 'Skip'), turn.stage === 'asking' && button('clue', 'Give me a clue')]);
    case 'choosing': {
      const focus = ctx.opening && trainer.focus;
      return response + ask(trainer.prompt) + help(HOW[ctx.phase]) + (focus ? `<p class="tr-focus"><b>This game, work on: ${focus.name}.</b> ${focus.habit}</p>` : '')
        + shown + actions(helpers) + (turn.clue || turn.showed ? '' : help('A clue shows where to look. Best moves shows the answer.'));
    }
    case 'checking': return ask('Checking your move…') + actions([button('insist', 'Play it now'), button('withdraw', 'Take it back')]);
    case 'challenged': return `<div class="tr-challenge">${ask(turn.challenge.text)}</div>` + help('Choose again, or go ahead anyway.') + shown
      + actions([button('insist', `${ctx.name[0].toUpperCase()}${ctx.name.slice(1)} anyway`), ...helpers]);
    default: return ask('Playing your move.');
  }
}

export const nextHtml = n => `<div class="next"><h3>What's next</h3><p>${n.plan}</p>${n.watch.length ? `<ul class="explain">${n.watch.map(w => `<li>${w}</li>`).join('')}</ul>` : ''}${n.next ? `<p><b>Do this next:</b> ${n.next}</p>` : ''}</div>`;

// f: coach.js feedbackFor with notes and next added by the app.
export function feedbackHtml(f, { showNext = false } = {}) {
  const did = `You ${f.did.replace(/^throw/, 'threw').replace(/^pass/, 'passed').replace(/^call/, 'called').replace(/^declare/, 'declared').replace(/^let/, 'let')}.`;
  return `<div class="fb-head"><span class="pill" style="--pill:${f.grade.color}">${f.grade.label}</span><span>${did}</span></div>`
    + f.notes.map(n => `<p class="tip">${n}</p>`).join('') + `<ul class="explain">${f.text.map(t => `<li>${t}</li>`).join('')}</ul>`
    + (f.better ? `<p><b>Better: ${f.better.name}.</b> ${f.better.why.join(' ')}</p>` : '')
    + (f.next ? `<div class="fb-actions">${button('next', showNext ? 'Hide what\'s next' : 'What\'s next?')}</div>${showNext ? nextHtml(f.next) : ''}` : '');
}

// The coaching summary of a finished game (training.js reviewOf). '' for none.
export function reviewHtml(review, moments) {
  if (!review) return '';
  const { turns, mistakes, caught, rate, before, steps, focus } = review;
  const first = !mistakes ? `None of your first choices in ${plural(turns, 'decision')} was a mistake.`
    : `${plural(mistakes, 'first choice')} of ${turns} ${mistakes === 1 ? 'was a mistake' : 'were mistakes'}.${caught ? ` You fixed ${caught === mistakes ? (caught === 1 ? 'it' : 'all of them') : caught} before playing.` : ''}`;
  const trend = before === null || Math.abs(rate - before) < 0.5 ? '' : `<p>That's ${rate < before ? 'fewer' : 'more'} than in your recent games: ${rate.toFixed(1)} for every 10 decisions, against ${before.toFixed(1)}.</p>`;
  const answered = steps.length ? `<p class="muted">Questions you got right: ${steps.map(s => `${s.name} ${s.right}/${s.answered}`).join(' · ')}</p>` : '';
  const key = moments.length ? `<h3>Moments worth a look</h3><ul class="explain">${moments.map(m => `<li>You ${m.did}. ${m.text[0] || ''}${m.better ? ` Better: ${m.better.name}.` : ''}</li>`).join('')}</ul>` : '';
  return `<div class="tr-review"><h3>Your thinking this game</h3><p>${first}</p>${trend}${answered}${key}${focus ? `<p class="tr-focus"><b>Next game, work on: ${focus.name}.</b> ${focus.habit}</p>` : ''}</div>`;
}

// ------------------------------------------------------------------ the card

const FIXED = { F: ['F', 'plain'], N: ['N', 'wind'], E: ['E', 'wind'], W: ['W', 'wind'], S: ['S', 'wind'], Rd: ['R', 's0'], Gr: ['G', 's1'], Wh: ['W', 's2'] };
// One line drawn with an example: suits in three colors, the lowest number that fits.
export function patternHtml(line) {
  const x = line.x ? line.x[0] : 1;
  return parseGroups(line.groups).map(({ tile, size }) => {
    if (tile in FIXED) return `<span class="${FIXED[tile][1]}">${(tile === 'Wh' ? 'Wh ' : FIXED[tile][0]).repeat(size).trim()}</span>`;
    const suit = 'ABC'.indexOf(tile[0] === 'd' ? tile[1] : tile[0]), rest = tile.slice(1);
    const text = tile[0] === 'd' ? 'D' : String(rest === 'x' ? x : rest === 'm' ? 10 - x : rest[0] === 'x' ? x + +rest.slice(1) : rest);
    return `<span class="s${suit}">${text.repeat(size)}</span>`;
  }).join(' ');
}
const anyNumber = line => !/[ABC](x|m)/.test(line.groups) ? '' : line.x ? ` Number: ${line.x.length > 5 ? 'any but 5' : `${line.x[0]} to ${line.x.at(-1)}`}.` : ' Any numbers in this shape.';
// dist: Map line id -> tiles away, or null to leave it out.
export const cardHtml = dist => CARD.sections.map(s => `<section class="cs"><h3>${s.name}</h3><p class="muted small">${s.about}</p>${s.lines.map(l => {
  const d = dist && dist.get(l.id);
  return `<div class="cl${dist && d === Math.min(...dist.values()) ? ' near' : ''}"><div class="cl-top"><b>${l.name}</b><span class="muted">${dist ? `${d === undefined ? 'out of reach' : `${d} away`} · ` : ''}${l.closed ? 'concealed · ' : ''}${l.points}</span></div><div class="cl-p">${patternHtml(l)}</div><small class="muted">${l.note}${anyNumber(l)}</small></div>`;
}).join('')}</section>`).join('');

// The picture guide in Learn: [name, tiles to show, meaning].
export const TILES = [
  ['Craks', [0, 4, 8], 'A suit: red, 1 to 9. Short for "characters". The red dragon goes with it.'],
  ['Bams', [9, 13, 17], 'A suit: green, 1 to 9. Short for "bamboo". The green dragon goes with it.'],
  ['Dots', [18, 22, 26], 'A suit: blue, 1 to 9. The white dragon goes with it.'],
  ['Winds', [27, 28, 29, 30], 'North, East, West and South. They have no numbers and no suit.'],
  ['Dragons', [31, 32, 33], 'Red, green and white. Each goes with one suit. White is the empty frame, also called Soap.'],
  ['Flowers', [FLOWER], 'All eight count as the same tile.'],
  ['Jokers', [JOKER], 'Stand in for any tile in a group of three or more, never in a pair or a single.'],
];
export const GROUPS = [
  ['Pair', [2, 2], 'Two of the same tile. No jokers.'],
  ['Three (pung)', [2, 2, 2], 'Three of the same tile.'],
  ['Four (kong)', [2, 2, 2, 2], 'Four of the same tile.'],
  ['Five (quint)', [2, 2, 2, 2, JOKER], 'Five of the same tile. There are only four of most tiles, so it usually needs a joker.'],
];
// One idea from each section of the card, by section id. The meanings are the card's own.
export const SECTION_TILES = { mirrors: [1, 7], stairs: [2, 3, 4], echoes: [3, 12, 21], compass: [27, 28, 29, 30], dragons: [31, 32, 33], garden: [FLOWER, FLOWER, FLOWER], quiet: [0, 0, 1, 1] };
const TERMS = [
  ['The card', 'the list of winning hands. Each one is a <b>line</b>, and lines are grouped into <b>sections</b>.'], ['Wall', 'the face-down tiles you draw from.'],
  ['Charleston', 'the passing of tiles before play starts.'], ['Call', 'take the tile someone just threw, to finish a group.'],
  ['Exposed', 'face up on the table, after a call.'], ['Concealed', 'kept in your hand, where nobody sees it.'], ['East', 'the player who starts.'], ['Mahjong', 'a finished hand. You win.'],
];
const gallery = items => `<dl class="gallery">${items.map(([name, tiles, about]) => `<div><span class="gal-tiles">${tiles.map(t => tileHtml(t)).join('')}</span><dt>${name}</dt><dd>${about}</dd></div>`).join('')}</dl>`;
export const galleryHtml = () => `${gallery(TILES)}<h3>Groups</h3>${gallery(GROUPS)}<h3>Sections of the practice card</h3>
  <p>The coach uses these names for kinds of hand. They belong to this app's card, so players elsewhere won't know them.</p>${gallery(CARD.sections.map(s => [s.name, SECTION_TILES[s.id], s.about]))}
  <h3>Other words</h3><ul>${TERMS.map(([name, about]) => `<li><b>${name}:</b> ${about}</li>`).join('')}</ul>`;

// Chance to win after each decision, mistakes marked. points: [{ chance, key, color }]
export function graphHtml(points) {
  if (points.length < 2) return '<p class="muted small">Your chance to win appears here as you play.</p>';
  const X = i => 6 + 388 * i / (points.length - 1), Y = p => 94 - 88 * p.chance;
  return `<svg viewBox="0 0 400 100" class="graph-svg" role="img" aria-label="Your chance to win after each decision. Now ${Math.round(points.at(-1).chance * 100)}%."><line class="g-mid" x1="0" x2="400" y1="50" y2="50"/><polyline class="g-wr" points="${points.map((p, i) => `${X(i).toFixed(1)},${Y(p).toFixed(1)}`).join(' ')}"/>${points.map((p, i) => ['mistake', 'blunder'].includes(p.key) ? `<circle cx="${X(i).toFixed(1)}" cy="${Y(p).toFixed(1)}" r="4.5" fill="${p.color}"/>` : '').join('')}</svg>`;
}

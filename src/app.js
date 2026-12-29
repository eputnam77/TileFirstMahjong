// The page: what the player sees and presses. The game loop is session.js; what
// to think and say lives in the other DOM-free modules.
import { callOptions, passable, unseenBy, PASSES } from './game.js';
import { JOKER, countsOf, tileName, plural, sorted } from './tiles.js';
import { closest } from './card.js';
import { LEVELS } from './ai.js';
import { createEngine } from './engine.js';
import { SEAT_NAMES, hintsFor, moveName, isMistake } from './coach.js';
import { GUIDES } from './trainer.js';
import { trainingStore, reviewOf } from './training.js';
import { safeStorage } from './storage.js';
import { readSettings, readGame, writeGame } from './saved.js';
import { createSession, resultText, pointsFor, ME } from './session.js';
import { createLog } from './log.js';
import { wireTheme } from './theme.js';
import { initAnnouncer, announce, setSpeech, setSpeechRate, hush, repeatLast, speechAvailable } from './announce.js';
import { faceHtml, tileClass, tileHtml, tileAbout, galleryHtml, exposureHtml, trainerHtml, feedbackHtml, reviewHtml, cardHtml, graphHtml } from './panel.js';

/** @type {(id: string) => any} */
const $ = id => document.getElementById(id);
/** @type {(selector: string) => any} */
const find = selector => document.querySelector(selector);
const SAVE = 'tileFirst.game.v1', PREFS = 'tileFirst.settings.v1';
const storage = safeStorage(), store = trainingStore(storage), log = createLog();
const read = key => { try { return storage.getItem(key); } catch { return null; } };

let warned = false;
function write(key, text) {
  try { storage.setItem(key, text); } catch { /* it only forgets */ }
  if (storage.durable || warned) return;
  warned = true;
  log.add('storage', 'not durable');
  // Once the step that's saving is done, so its own message doesn't replace this one.
  setTimeout(() => flash('This browser isn\'t saving your game. If you close or reload the page, it will be gone.', 15000), 50);
}

const settings = readSettings(read(PREFS));
const savePrefs = () => write(PREFS, JSON.stringify(settings));
const engine = createEngine(() => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }), { onGiveUp: why => log.add('worker', why) });

let picked = [], showNext = false, flashText = '';
const session = createSession({
  engine, settings, store, log, savePrefs, announce, hush, flash, render, showTrouble,
  save: what => write(SAVE, writeGame(what)), newTurn() { picked = []; }, newFeedback() { showNext = false; },
});
const { trainer, view } = session;

function flash(text, ms = 5000) { flashText = text; announce(text); render(); setTimeout(() => { if (flashText === text) { flashText = ''; render(); } }, ms); }

// ------------------------------------------------------------------ tapping tiles

function tapTile(t) {
  const { game } = session;
  if (session.busy || !session.mine()) return;
  const q = settings.guide !== 'off' && trainer.question;
  if (q && q.input === 'tile') { trainer.act({ type: 'TILE', tile: t }); return; }
  if (game.phase === 'discard') { session.propose({ type: 'discard', tile: t }); return; }
  if (game.phase === 'call') { flash('Answer with the buttons under your tiles.'); return; }
  if (t === JOKER) flash('Jokers can\'t be passed.');
}
function toggle(index) {
  const t = session.game.hands[ME][index];
  if (picked.includes(index)) picked = picked.filter(i => i !== index);
  else if (picked.length < 3) picked = [...picked, index];
  else { flash('Three tiles at most. Tap one again to put it back.'); return; }
  announce(`${tileName(t)} ${picked.includes(index) ? 'chosen' : 'put back'}. ${picked.length} chosen.`, { cursor: true });
  render();
}

// ------------------------------------------------------------------ when something fails

// Kept apart from render(), which may be what failed.
function showTrouble(error) {
  console.error(error);
  $('trouble').hidden = false;
  $('btnTroubleUndo').hidden = !session.canTakeBack;
  $('report').hidden = true;
  $('btnReport').textContent = 'Copy problem report';
  announce('Something went wrong, and the game has stopped. You can try again, take back your last move, or start a new game.');
}
async function copyReport() {
  const { game, gameId, failure } = session;
  const text = log.report({ error: failure, state: game, about: { Build: import.meta.url.split('/').pop(), Browser: navigator.userAgent, Game: gameId, Level: LEVELS[settings.level].name, 'Coach guidance': settings.guide } });
  try { await navigator.clipboard.writeText(text); announce('Report copied.'); $('btnReport').textContent = 'Copied'; }
  catch { $('report').value = text; $('report').hidden = false; $('report').select(); announce('Copy the report from the box.'); }
}
$('btnRetry').onclick = () => session.retry();
$('btnTroubleUndo').onclick = () => session.takeBack();
$('btnTroubleNew').onclick = () => session.start();
$('btnReport').onclick = copyReport;
// Whatever the session didn't catch itself, such as an error in a button. Errors
// without details come from outside the page's own code.
window.addEventListener('error', e => { if (e.error) session.fail(e.error); });
window.addEventListener('unhandledrejection', e => { e.preventDefault(); session.fail(e.reason); });

// ------------------------------------------------------------------ drawing

// Leaves what hasn't changed alone, and puts focus back where it was.
const drawn = new Map();
function setHTML(el, html) {
  if (drawn.get(el) === html) return;
  const a = /** @type {any} */ (document.activeElement), inside = el.contains(a), key = inside && a.dataset.k;
  drawn.set(el, html);
  el.innerHTML = html;
  if (inside) (key && el.querySelector(`[data-k="${key}"]`) || el.querySelector('button'))?.focus({ preventScroll: true });
}

function rackHtml() {
  const { game } = session;
  const hand = game.hands[ME], fresh = [...game.received], t = trainer.turn, clue = t.clue ? t.clue.areas.map(a => a.tile) : [], look = t.stage === 'challenged' ? t.challenge.tiles : [];
  const giving = game.phase === 'pass' || game.phase === 'courtesy', prop = t.proposal && t.proposal.type === 'discard' ? t.proposal.tile : null;
  let drawnAt = game.turn === ME && game.drawn !== null ? hand.lastIndexOf(game.drawn) : -1;
  return hand.map((x, i) => {
    const at = fresh.indexOf(x), isNew = i === drawnAt || at >= 0;
    if (at >= 0) fresh.splice(at, 1);
    const cls = [picked.includes(i) && 'up', prop === x && hand.indexOf(x) === i && 'up', isNew && 'new', clue.includes(x) && 'clue', look.includes(x) && 'look'].filter(Boolean);
    return `<button class="tile ${tileClass(x)} ${cls.join(' ')}" data-i="${i}" data-k="t${i}" ${giving ? `aria-pressed="${picked.includes(i)}"` : ''} aria-label="${tileName(x)}${isNew ? ', new' : ''}" title="${tileAbout(x)}" tabindex="${i === cursor ? 0 : -1}">${faceHtml(x)}</button>`;
  }).join('');
}
let cursor = 0;

function oppHtml(s) {
  const { game } = session;
  const over = game.phase === 'over', n = game.hands[s].length, turn = !over && game.phase === 'discard' && game.turn === s;
  return `<div class="opp${turn ? ' turn' : ''}"><div class="opp-name"><b>${SEAT_NAMES[s]}</b>${game.dealer === s ? ' <span class="east">East</span>' : ''}<span class="muted">${n} tiles</span></div>
    <div class="shown">${game.exposures[s].map(exposureHtml).join('')}${over ? `<span class="group">${game.hands[s].map(t => tileHtml(t)).join('')}</span>` : ''}</div></div>`;
}
function actionsHtml() {
  const { game, busy } = session;
  const b = (act, label, primary = false, off = false) => `<button data-do="${act}" data-k="${act}"${primary ? ' class="primary"' : ''}${off ? ' disabled' : ''}>${label}</button>`;
  if (busy) return '';
  if (game.phase === 'pass') return b('give', `Pass ${picked.length} of 3 ${PASSES[game.passNo].dir}`, true, picked.length !== 3);
  if (game.phase === 'courtesy') return b('give', picked.length ? `Offer ${plural(picked.length, 'tile')} across` : 'Trade nothing', true);
  if (game.phase === 'vote') return b('yes', 'Second Charleston', true) + b('no', 'Stop passing');
  if (session.canCall()) {
    const { mahjong, sizes } = callOptions(view());
    return b('skip', 'Let it go') + sizes.map(n => b(`e${n}`, `Call for ${n}`)).join('') + (mahjong ? b('mahjong', 'Mahjong!') : '');
  }
  return '';
}
function waitingText() {
  const { game, busy } = session;
  if (session.failure) return 'The game has stopped.';
  if (game.phase === 'over') return resultText(game.result);
  if (game.phase === 'vote') return 'Do you want a second Charleston?';
  if (busy) return 'Playing your move.';
  return game.phase === 'discard' && game.turn !== ME ? `${SEAT_NAMES[game.turn]} is thinking.` : 'Everyone is looking at the discard.';
}
function messageText() {
  const { game } = session;
  if (session.failure) return '';
  if (flashText) return flashText;
  const got = game.received.length ? ` You got ${game.received.map(tileName).join(', ')}.` : '';
  if (game.phase === 'pass') return `${game.passNo < 3 ? 'First' : 'Second'} Charleston: pass three tiles ${PASSES[game.passNo].dir}.${got}`;
  if (game.phase === 'vote') return `First Charleston done.${got} A second one needs everyone to agree. The AIs do.`;
  if (game.phase === 'courtesy') return `Courtesy: trade up to three tiles with Across.${got}`;
  if (game.phase === 'over') return resultText(game.result);
  if (session.canCall()) return `${SEAT_NAMES[game.last.seat]} threw ${tileName(game.last.tile)}. You can call it.`;
  if (game.phase === 'discard' && game.turn === ME) return game.drawn === null ? `Throw a tile.${got}` : `You drew ${tileName(game.drawn)}. Throw a tile.`;
  return game.last ? `${SEAT_NAMES[game.last.seat]} threw ${tileName(game.last.tile)}.` : '';
}

function render() {
  const { game, analysis, feedback, points } = session;
  if (!game) return;
  $('trouble').hidden = !session.failure;
  trainer.sync();
  cursor = Math.min(cursor, game.hands[ME].length - 1);
  setHTML($('opps'), [3, 2, 1].map(oppHtml).join(''));
  const pile = game.discards.map(d => d.tile), live = game.phase === 'call' ? game.last.tile : null;
  setHTML($('pile'), `${pile.map((t, i) => tileHtml(t, live === null && i === pile.length - 1 ? 'last' : '')).join('')}${live === null ? '' : tileHtml(live, 'live')}` || '<span class="pile-empty">Discards go here</span>');
  $('wall').textContent = `${game.wall.length} tiles left in the wall`;
  setHTML($('mineShown'), game.exposures[ME].map(exposureHtml).join(''));
  setHTML($('rack'), rackHtml());
  setHTML($('actions'), actionsHtml());
  $('actions').hidden = !$('actions').innerHTML;
  $('message').textContent = messageText();
  $('optLevel').value = String(settings.level);
  $('youEast').hidden = game.dealer !== ME;
  $('score').textContent = `${settings.score > 0 ? '+' : ''}${settings.score} points`;

  const t = trainer.turn, off = settings.guide === 'off';
  $('trainer').hidden = off;
  if (!off) {
    setHTML($('trainerBody'), trainerHtml(trainer, { phase: game.phase, waiting: waitingText(), hints: t.showed && analysis ? hintsFor(analysis, view()) : null,
      name: t.proposal ? moveName(t.proposal, game.phase === 'call' ? game.last.tile : null) : '', opening: game.phase === 'pass' && game.passNo === 0 }));
  }
  const f = feedback.at(-1);
  setHTML($('feedback'), f ? feedbackHtml(f, { showNext }) : '<p class="muted">After each decision I\'ll say how good it was, and why.</p>');
  // The estimate after the last move: never one for the move being chosen.
  $('chance').style.width = f ? `${Math.round(100 * f.grade.chance)}%` : '0';
  $('chanceText').textContent = f ? `About ${Math.round(100 * f.grade.chance)}% to win after your last move` : 'Chance to win';
  setHTML($('graph'), graphHtml(points));

  const over = game.phase === 'over';
  $('result').hidden = !over;
  if (over) {
    const r = game.result, pts = pointsFor(r), moments = feedback.filter(x => isMistake(x.grade.key)).sort((a, b) => b.grade.loss - a.grade.loss).slice(0, 3);
    setHTML($('result'), `<h2>Game over</h2><p class="big">${resultText(r)}</p>${r.wall ? '' : `<div class="shown">${r.tiles.map((x, i) => `<span class="group">${Array(r.sizes[i]).fill(tileHtml(x)).join('')}</span>`).join('')}</div>`}
      <p>${pts ? `${pts > 0 ? '+' : ''}${pts} points for you.` : 'No points change hands.'}${settings.ladder && !r.wall ? ` Next opponent: ${LEVELS[settings.level].name}.` : ''}</p>
      ${reviewHtml(reviewOf(store.rows, session.gameId), moments)}<div class="tr-actions"><button class="primary" data-do="again" data-k="again">Play again</button></div>`);
  }
  let dist = null;
  if (settings.dist && !over) {
    const v = view();
    dist = new Map();
    for (const { hand, dist: d } of closest(countsOf(v.hand), v.exposures[ME], unseenBy(v), 14)) if (!dist.has(hand.line.id)) dist.set(hand.line.id, d);
  }
  setHTML($('card'), cardHtml(dist));
  $('btnMute').textContent = settings.speak ? '🔊' : '🔇';
  $('btnMute').setAttribute('aria-pressed', settings.speak);
}

// ------------------------------------------------------------------ controls

const does = {
  give: () => { const { game } = session, tiles = sorted(picked.map(i => game.hands[ME][i])); if (game.phase === 'courtesy' || passable(tiles, 3)) session.propose({ type: 'give', tiles }); },
  yes: () => session.vote(true), no: () => session.vote(false), skip: () => session.propose({ type: 'skip' }), mahjong: () => session.declare(), again: () => session.start(),
  e3: () => session.propose({ type: 'expose', size: 3 }), e4: () => session.propose({ type: 'expose', size: 4 }), e5: () => session.propose({ type: 'expose', size: 5 }),
};
const acts = {
  clue: () => trainer.clue(), best: () => trainer.showBest(), skip: () => trainer.act({ type: 'SKIPPED' }), insist: () => trainer.act({ type: 'INSISTED' }), withdraw: () => trainer.withdraw(),
  choose: id => trainer.act({ type: 'CHOSE', value: trainer.question.choices[id].value }),
  next: () => { showNext = !showNext; const n = session.feedback.at(-1)?.next; if (showNext && n) announce([n.plan, ...n.watch, n.next].join(' ')); render(); },
};
function setVoice(on) {
  if (on && !speechAvailable()) { flash('Speech isn\'t available in this browser.'); return; }
  settings.speak = on; $('optSpeak').checked = on; setSpeech(on); savePrefs(); render();
  if (on) announce('Voice on.');
}

document.addEventListener('click', e => {
  const b = /** @type {any} */ (e.target).closest('button');
  if (!b) return;
  if (b.dataset.act) acts[b.dataset.act](b.dataset.id);
  else if (b.dataset.do) does[b.dataset.do]();
  else if (b.dataset.i !== undefined) {
    const { game, busy } = session, i = +b.dataset.i, q = trainer.question;
    cursor = i;
    const t = game.hands[ME][i], giving = (game.phase === 'pass' || game.phase === 'courtesy') && !busy;
    if (giving && t !== JOKER && !(q && q.input === 'tile' && settings.guide !== 'off')) toggle(i); else tapTile(t);
  }
});
$('rack').addEventListener('keydown', e => {
  const n = session.game.hands[ME].length, to = { ArrowRight: cursor + 1, ArrowLeft: cursor - 1, Home: 0, End: n - 1 }[e.key];
  if (to === undefined) return;
  e.preventDefault();
  cursor = (to + n) % n;
  render();
  $('rack').querySelector(`[data-i="${cursor}"]`).focus();
});
$('btnMahjong').onclick = () => session.declare();
$('btnTrade').onclick = () => session.trade();
$('btnUndo').onclick = () => session.takeBack();
$('btnMute').onclick = () => setVoice(!settings.speak);
$('btnRepeat').onclick = repeatLast;
$('btnNew').onclick = () => { find(`#levelList input[value="${settings.level}"]`).checked = true; $('newGame').showModal(); };
$('dlgCancel').onclick = () => $('newGame').close();
$('newGame').addEventListener('close', () => { if ($('newGame').returnValue === 'ok') session.start(+new FormData($('newGame').querySelector('form')).get('level')); $('newGame').returnValue = ''; });
$('gallery').innerHTML = galleryHtml();
$('levelList').innerHTML = LEVELS.map((l, i) => `<label class="level"><input type="radio" name="level" value="${i}"><span><b>${i + 1}. ${l.name}</b><small>${l.blurb}</small></span></label>`).join('');

const KEYS = { c: () => trainer.canHelp() && trainer.clue(), h: () => trainer.canHelp() && trainer.showBest(), n: () => session.feedback.length && acts.next(), m: () => session.declare(), j: () => session.trade(), u: () => session.takeBack(), s: () => setVoice(!settings.speak), r: repeatLast,
  p: () => { const first = $('actions').querySelector('button:not(:disabled)'); if (first) first.click(); } };
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('newGame').open) { trainer.withdraw(); picked = []; render(); return; }
  if (!settings.keys || e.ctrlKey || e.metaKey || e.altKey || $('newGame').open || /^(INPUT|SELECT|TEXTAREA)$/.test(/** @type {any} */ (e.target).tagName)) return;
  const f = KEYS[e.key.toLowerCase()];
  if (f) { e.preventDefault(); f(); }
});

const bind = (id, key, get) => { const el = $(id); if (el.type === 'checkbox') el.checked = settings[key]; else el.value = settings[key]; el.onchange = () => { settings[key] = get(el); savePrefs(); applyPrefs(); render(); }; };
function applyPrefs() { setSpeech(settings.speak); setSpeechRate(settings.rate); }
$('optLevel').innerHTML = LEVELS.map((l, i) => `<option value="${i}">${i + 1}. ${l.name}</option>`).join('');
// Picked with a pointer, it gives the letter keys back to the game.
let pointed = false;
$('optLevel').addEventListener('pointerdown', () => { pointed = true; });
$('optLevel').addEventListener('keydown', () => { pointed = false; });
$('optLevel').onchange = e => { settings.level = +e.target.value; savePrefs(); if (pointed) e.target.blur(); };
wireTheme($('btnTheme'), () => settings.theme, theme => { settings.theme = theme; savePrefs(); });
$('optGuide').innerHTML = GUIDES.map(g => `<option value="${g.key}">${g.label}</option>`).join('');
bind('optGuide', 'guide', el => el.value);
bind('optPace', 'pace', el => +el.value);
bind('optRate', 'rate', el => +el.value);
bind('optLadder', 'ladder', el => el.checked);
bind('optKeys', 'keys', el => el.checked);
bind('optDist', 'dist', el => el.checked);
$('optSpeak').checked = settings.speak;
$('optSpeak').onchange = e => setVoice(e.target.checked);
$('btnForget').onclick = () => { store.clear(); flash('The coach has forgotten your earlier games.'); };
for (const d of /** @type {NodeListOf<HTMLDetailsElement>} */ (document.querySelectorAll('details[data-fold]'))) {
  if (d.dataset.fold in settings.folds) d.open = settings.folds[d.dataset.fold];
  d.addEventListener('toggle', () => { settings.folds[d.dataset.fold] = d.open; savePrefs(); });
}

initAnnouncer($('announcer'));
applyPrefs();
// A saved game that can't be played on is dropped, and the player is told.
let saved = null, dropped = false;
try { saved = readGame(read(SAVE)); } catch (error) { dropped = true; log.add('dropped', error.message); }
if (saved) session.restore(saved); else session.start();
if (dropped) flash('Your saved game couldn\'t be opened, so this is a new one.', 15000);

// For the console and the browser check.
/** @type {any} */ (window).tileFirst = { get game() { return session.game; }, get analysis() { return session.analysis; }, get turn() { return trainer.turn; }, get busy() { return session.busy; }, get failure() { return session.failure; }, settings, session };

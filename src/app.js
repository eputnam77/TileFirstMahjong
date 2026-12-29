// The page: holds the state, runs the game loop, and draws. What to think and
// say lives in the DOM-free modules.
import { newGame, apply, viewOf, callOptions, swapsFor, canWin, passable, unseenBy, PASSES } from './game.js';
import { JOKER, countsOf, tileName, plural, sorted } from './tiles.js';
import { closest } from './card.js';
import { LEVELS, asClaim } from './ai.js';
import { createEngine } from './engine.js';
import { SEAT_NAMES, feedbackFor, findMove, hintsFor, moveName, whatsNext, isMistake } from './coach.js';
import { createTrainer, GUIDES } from './trainer.js';
import { trainingStore, reviewOf } from './training.js';
import { safeStorage } from './storage.js';
import { initAnnouncer, announce, setSpeech, setSpeechRate, hush, repeatLast, speechAvailable } from './announce.js';
import { faceHtml, tileClass, tileHtml, exposureHtml, trainerHtml, feedbackHtml, reviewHtml, cardHtml, graphHtml } from './panel.js';

const $ = id => document.getElementById(id);
const ME = 0, SAVE = 'tileFirst.game.v1', PREFS = 'tileFirst.settings.v1';
const storage = safeStorage(), store = trainingStore(storage);
const read = key => { try { return JSON.parse(storage.getItem(key)); } catch { return null; } };
const write = (key, value) => { try { storage.setItem(key, JSON.stringify(value)); } catch { /* it only forgets */ } };

const settings = { level: 1, guide: 'every', speak: false, rate: 1, pace: 700, ladder: true, keys: true, dist: false, score: 0, folds: {}, ...read(PREFS) };
settings.level = Math.min(LEVELS.length - 1, Math.max(0, settings.level | 0));
const engine = createEngine(() => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }));

let game = null, gameId = '', past = [], feedback = [], points = [], seen = new Set();
let analysis = null, epoch = 0, picked = [], showNext = false, flashText = '', pending = null, counted = false;

const savePrefs = () => write(PREFS, settings);
const saveGame = () => write(SAVE, { game, gameId, feedback: feedback.slice(-80), points, counted });
const view = () => viewOf(game, ME);
const wait = ms => new Promise(r => setTimeout(r, ms));

// ------------------------------------------------------------------ whose decision

const canCall = () => { if (game.phase !== 'call' || game.last.seat === ME) return false; const o = callOptions(view()); return o.mahjong || o.sizes.length > 0; };
const mine = () => game.phase === 'pass' || game.phase === 'courtesy' || (game.phase === 'discard' && game.turn === ME) || canCall();

const trainer = createTrainer({
  active: () => !!game && settings.guide !== 'off' && !busy && mine(), view, analysis: () => analysis, price, quiet: () => seen.has(game.seq),
  guide: () => settings.guide, gameId: () => gameId, store, play, announce, hush, render: () => render(),
});

let busy = false; // the player's move is being carried out
async function price(move) {
  const my = epoch, an = await engine.analyze(view(), { also: [move] });
  if (my !== epoch) return;
  analysis = an;
  trainer.onRead();
  if (pending) propose(pending);
  render();
}

// Moves the game along until the player has something to decide.
async function drive() {
  const my = ++epoch;
  busy = false; analysis = null; picked = []; pending = null;
  saveGame();
  render();
  if (game.phase === 'over') { finishGame(); return; }
  if (game.phase === 'vote') { announce('The first Charleston is done. Do you want a second one?'); return; }
  if (mine()) {
    const an = await engine.analyze(view(), {});
    if (my !== epoch) return;
    analysis = an;
    trainer.onRead();
    if (pending) propose(pending);
    render();
    return;
  }
  const next = await theirMove(my, null);
  if (my !== epoch || !next) return;
  game = next;
  drive();
}

// What the AIs do now, given the player's claim on a discard.
async function theirMove(my, claim) {
  if (game.phase === 'call') {
    const claims = await Promise.all([0, 1, 2, 3].map(s => s === ME ? claim : s === game.last.seat || !anyCall(s) ? null : engine.choose(viewOf(game, s), settings.level).then(asClaim)));
    if (my !== epoch) return null;
    if (game.last.seat !== ME && !claim) await wait(settings.pace / 2);
    const next = apply(game, { type: 'resolve', claims });
    if (next.phase === 'over' && next.result.winner !== ME && next.result.winner !== undefined) return next;
    if (next.exposures !== game.exposures) for (const s of [1, 2, 3]) if (next.exposures[s].length > game.exposures[s].length) announce(`${SEAT_NAMES[s]} called ${tileName(game.last.tile)} for a group of ${next.exposures[s].at(-1).size}.`);
    return next;
  }
  const seat = game.turn;
  const [move] = await Promise.all([engine.choose(viewOf(game, seat), settings.level), wait(settings.pace)]);
  if (my !== epoch) return null;
  const next = apply(game, move);
  if (move.type === 'discard') announce(`${SEAT_NAMES[seat]} threw ${tileName(move.tile)}.`);
  if (move.type === 'swap') announce(`${SEAT_NAMES[seat]} traded a ${tileName(move.tile)} for a joker.`);
  return next;
}
const anyCall = s => { const o = callOptions(viewOf(game, s)); return o.mahjong || o.sizes.length > 0; };

// ------------------------------------------------------------------ the player's moves

// A move the player wants: through the coach, or straight on when it's off.
function propose(move) {
  if (settings.guide !== 'off' && trainer.turn.stage !== 'waiting') {
    if (!trainer.canPropose()) { flash('Answer the question first, or press Skip.'); return; }
    trainer.act({ type: 'PROPOSED', move });
    return;
  }
  pending = move;
  if (!analysis) return;
  if (!findMove(analysis, move)) { price(move); return; }
  pending = null;
  play(move, []);
}

// Carries out a move that has been settled.
async function play(move, notes) {
  if (busy) return;
  const my = ++epoch, v = view(), an = analysis, f = an && feedbackFor(an, move, v), m = an && findMove(an, move);
  busy = true;
  past.push({ game, feedback: feedback.length, points: points.length });
  seen.add(game.seq);
  if (f) {
    f.notes = notes;
    if (v.phase === 'discard' && move.type === 'discard' && swapsFor(v.hand, v.exposures).length) f.notes = [...notes, `You could have traded ${tileName(swapsFor(v.hand, v.exposures)[0].tile)} for a joker first.`];
    f.next = move.type === 'mahjong' || move.type === 'give' ? null : whatsNext({ counts: m.counts, exposures: m.exposures, lines: m.lines, unseen: an.unseen });
    feedback.push(f);
    points.push({ chance: f.grade.chance, key: f.grade.key, color: f.grade.color });
    showNext = false;
    announce([`${f.grade.label}.`, ...notes, f.text[0] || '', f.better ? `Better: ${f.better.name}.` : ''].join(' '));
  }
  render();
  let next;
  if (move.type === 'give') {
    const picks = await Promise.all([1, 2, 3].map(s => engine.choose(viewOf(game, s), settings.level)));
    if (my !== epoch) return;
    next = apply(game, { type: game.phase, picks: [move.tiles, ...picks.map(p => p.tiles)] });
    if (next.received.length) announce(`You got ${next.received.map(tileName).join(', ')}.`);
    if (f) {
      const nv = viewOf(next, ME), unseen = unseenBy(nv);
      f.next = whatsNext({ counts: countsOf(nv.hand), exposures: [], unseen, passing: next.phase !== 'discard' && next.phase !== 'call', lines: closest(countsOf(nv.hand), [], unseen, 1).map(c => ({ hand: c.hand, p: c.dist ? 1 / c.dist : 1 })) });
    }
  } else if (game.phase === 'call') next = await theirMove(my, asClaim(move));
  else next = apply(game, move);
  if (my !== epoch || !next) return;
  game = next;
  drive();
}

function declare() {
  const v = view();
  if (game.phase === 'discard' && game.turn === ME ? canWin(v.hand, v.exposures[ME]) : game.phase === 'call' && callOptions(v).mahjong) { hush(); play({ type: 'mahjong' }, []); return; }
  flash('Not yet: your tiles don\'t match a line on the card.');
}
function trade() {
  if (game.phase !== 'discard' || game.turn !== ME || busy) { flash('You can trade for a joker on your own turn.'); return; }
  const [s] = swapsFor(game.hands[ME], game.exposures);
  if (!s) { flash(game.exposures.some(l => l.some(e => e.jokers)) ? 'You don\'t hold the tile that joker stands in for.' : 'There\'s no joker in an exposed group yet.'); return; }
  past.push({ game, feedback: feedback.length, points: points.length });
  game = apply(game, { type: 'swap', ...s });
  announce(`You traded ${tileName(s.tile)} for a joker.`);
  drive();
}
function tapTile(t) {
  if (busy || !mine()) return;
  const q = settings.guide !== 'off' && trainer.question;
  if (q && q.input === 'tile') { trainer.act({ type: 'TILE', tile: t }); return; }
  if (game.phase === 'discard') { propose({ type: 'discard', tile: t }); return; }
  if (game.phase === 'call') { flash('Answer with the buttons under your tiles.'); return; }
  if (t === JOKER) { flash('Jokers can\'t be passed.'); return; }
}
function toggle(index) {
  const t = game.hands[ME][index];
  if (picked.includes(index)) picked = picked.filter(i => i !== index);
  else if (picked.length < 3) picked = [...picked, index];
  else { flash('Three tiles at most. Tap one again to put it back.'); return; }
  announce(`${tileName(t)} ${picked.includes(index) ? 'chosen' : 'put back'}. ${picked.length} chosen.`, { cursor: true });
  render();
}
function takeBack() {
  if (trainer.withdraw()) return;
  const p = past.pop();
  if (!p) { flash('Nothing to take back.'); return; }
  hush();
  game = p.game; feedback.length = p.feedback; points.length = p.points;
  announce('Taken back.');
  drive();
}
function flash(text) { flashText = text; announce(text); render(); const at = text; setTimeout(() => { if (flashText === at) { flashText = ''; render(); } }, 5000); }

// ------------------------------------------------------------------ start and end

function start(level = settings.level) {
  settings.level = level;
  savePrefs();
  hush();
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  game = newGame({ seed, dealer: seed % 4 });
  gameId = `${Date.now()}-${seed}`;
  past = []; feedback = []; points = []; seen = new Set(); counted = false;
  announce(`New game against ${LEVELS[level].name}. ${game.dealer === ME ? 'You are East.' : `${SEAT_NAMES[game.dealer]} is East.`}`);
  drive();
}
function resultText() {
  const r = game.result;
  if (r.wall) return 'Wall game: the tiles ran out, and nobody won.';
  const who = r.winner === ME ? 'You win' : `${SEAT_NAMES[r.winner]} wins`;
  return `${who} with ${r.name}${r.from === null ? ', drawing the last tile' : r.from === ME ? ', on your discard' : `, on ${SEAT_NAMES[r.from]}'s discard`}.`;
}
// The winner is paid double by everyone after drawing the last tile, or double by whoever threw it.
function pointsFor(r) {
  if (r.wall) return 0;
  if (r.winner === ME) return r.points * (r.from === null ? 6 : 4);
  return -r.points * (r.from === null || r.from === ME ? 2 : 1);
}
function finishGame() {
  if (!counted) {
    counted = true;
    settings.score += pointsFor(game.result);
    if (settings.ladder && !game.result.wall) settings.level = Math.min(LEVELS.length - 1, Math.max(0, settings.level + (game.result.winner === ME ? 1 : -1)));
    savePrefs();
    saveGame();
    announce(resultText());
  }
  render();
}

// ------------------------------------------------------------------ drawing

// Leaves what hasn't changed alone, and puts focus back where it was.
const drawn = new Map();
function setHTML(el, html) {
  if (drawn.get(el) === html) return;
  const a = document.activeElement, inside = el.contains(a), key = inside && a.dataset.k;
  drawn.set(el, html);
  el.innerHTML = html;
  if (inside) (key && el.querySelector(`[data-k="${key}"]`) || el.querySelector('button'))?.focus({ preventScroll: true });
}

function rackHtml() {
  const hand = game.hands[ME], fresh = [...game.received], t = trainer.turn, clue = t.clue ? t.clue.areas.map(a => a.tile) : [], look = t.stage === 'challenged' ? t.challenge.tiles : [];
  const giving = game.phase === 'pass' || game.phase === 'courtesy', prop = t.proposal && t.proposal.type === 'discard' ? t.proposal.tile : null;
  let drawnAt = game.turn === ME && game.drawn !== null ? hand.lastIndexOf(game.drawn) : -1;
  return hand.map((x, i) => {
    const at = fresh.indexOf(x), isNew = i === drawnAt || at >= 0;
    if (at >= 0) fresh.splice(at, 1);
    const cls = [picked.includes(i) && 'up', prop === x && hand.indexOf(x) === i && 'up', isNew && 'new', clue.includes(x) && 'clue', look.includes(x) && 'look'].filter(Boolean);
    return `<button class="tile ${tileClass(x)} ${cls.join(' ')}" data-i="${i}" data-k="t${i}" ${giving ? `aria-pressed="${picked.includes(i)}"` : ''} aria-label="${tileName(x)}${isNew ? ', new' : ''}" title="${tileName(x)}" tabindex="${i === cursor ? 0 : -1}">${faceHtml(x)}</button>`;
  }).join('');
}
let cursor = 0;

function oppHtml(s) {
  const over = game.phase === 'over', n = game.hands[s].length, turn = !over && game.phase === 'discard' && game.turn === s;
  return `<div class="opp${turn ? ' turn' : ''}"><div class="opp-name"><b>${SEAT_NAMES[s]}</b>${game.dealer === s ? ' <span class="east">East</span>' : ''}<span class="muted">${n} tiles</span></div>
    <div class="shown">${game.exposures[s].map(exposureHtml).join('')}${over ? `<span class="group">${game.hands[s].map(t => tileHtml(t)).join('')}</span>` : ''}</div></div>`;
}
function actionsHtml() {
  const b = (act, label, primary = false, off = false) => `<button data-do="${act}" data-k="${act}"${primary ? ' class="primary"' : ''}${off ? ' disabled' : ''}>${label}</button>`;
  if (busy) return '';
  if (game.phase === 'pass') return b('give', `Pass ${picked.length} of 3 ${PASSES[game.passNo].dir}`, true, picked.length !== 3);
  if (game.phase === 'courtesy') return b('give', picked.length ? `Offer ${plural(picked.length, 'tile')} across` : 'Trade nothing', true);
  if (game.phase === 'vote') return b('yes', 'Second Charleston', true) + b('no', 'Stop passing');
  if (canCall()) {
    const { mahjong, sizes } = callOptions(view());
    return b('skip', 'Let it go') + sizes.map(n => b(`e${n}`, `Call for ${n}`)).join('') + (mahjong ? b('mahjong', 'Mahjong!') : '');
  }
  return '';
}
function waitingText() {
  if (game.phase === 'over') return resultText();
  if (game.phase === 'vote') return 'Do you want a second Charleston?';
  if (busy) return 'Playing your move.';
  return game.phase === 'discard' && game.turn !== ME ? `${SEAT_NAMES[game.turn]} is thinking.` : 'Everyone is looking at the discard.';
}
function messageText() {
  if (flashText) return flashText;
  const got = game.received.length ? ` You got ${game.received.map(tileName).join(', ')}.` : '';
  if (game.phase === 'pass') return `${game.passNo < 3 ? 'First' : 'Second'} Charleston: pass three tiles ${PASSES[game.passNo].dir}.${got}`;
  if (game.phase === 'vote') return `First Charleston done.${got} A second one needs everyone to agree. The AIs do.`;
  if (game.phase === 'courtesy') return `Courtesy: trade up to three tiles with Across.${got}`;
  if (game.phase === 'over') return resultText();
  if (canCall()) return `${SEAT_NAMES[game.last.seat]} threw ${tileName(game.last.tile)}. You can call it.`;
  if (game.phase === 'discard' && game.turn === ME) return game.drawn === null ? `Throw a tile.${got}` : `You drew ${tileName(game.drawn)}. Throw a tile.`;
  return game.last ? `${SEAT_NAMES[game.last.seat]} threw ${tileName(game.last.tile)}.` : '';
}

function render() {
  if (!game) return;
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
  $('levelName').textContent = `${LEVELS[settings.level].name}${game.dealer === ME ? ' · you are East' : ''}`;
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
    setHTML($('result'), `<h2>Game over</h2><p class="big">${resultText()}</p>${r.wall ? '' : `<div class="shown">${r.tiles.map((x, i) => `<span class="group">${Array(r.sizes[i]).fill(tileHtml(x)).join('')}</span>`).join('')}</div>`}
      <p>${pts ? `${pts > 0 ? '+' : ''}${pts} points for you.` : 'No points change hands.'}${settings.ladder && !r.wall ? ` Next opponent: ${LEVELS[settings.level].name}.` : ''}</p>
      ${reviewHtml(reviewOf(store.rows, gameId), moments)}<div class="tr-actions"><button class="primary" data-do="again" data-k="again">Play again</button></div>`);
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
  give: () => { const tiles = sorted(picked.map(i => game.hands[ME][i])); if (game.phase === 'courtesy' || passable(tiles, 3)) propose({ type: 'give', tiles }); },
  yes: () => vote(true), no: () => vote(false), skip: () => propose({ type: 'skip' }), mahjong: declare, again: () => start(),
  e3: () => propose({ type: 'expose', size: 3 }), e4: () => propose({ type: 'expose', size: 4 }), e5: () => propose({ type: 'expose', size: 5 }),
};
function vote(yes) { past.push({ game, feedback: feedback.length, points: points.length }); game = apply(game, { type: 'vote', yes }); drive(); }
const acts = {
  clue: () => trainer.clue(), best: () => trainer.showBest(), skip: () => trainer.act({ type: 'SKIPPED' }), insist: () => trainer.act({ type: 'INSISTED' }), withdraw: () => trainer.withdraw(),
  choose: id => trainer.act({ type: 'CHOSE', value: trainer.question.choices[id].value }),
  next: () => { showNext = !showNext; const n = feedback.at(-1)?.next; if (showNext && n) announce([n.plan, ...n.watch, n.next].join(' ')); render(); },
};
function setVoice(on) {
  if (on && !speechAvailable()) { flash('Speech isn\'t available in this browser.'); return; }
  settings.speak = on; $('optSpeak').checked = on; setSpeech(on); savePrefs(); render();
  if (on) announce('Voice on.');
}

document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.act) acts[b.dataset.act](b.dataset.id);
  else if (b.dataset.do) does[b.dataset.do]();
  else if (b.dataset.i !== undefined) {
    const i = +b.dataset.i, q = trainer.question;
    cursor = i;
    const t = game.hands[ME][i], giving = (game.phase === 'pass' || game.phase === 'courtesy') && !busy;
    if (giving && t !== JOKER && !(q && q.input === 'tile' && settings.guide !== 'off')) toggle(i); else tapTile(t);
  }
});
$('rack').addEventListener('keydown', e => {
  const n = game.hands[ME].length, to = { ArrowRight: cursor + 1, ArrowLeft: cursor - 1, Home: 0, End: n - 1 }[e.key];
  if (to === undefined) return;
  e.preventDefault();
  cursor = (to + n) % n;
  render();
  $('rack').querySelector(`[data-i="${cursor}"]`).focus();
});
$('btnMahjong').onclick = declare;
$('btnTrade').onclick = trade;
$('btnUndo').onclick = takeBack;
$('btnMute').onclick = () => setVoice(!settings.speak);
$('btnRepeat').onclick = repeatLast;
$('btnNew').onclick = () => { document.querySelector(`#levelList input[value="${settings.level}"]`).checked = true; $('newGame').showModal(); };
$('dlgCancel').onclick = () => $('newGame').close();
$('newGame').addEventListener('close', () => { if ($('newGame').returnValue === 'ok') start(+new FormData($('newGame').querySelector('form')).get('level')); $('newGame').returnValue = ''; });
$('levelList').innerHTML = LEVELS.map((l, i) => `<label class="level"><input type="radio" name="level" value="${i}"><span><b>${i + 1}. ${l.name}</b><small>${l.blurb}</small></span></label>`).join('');

const KEYS = { c: () => trainer.canHelp() && trainer.clue(), h: () => trainer.canHelp() && trainer.showBest(), n: () => feedback.length && acts.next(), m: declare, j: trade, u: takeBack, s: () => setVoice(!settings.speak), r: repeatLast,
  p: () => { const first = $('actions').querySelector('button:not(:disabled)'); if (first) first.click(); } };
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('newGame').open) { trainer.withdraw(); picked = []; render(); return; }
  if (!settings.keys || e.ctrlKey || e.metaKey || e.altKey || $('newGame').open || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  const f = KEYS[e.key.toLowerCase()];
  if (f) { e.preventDefault(); f(); }
});

const bind = (id, key, get) => { const el = $(id); if (el.type === 'checkbox') el.checked = settings[key]; else el.value = settings[key]; el.onchange = () => { settings[key] = get(el); savePrefs(); applyPrefs(); render(); }; };
function applyPrefs() { setSpeech(settings.speak); setSpeechRate(settings.rate); }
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
for (const d of document.querySelectorAll('details[data-fold]')) {
  if (d.dataset.fold in settings.folds) d.open = settings.folds[d.dataset.fold];
  d.addEventListener('toggle', () => { settings.folds[d.dataset.fold] = d.open; savePrefs(); });
}

initAnnouncer($('announcer'));
applyPrefs();
// A saved game that no longer makes sense is dropped rather than stopping the page.
function restore() {
  const s = read(SAVE);
  try {
    if (!s || s.game.v !== 1 || s.game.hands.length !== 4 || !Array.isArray(s.feedback)) return false;
    ({ game, gameId, feedback, points, counted } = s);
    viewOf(game, ME); render();
    return true;
  } catch { game = null; feedback = []; points = []; return false; }
}
if (restore()) drive(); else start();

// For the console and the browser tests.
window.tileFirst = { get game() { return game; }, get analysis() { return analysis; }, get turn() { return trainer.turn; }, get busy() { return busy; }, settings, set(g) { game = g; drive(); }, start };

// The game in progress: whose decision it is, what the AIs do, the player's
// moves, taking back, and what happens when something fails. The page passes in
// what it needs, so this has no DOM and is tested in node.
import { newGame, apply, viewOf, callOptions, swapsFor, canWin, unseenBy } from './game.js';
import { countsOf, tileName } from './tiles.js';
import { closest } from './card.js';
import { LEVELS, asClaim } from './ai.js';
import { SEAT_NAMES, feedbackFor, findMove, whatsNext } from './coach.js';
import { createTrainer } from './trainer.js';

export const ME = 0;

export function resultText(r) {
  if (r.wall) return 'Wall game: the tiles ran out, and nobody won.';
  const who = r.winner === ME ? 'You win' : `${SEAT_NAMES[r.winner]} wins`;
  return `${who} with ${r.name}${r.from === null ? ', drawing the last tile' : r.from === ME ? ', on your discard' : `, on ${SEAT_NAMES[r.from]}'s discard`}.`;
}
// The winner is paid double by everyone after drawing the last tile, or double by whoever threw it.
export function pointsFor(r) {
  if (r.wall) return 0;
  if (r.winner === ME) return r.points * (r.from === null ? 6 : 4);
  return -r.points * (r.from === null || r.from === ME ? 2 : 1);
}

// page: { engine, settings, store, log, save(what), savePrefs(), announce(text), hush(), flash(text), render(), newTurn(), newFeedback(), showTrouble(error) }
export function createSession(page, { wait = ms => new Promise(r => setTimeout(r, ms)), newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0], now = () => Date.now(), trainerOptions = {} } = {}) {
  const { engine, settings, store, log, announce, hush, flash, render } = page;
  let game = null, gameId = '', past = [], feedback = [], points = [], seen = new Set(), counted = false;
  let analysis = null, pending = null, failure = null;
  let busy = false; // the player's move is being carried out, or something failed
  let epoch = 0;    // goes up with every step: an answer from an older one is ignored

  const view = () => viewOf(game, ME);
  const canCall = () => { if (game.phase !== 'call' || game.last.seat === ME) return false; const o = callOptions(view()); return o.mahjong || o.sizes.length > 0; };
  const mine = () => game.phase === 'pass' || game.phase === 'courtesy' || (game.phase === 'discard' && game.turn === ME) || canCall();
  const remember = () => { past.push({ game, feedback: feedback.length, points: points.length }); };

  const trainer = createTrainer({
    active: () => !!game && settings.guide !== 'off' && !busy && mine(), view, analysis: () => analysis, price, quiet: () => seen.has(game.seq),
    guide: () => settings.guide, gameId: () => gameId, store, play, announce, hush, render,
  }, trainerOptions);

  // ------------------------------------------------------------------ steps, and when they fail

  // One step of the game. work(current): current() says whether it's still the latest.
  async function run(work) {
    const my = ++epoch;
    try { await work(() => my === epoch); } catch (error) { if (my === epoch) fail(error); }
  }

  // Everything that goes wrong ends here: the game stops, and the page says so
  // and offers to try again, take back or start over.
  function fail(error) {
    log.add('error', String(error));
    if (failure) return;
    epoch++;
    failure = error;
    busy = true; analysis = null; pending = null;
    // A move that wasn't carried out leaves nothing to take back.
    const p = past.at(-1);
    if (p && p.game === game) { past.pop(); feedback.length = p.feedback; points.length = p.points; }
    page.showTrouble(error);
    try { render(); } catch (again) { log.add('error', `while drawing: ${again}`); }
  }

  // Moves the game along until the player has something to decide.
  const drive = () => run(async current => {
    busy = false; failure = null; analysis = null; pending = null;
    page.newTurn();
    log.add(game.phase, `seq ${game.seq}, seat ${game.phase === 'call' ? game.last.seat : game.turn}`);
    page.save({ game, gameId, feedback, points, counted });
    render();
    if (game.phase === 'over') { finishGame(); return; }
    if (game.phase === 'vote') { announce('The first Charleston is done. Do you want a second one?'); return; }
    if (mine()) {
      const an = await engine.analyze(view(), {});
      if (current()) learn(an);
      return;
    }
    const next = await theirMove(current, null);
    if (!current() || !next) return;
    game = next;
    drive();
  });

  function learn(an) {
    analysis = an;
    trainer.onRead();
    if (pending) propose(pending);
    render();
  }
  // Reads a move the first read left out.
  async function price(move) {
    const my = epoch;
    try {
      const an = await engine.analyze(view(), { also: [move] });
      if (my === epoch) learn(an);
    } catch (error) { if (my === epoch) fail(error); }
  }

  const anyCall = s => { const o = callOptions(viewOf(game, s)); return o.mahjong || o.sizes.length > 0; };
  // What the AIs do now, given the player's claim on a discard.
  async function theirMove(current, claim) {
    if (game.phase === 'call') {
      const claims = await Promise.all([0, 1, 2, 3].map(s => s === ME ? claim : s === game.last.seat || !anyCall(s) ? null : engine.choose(viewOf(game, s), settings.level).then(asClaim)));
      if (!current()) return null;
      if (game.last.seat !== ME && !claim) await wait(settings.pace / 2);
      if (!current()) return null;
      const next = apply(game, { type: 'resolve', claims });
      if (next.phase === 'over' && next.result.winner !== ME && next.result.winner !== undefined) return next;
      if (next.exposures !== game.exposures) for (const s of [1, 2, 3]) if (next.exposures[s].length > game.exposures[s].length) announce(`${SEAT_NAMES[s]} called ${tileName(game.last.tile)} for a group of ${next.exposures[s].at(-1).size}.`);
      return next;
    }
    const seat = game.turn;
    const [move] = await Promise.all([engine.choose(viewOf(game, seat), settings.level), wait(settings.pace)]);
    if (!current()) return null;
    const next = apply(game, move);
    if (move.type === 'discard') announce(`${SEAT_NAMES[seat]} threw ${tileName(move.tile)}.`);
    if (move.type === 'swap') announce(`${SEAT_NAMES[seat]} traded a ${tileName(move.tile)} for a joker.`);
    return next;
  }

  // ------------------------------------------------------------------ the player's moves

  // A move the player wants: through the coach, or straight on when it's off.
  function propose(move) {
    if (busy) return;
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
  function play(move, notes) {
    if (busy) return;
    run(async current => {
      const v = view(), an = analysis;
      busy = true;
      remember();
      const f = an && feedbackFor(an, move, v), m = an && findMove(an, move);
      seen.add(game.seq);
      if (f) {
        f.notes = notes;
        if (v.phase === 'discard' && move.type === 'discard' && swapsFor(v.hand, v.exposures).length) f.notes = [...notes, `You could have traded ${tileName(swapsFor(v.hand, v.exposures)[0].tile)} for a joker first.`];
        f.next = move.type === 'mahjong' || move.type === 'give' ? null : whatsNext({ counts: m.counts, exposures: m.exposures, lines: m.lines, unseen: an.unseen });
        feedback.push(f);
        points.push({ chance: f.grade.chance, key: f.grade.key, color: f.grade.color });
        page.newFeedback();
        announce([`${f.grade.label}.`, ...notes, f.text[0] || '', f.better ? `Better: ${f.better.name}.` : ''].join(' '));
      }
      render();
      let next;
      if (move.type === 'give') {
        const picks = await Promise.all([1, 2, 3].map(s => engine.choose(viewOf(game, s), settings.level)));
        if (!current()) return;
        next = apply(game, { type: game.phase, picks: [move.tiles, ...picks.map(p => p.tiles)] });
        if (next.received.length) announce(`You got ${next.received.map(tileName).join(', ')}.`);
        if (f) {
          const nv = viewOf(next, ME), unseen = unseenBy(nv);
          f.next = whatsNext({ counts: countsOf(nv.hand), exposures: [], unseen, passing: next.phase !== 'discard' && next.phase !== 'call', lines: closest(countsOf(nv.hand), [], unseen, 1).map(c => ({ hand: c.hand, p: c.dist ? 1 / c.dist : 1 })) });
        }
      } else if (game.phase === 'call') next = await theirMove(current, asClaim(move));
      else next = apply(game, move);
      if (!current() || !next) return;
      game = next;
      drive();
    });
  }

  function declare() {
    if (busy) return;
    const v = view();
    if (game.phase === 'discard' && game.turn === ME ? canWin(v.hand, v.exposures[ME]) : game.phase === 'call' && callOptions(v).mahjong) { hush(); play({ type: 'mahjong' }, []); return; }
    flash('Not yet: your tiles don\'t match a line on the card.');
  }
  function trade() {
    if (game.phase !== 'discard' || game.turn !== ME || busy) { flash('You can trade for a joker on your own turn.'); return; }
    const [s] = swapsFor(game.hands[ME], game.exposures);
    if (!s) { flash(game.exposures.some(l => l.some(e => e.jokers)) ? 'You don\'t hold the tile that joker stands in for.' : 'There\'s no joker in an exposed group yet.'); return; }
    remember();
    game = apply(game, { type: 'swap', ...s });
    announce(`You traded ${tileName(s.tile)} for a joker.`);
    drive();
  }
  function vote(yes) { if (busy) return; remember(); game = apply(game, { type: 'vote', yes }); drive(); }
  function takeBack() {
    if (trainer.withdraw()) return;
    const p = past.pop();
    if (!p) { flash('Nothing to take back.'); return; }
    hush();
    game = p.game; feedback.length = p.feedback; points.length = p.points;
    announce('Taken back.');
    drive();
  }

  // ------------------------------------------------------------------ start and end

  function start(level = settings.level) {
    settings.level = level;
    page.savePrefs();
    hush();
    const seed = newSeed();
    game = newGame({ seed, dealer: seed % 4 });
    gameId = `${now()}-${seed}`;
    past = []; feedback = []; points = []; seen = new Set(); counted = false;
    announce(`New game against ${LEVELS[level].name}. ${game.dealer === ME ? 'You are East.' : `${SEAT_NAMES[game.dealer]} is East.`}`);
    drive();
  }
  // saved: from saved.js readGame, which has checked it.
  function restore(saved) {
    ({ game, gameId, feedback, points, counted } = saved);
    past = []; seen = new Set();
    drive();
  }
  function finishGame() {
    if (!counted) {
      counted = true;
      settings.score += pointsFor(game.result);
      if (settings.ladder && !game.result.wall) settings.level = Math.min(LEVELS.length - 1, Math.max(0, settings.level + (game.result.winner === ME ? 1 : -1)));
      page.savePrefs();
      page.save({ game, gameId, feedback, points, counted });
      announce(resultText(game.result));
    }
    render();
  }

  return {
    get game() { return game; }, get gameId() { return gameId; }, get analysis() { return analysis; }, get busy() { return busy; }, get failure() { return failure; },
    get feedback() { return feedback; }, get points() { return points; }, get canTakeBack() { return past.length > 0; },
    trainer, view, mine, canCall, propose, declare, trade, vote, takeBack, start, restore, fail, retry: drive,
    set(g) { game = g; drive(); },
  };
}

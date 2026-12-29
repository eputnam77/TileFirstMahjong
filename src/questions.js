// The questions the coach asks before a decision, and how the answers are
// judged. An answer is "wrong" only when the card or a count proves it;
// otherwise it's "advice". Nothing here names the best move. Pure.
//
// Answers: { none: true }, { items } (tiles) or { value } (a choice).
import { JOKER, countsOf, tileName, plural, hash, uniq } from './tiles.js';
import { CARD } from './card-data.js';
import { openTo, sectionName, missing, winning } from './card.js';
import { callOptions, swapsFor } from './game.js';
import { nearest, SEAT_NAMES } from './coach.js';
import { chance } from './evaluate.js';

export const STEPS = {
  plan: { name: 'Your plan', habit: 'Before every move, name the line you\'re playing for.' },
  distance: { name: 'How far', habit: 'Count how many tiles you still need. It tells you when to speed up and when to change plans.' },
  spare: { name: 'Spare tiles', habit: 'Find the tile that no line of yours uses before you let anything go.' },
  left: { name: 'What\'s left', habit: 'Before you wait for a tile, count how many you haven\'t seen.' },
  watch: { name: 'Their hands', habit: 'Read every exposed group: it shows which lines they can still play.' },
  jokers: { name: 'Jokers', habit: 'Each turn, check whether you can trade a tile for a joker on the table.' },
  call: { name: 'Calling', habit: 'Call only when it brings you closer and you don\'t mind showing the group.' },
  ahead: { name: 'Looking ahead', habit: 'Picture your hand after the move before you make it.' },
};
const ORDER = ['watch', 'jokers', 'plan', 'distance', 'left', 'spare', 'call'];

const numbers = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({ value: from + i, label: String(from + i) }));
const around = n => { const from = Math.max(0, Math.min(n - 1 - n % 3, 9)); return numbers(from, from + 4); };
const sections = CARD.sections.map(s => s.id);

const mineOf = ctx => ctx.view.exposures[ctx.view.seat];
// The card sections by how close their best line is: Map id -> tiles away.
function sectionDistances(ctx) {
  const out = new Map();
  for (const { hand, dist } of nearest(ctx.analysis, countsOf(ctx.view.hand), mineOf(ctx), 14)) if (!out.has(hand.line.section)) out.set(hand.line.section, dist);
  return out;
}
// Four sections to choose from, always in card order, one of `good` at least.
function pickSections(good, seq) {
  const rest = sections.filter(s => !good.includes(s)), at = seq % Math.max(1, rest.length), turned = [...rest.slice(at), ...rest.slice(0, at)];
  const show = [...good.slice(0, Math.max(1, 4 - turned.length), 2), ...turned].slice(0, 4);
  return sections.filter(s => show.includes(s)).map(s => ({ value: s, label: sectionName(s) }));
}

const builders = {
  plan: ctx => {
    const dist = sectionDistances(ctx), best = Math.min(...dist.values());
    if (!dist.size) return null;
    const good = [...dist].filter(([, d]) => d === best).map(([s]) => s);
    return { kind: 'plan', input: 'choice', dist: Object.fromEntries(dist), best, good, choices: pickSections(good, ctx.view.seq),
      text: 'Which part of the card fits your hand best?', help: 'Look for what you have most of: pairs, flowers, winds, or numbers that belong together.' };
  },
  distance: ctx => {
    const [near] = nearest(ctx.analysis, countsOf(ctx.view.hand), mineOf(ctx));
    return near ? { kind: 'distance', input: 'choice', answer: near.dist, section: near.hand.line.section, choices: around(near.dist),
      text: 'How many more tiles does your closest line need?', help: 'Pick the line you\'re nearest to and count the gaps. A joker fills a gap in any group of three or more.' } : null;
  },
  spare: ctx => {
    const near = nearest(ctx.analysis, countsOf(ctx.view.hand), mineOf(ctx), 1), best = near.filter(n => n.dist === near[0].dist);
    if (!near.length) return null;
    const used = list => uniq(list.flatMap(n => n.hand.tiles));
    return { kind: 'spare', input: 'tile', used: used(near), always: best[0].hand.tiles.filter(t => best.every(n => n.hand.tiles.includes(t))), lines: uniq(best.map(n => n.hand.line.name)).length,
      text: 'Which of your tiles helps you least?', help: 'Tap one tile. This is only an answer: nothing leaves your hand.' };
  },
  left: ctx => {
    const [near] = nearest(ctx.analysis, countsOf(ctx.view.hand), mineOf(ctx));
    const want = near && missing(near.hand, countsOf(ctx.view.hand), mineOf(ctx)).filter(n => n.tile < 34).sort((a, b) => ctx.analysis.unseen[a.tile] - ctx.analysis.unseen[b.tile])[0];
    if (!want) return null;
    const have = ctx.view.hand.filter(t => t === want.tile).length;
    return { kind: 'left', input: 'choice', tile: want.tile, answer: ctx.analysis.unseen[want.tile], have, choices: numbers(0, 4),
      text: `How many ${tileName(want.tile)} tiles haven't you seen yet?`, help: 'There are four of each. Take away the ones in your hand, the discards and the exposed groups.' };
  },
  watch: ctx => {
    const list = ctx.view.exposures.map((e, seat) => ({ e, seat })).filter(x => x.seat !== ctx.view.seat && x.e.length).sort((a, b) => b.e.length - a.e.length)[0];
    if (!list) return null;
    const good = sections.filter(s => openTo(list.e).some(h => h.line.section === s));
    if (!good.length || good.length > 5) return null;
    return { kind: 'watch', input: 'choice', good, seat: list.seat, choices: pickSections(good, ctx.view.seq), unsure: true,
      text: `${SEAT_NAMES[list.seat]} is showing ${list.e.map(e => `${e.size} × ${tileName(e.tile)}`).join(' and ')}. Which section could that be?`, help: 'Find a line on the card with a group of that size.' };
  },
  jokers: ctx => ctx.view.phase === 'discard' && ctx.view.exposures.some(l => l.some(e => e.jokers)) ? {
    kind: 'jokers', input: 'choice', swaps: swapsFor(ctx.view.hand, ctx.view.exposures), choices: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }],
    text: 'Can you trade one of your tiles for a joker on the table?', help: 'Look at the exposed groups. If a joker stands in for a tile you hold, you can swap them on your turn.',
  } : null,
  call: ctx => {
    if (ctx.view.phase !== 'call') return null;
    const { mahjong, sizes } = callOptions(ctx.view), now = nearest(ctx.analysis, countsOf(ctx.view.hand), mineOf(ctx))[0]?.dist ?? 14;
    const after = Math.min(...ctx.analysis.moves.filter(m => m.move.type === 'expose').map(m => nearest(ctx.analysis, m.counts, m.exposures)[0]?.dist ?? 14));
    return mahjong || !sizes.length ? null : { kind: 'call', input: 'choice', now, after, choices: [{ value: 'yes', label: 'Yes, closer' }, { value: 'no', label: 'No' }],
      text: `Would calling the ${tileName(ctx.view.last.tile)} bring you closer to mahjong?`, help: 'Count the tiles your closest line needs now, and then with this group on show.' };
  },
};

// ctx: { view, analysis }
export function buildQuestion(step, ctx) {
  const q = builders[step](ctx);
  return q && { step, ...q };
}
// Asked once a discard is on the table, and answered for only after it's made.
export const afterQuestion = move => move.type !== 'discard' ? null : { step: 'ahead', kind: 'ahead', input: 'choice', move, choices: numbers(1, 7),
  text: `After you throw ${tileName(move.tile)}, how many tiles from mahjong will you be?`, help: 'I\'ll tell you if you were right after your move.' };

// ------------------------------------------------------------------ judging

const say = result => text => ({ result, text });
const right = say('right'), partial = say('partial'), wrong = say('wrong'), advice = say('advice');

const graders = {
  plan(q, { value }) {
    const d = q.dist[value], name = sectionName(value), best = sectionName(q.good[0]);
    if (d === q.best) return right(`Right: ${name} has a line ${plural(d, 'tile')} away.`);
    if (d === undefined) return wrong(`Nothing in ${name} can still be finished. Look at ${best}.`);
    return d - q.best >= 2 ? wrong(`${name} is ${d} away. Look at ${best}: ${q.best} away.`) : partial(`Close: ${name} is ${d} away, and ${best} is ${q.best}.`);
  },
  distance(q, { value }) {
    const text = `Your closest line needs ${q.answer}. It's in ${sectionName(q.section)}.`;
    if (!q.answer && value) return wrong('Count again, tile by tile: it needs fewer than that.');
    return value === q.answer ? right(`Right, ${q.answer}.`) : Math.abs(value - q.answer) === 1 ? partial(`Nearly. ${text}`) : wrong(text);
  },
  spare(q, { items: [t] }) {
    if (t === JOKER) return wrong('A joker fits any group of three or more. It\'s your most useful tile.');
    if (!q.used.includes(t)) return right(`Right: none of your closest lines uses ${tileName(t)}.`);
    return q.always.includes(t) ? wrong(`${q.lines === 1 ? 'Your closest line uses' : 'All your closest lines use'} ${tileName(t)}.`) : advice(`${tileName(t)} still fits a line you're close to.`);
  },
  left(q, { value }) {
    const text = `${q.answer} of the four ${tileName(q.tile)} tiles ${q.answer === 1 ? 'is' : 'are'} still out there${q.have ? `, as you hold ${q.have}` : ''}.`;
    return value === q.answer ? right(`Right, ${q.answer}.`) : wrong(text);
  },
  watch(q, { value }) {
    return q.good.includes(value) ? right(`Right, ${sectionName(value)} has a line with ${q.good.length > 1 ? 'that. It isn\'t the only one' : 'that, and no other section does'}.`)
      : wrong(`No line in ${sectionName(value)} fits. ${sectionName(q.good[0])} has one.`);
  },
  jokers(q, { value }) {
    const can = q.swaps.length > 0;
    if ((value === 'yes') === can) return right(can ? `Right: ${tileName(q.swaps[0].tile)}. Press "Trade for a joker".` : 'Right, you don\'t have the tile for it.');
    return wrong(can ? `You can: you hold ${tileName(q.swaps[0].tile)}. Press "Trade for a joker".` : 'You don\'t hold a tile that a joker is standing in for.');
  },
  call(q, { value }) {
    const closer = q.after < q.now, text = closer ? `It would take you from ${q.now} tiles away to ${q.after}. The group would be locked and on show.` : `You're ${q.now} away now, and would be ${q.after} after calling.`;
    return (value === 'yes') === closer ? right(`Right. ${text}`) : wrong(text);
  },
};
export const gradeAnswer = (q, answer) => graders[q.kind](q, answer);

// dist: how far the hand really is, once the discard is made.
export const gradeAhead = (answer, dist) => answer.value === dist ? right(`You counted right: ${plural(dist, 'tile')} away.`) : wrong(`You said ${answer.value} away; it's ${dist}.`);

// ------------------------------------------------------------------ choosing

export function isCritical({ view, analysis }) {
  if (view.phase === 'call') return true;
  const [a, b] = analysis.moves;
  if (b && chance(a.value) - chance(b.value) >= 0.05) return true;
  return view.exposures.some((l, s) => s !== view.seat && l.reduce((n, e) => n + e.size, 0) >= 7);
}

const ODDS = { quiet: [0.75, 0.2, 0.05], critical: [0.45, 0.4, 0.15] };
const REPEATED = 0.15;
function weigh({ view }, critical) {
  const passing = view.phase === 'pass' || view.phase === 'courtesy', calling = view.phase === 'call', mid = view.wall < 85;
  return {
    plan: calling ? 0 : passing ? 3 : mid ? 1 : 2, distance: calling ? 0.5 : passing ? 0.8 : 1.5, spare: calling ? 0 : passing ? 2 : 1.2,
    left: passing ? 0 : mid ? 1.5 : 0.3, watch: calling ? 0.3 : critical ? 2 : 1.2, jokers: 2, call: calling ? 4 : 0, ahead: view.phase === 'discard' ? 1 : 0,
  };
}
function draw(weights, random) {
  const list = Object.entries(weights).filter(([, w]) => w > 0);
  let left = random() * list.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of list) if ((left -= w) < 0) return k;
  return list.length ? list.at(-1)[0] : null;
}

// This turn's questions: { questions, after }. often: 'every' turn, or only at
// 'key' moments. recent: steps asked lately. misses: a weight per step (training.js).
export function pickQuestions(ctx, { often = 'every', recent = [], misses = {}, random = Math.random } = {}) {
  const nothing = { questions: [], after: false };
  if (!['every', 'key'].includes(often)) return nothing;
  const critical = isCritical(ctx);
  // Some quiet turns are asked about too, so silence never means "nothing here".
  if (often === 'key' && !critical && random() >= 0.2) return nothing;
  const weights = weigh(ctx, critical), odds = critical ? ODDS.critical : ODDS.quiet;
  for (const k of Object.keys(weights)) weights[k] *= (misses[k] ?? 1) * (recent.includes(k) ? REPEATED : 1);
  // A complete hand: only counting would show it, so ask for that.
  if (ctx.view.phase === 'discard' && winning(countsOf(ctx.view.hand), mineOf(ctx))) for (const k of Object.keys(weights)) if (k !== 'distance') weights[k] = 0;
  const count = +draw({ 1: odds[0], 2: odds[1], 3: odds[2] }, random), chosen = new Map();
  let after = false;
  while (chosen.size + (after ? 1 : 0) < count) {
    const step = draw(weights, random);
    if (!step) break;
    weights[step] = 0;
    if (step === 'ahead') { after = true; continue; }
    // The answer to one would answer the other.
    if (step === 'distance' || step === 'plan') weights.distance = weights.plan = 0;
    const q = buildQuestion(step, ctx);
    if (q) chosen.set(step, q);
  }
  return { questions: ORDER.filter(k => chosen.has(k)).map(k => chosen.get(k)), after };
}

// ------------------------------------------------------------------ a clue

// Three places to look, the best among them, in rack or card order: nothing
// says which. [{ tile | section, name, fact }]. For a call: three things to weigh.
export function clueFor({ view, analysis }) {
  const counts = countsOf(view.hand), best = analysis.moves[0], { unseen } = analysis;
  const pickThree = (first, others) => uniq([...first, ...others]).slice(0, 3);
  if (best.move.type === 'mahjong') {
    const good = best.lines[0].hand.line.section, at = hash(String(view.seq)) % sections.length;
    const show = pickThree([good], [...sections.slice(at), ...sections.slice(0, at)]);
    return { intro: 'Check your whole hand against these sections of the card.', areas: sections.filter(s => show.includes(s)).map(s => ({ section: s, name: sectionName(s), fact: CARD.sections.find(x => x.id === s).about.replace(/\.$/, '') })) };
  }
  if (view.phase === 'call') {
    const { tile } = view.last;
    return { intro: 'Weigh these three things before you answer.', areas: [
      { name: 'The tile', fact: unseen[tile] ? `${unseen[tile]} more could still turn up` : 'this is the last one' },
      { name: 'Your jokers', fact: counts[JOKER] ? `you hold ${counts[JOKER]}, which can finish a group without a call` : 'you have none to fill a gap' },
      { name: 'The time left', fact: `about ${plural(Math.round(view.wall / 4), 'more draw')} for you before the wall runs out` },
    ] };
  }
  const giving = view.phase !== 'discard', firstTiles = giving ? best.move.tiles.slice(0, 1) : [best.move.tile];
  const others = giving ? uniq(view.hand).filter(t => t !== JOKER && !best.move.tiles.includes(t)) : analysis.moves.slice(1).filter(m => m.move.type === 'discard' && m.move.tile !== JOKER).map(m => m.move.tile);
  const tiles = pickThree(firstTiles, others).sort((a, b) => a - b);
  return {
    intro: !giving ? 'The best tile to throw is one of these three.' : firstTiles.length ? 'At least one of these belongs in the best pass.' : 'Look hard at these before you give any away. Passing fewer tiles is allowed.',
    areas: tiles.map(t => ({ tile: t, name: tileName(t), fact: `you hold ${counts[t]}, and ${unseen[t]} ${unseen[t] === 1 ? 'hasn\'t' : 'haven\'t'} been seen` })),
  };
}

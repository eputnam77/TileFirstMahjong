// The coach at every kind of decision that comes up in whole games: nothing
// throws, no text has a gap, and none holds markup (saved.js counts on that).
import test from 'node:test';
import assert from 'node:assert/strict';
import { playGame } from '../tools/play.js';
import { viewOf, callOptions } from '../src/game.js';
import { analyze } from '../src/evaluate.js';
import { feedbackFor, hintsFor, whatsNext } from '../src/coach.js';
import { buildQuestion, clueFor, pickQuestions, STEPS } from '../src/questions.js';
import { buildChallenge, priceMove, shouldChallenge } from '../src/challenge.js';

const words = v => typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(words) : [];
function sayings(view) {
  const an = analyze(view, { samples: 20 }), ctx = { view, analysis: an };
  assert.ok(an.moves.length);
  pickQuestions(ctx, { random: () => 0.9 });
  const said = [clueFor(ctx), hintsFor(an, view), ...Object.keys(STEPS).filter(s => s !== 'ahead').map(s => { const q = buildQuestion(s, ctx); return q && [q.text, q.help, q.choices]; })];
  for (const m of an.moves) {
    said.push(feedbackFor(an, m.move, view));
    if (m.key !== 'mahjong') { const { plan, watch, next } = whatsNext({ ...m, unseen: an.unseen }); said.push(plan, watch, next); }
    const check = priceMove(an, m.move);
    if (shouldChallenge(check)) said.push(buildChallenge(check, an, view, 1), buildChallenge(check, an, view, 2));
  }
  return words(said);
}
for (const [name, levels] of [['weak players', [0, 0, 0, 0]], ['mixed players', [2, 1, 0, 1]]]) {
  test(`the coach always has something sound to say: ${name}`, () => {
    let n = 0;
    for (let seed = 500; seed < 507; seed++) playGame(seed, levels, s => {
      const v = viewOf(s, 0), mine = s.phase === 'pass' || s.phase === 'courtesy' || (s.phase === 'discard' && s.turn === 0) || (s.phase === 'call' && callOptions(v).sizes.length > 0);
      if (!mine || s.seq % 3) return;
      n++;
      try { for (const text of sayings(v)) assert.doesNotMatch(text, /undefined|NaN|null|[<>&]/); } catch (e) { e.message = `seed ${seed}, seq ${s.seq}: ${e.message}`; throw e; }
    });
    assert.ok(n > 30, `${n} decisions`);
  });
}

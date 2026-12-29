# CLAUDE.md

Guidance for Claude Code when working in this repository.

TileFirst Mahjong is a browser game for learning American mahjong: three AI players and a coach, all client-side. Plain ES modules and hand-written CSS, no framework, no runtime dependencies. It follows GoYomi's design: full games where the learner thinks first, no puzzles or drills.

## Commands

```
npm test                          # node --test test/*.test.js, about a second
node --test test/coach.test.js    # one file
npm run build                     # dist/, bundled with esbuild
node tools/levels.js 60           # level against level; also: levels.js 60 3 4 for one pair
node tools/coach-audit.js 45      # grades against a deep read
node tools/calibrate.js 60        # stated win chances against real results
node tools/browser-check.js       # plays the opening in headless Edge or Chrome
```

To run from source, serve the repo root and open `index.html`. `window.tileFirst` in the console exposes the state. `app.js` has no unit tests: run `tools/browser-check.js` after changing it, `panel.js`, `index.html` or `style.css`.

## The card: read this before touching it

`src/card-data.js` is original. The National Mah Jongg League's card is copyrighted. **Never add, copy or adapt a League hand, from any year or any source.** New lines must be invented here. Keep the "not the League's card" notice in the page and README (a test checks the page).

A line has 14 tiles and no tile in two of its groups; `cardProblems` checks. After changing a line, run `tools/levels.js`: a line with many versions soon wins too many games.

## Architecture

- `tiles.js`, `card.js`: tiles are types 0-35. `HANDS` is every exact hand of every line. `distance` is exact.
- `game.js`: the rules. `apply(state, action)` returns a new state. **`viewOf(state, seat)` is all that the AI and coach may use**; it holds nothing hidden (tested).
- `evaluate.js`: the engine. `glance` is quick and static. `analyze` plays the wall out with the same seeded shuffles for every choice, so results repeat. `chance` turns raw values into measured win rates.
- `ai.js`: `LEVELS` and `choose`. Values were set by self-play; measure after changing them.
- `engine.js`, `worker.js`: the same code in a Web Worker, or on the page if that fails.
- `coach.js`: grades, reasons, best moves, what's next. `questions.js`: questions, judging, clues. `challenge.js`: stopping mistakes.
- `turn.js`: a pure reducer for one decision. `trainer.js` runs it. `training.js`: memory and review.
- `panel.js`: HTML. `app.js`: state, game loop, DOM.

## Rules to keep

- An answer is `wrong` only when the card or a count proves it. Otherwise it's `advice`.
- Nothing said before the move names the best move, unless the player asks for best moves.
- A move shown as best is graded from the same read, so it can't then be called a mistake.
- The player can always skip a question or play anyway.
- Announce whatever changes on the table, for screen readers. Use `setHTML` so focus stays put.

## Working here

- For a change to three or more source files, agree a plan first.
- A hook (`.claude/hooks/run-tests.js`) runs the tests after each Edit or Write to code, and at the end of a turn if code has uncommitted changes. It reports only failures.
- The Explore agent runs on Haiku: good for finding code. Confirm any bug it reports before acting on it.
- Before committing a larger change to `evaluate.js`, `coach.js` or `questions.js`, suggest `/code-review`.
- `dist/` is generated: change the source and run `npm run build`.
- `local/ai-notes.md` (not committed) holds unfinished work. Read it when picking a task back up; update it when stopping partway.

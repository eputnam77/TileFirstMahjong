# AI Reliability Architecture Implementation Plan

Reviewed 29 December 2026, branch `claude-code-setup` at `d3c14aa`. The findings below describe the code as it was then. Unfinished work in progress goes in `local/ai-notes.md`, not here.

## Status

Updated 29 December 2026, on the branch `reliability`.

| Task | State |
|---|---|
| 1. Dependable browser check | Done |
| 2. Engine time limit | Done |
| 3. Catch failures, and offer a way on | Done. **Try again** was added to the buttons planned. |
| 4. Check the page before it goes live | CI step added, not yet run on GitHub. **To do: the ruleset for `main`.** |
| 5. Check saved games and settings | Done |
| 6. Fault injection as a test | Done: `browser-check.js --all` |
| 7. Fuzz test | Done |
| 8. Pinned engine reads | Done: 24 positions |
| 9. Linting | Done |
| 10. Warn when nothing is saved | Done |
| 11. Dependencies and Node | Files added. **To do: turn on CodeQL.** |
| 12. Problem report | Done |
| 13. Type checks | Done for `src/`, without strict mode |
| 14. Game loop out of `app.js` | Done: `src/session.js` |
| 15. Content Security Policy | Done |
| 16. Measuring workflow | File added, not yet run on GitHub |

**Checked before committing:** 79 unit tests, lint and types pass. All 11 browser scenarios pass on the source and the built site, and passed four more times in a row on the source. Six faults planted in copies of the page were each caught. The engine's 24 pinned reads match the version on `main`, so there's no sign that the coach's advice has changed.

**Still open**
1. Push the branch and open a pull request. Confirm the browser check runs on GitHub's Linux machines: so far it has only run on Windows with Edge.
2. Add a ruleset for `main` that requires a pull request and the `build` check (task 4).
3. Turn on CodeQL's default setup (task 11).
4. Run **Measure the engine** once from the Actions tab (task 16).
5. Try the page in Firefox, Safari, on a phone, and with a screen reader. None of this has been done.

A game that fails stays saved, unlike the plan for task 3: reloading is then another way to try again, and the message always offers a new game.

**In short.** The rules, the engine and the coach are in good shape. The weak part is the thin layer that connects them to the browser: if something fails there, the game can stop without a word. Four P0 tasks fix that and stop a broken page from shipping.

## How the brief was applied

The brief describes Python command-line apps that call AI providers. This repository is a browser game in plain JavaScript. Its "AI players" are ordinary code: there are no model calls, prompts, API keys, servers or accounts. Each requirement was mapped to its nearest equivalent here:

| In the brief | Here |
|---|---|
| Provider failure, timeouts, retries | The Web Worker that runs the engine |
| Configuration | Settings in `localStorage` |
| Malformed or corrupted files | The saved game and coaching history in `localStorage` |
| Pydantic, schema validation | Small hand-written checks, as `training.js` already does |
| ruff, mypy, pytest, bandit, pip-audit | ESLint, `tsc --checkJs`, `node --test`, CodeQL, `npm audit` |
| Logs, metrics, request identifiers | A visible message and a report the player can copy; nothing is sent anywhere |
| Prompt injection, secrets | Don't apply |

## Reliability Findings

### What was measured

| Check | Result |
|---|---|
| Unit tests | 57 pass in about a second. Lines covered: 98% of the files the tests load. No test loads `app.js`, `announce.js`, `storage.js` or `worker.js`, so they are not in that figure. |
| Fuzzing | 4,211 whole games between AI players and 44,197 decisions put through the coach. No crash, no illegal move, no "undefined" or "NaN" in the text. 570 of those decisions had no line left to play for, and were handled. |
| Import cycles | None |
| `npm audit` | No known vulnerabilities. One direct dependency (esbuild), used only to build. |
| ESLint, recommended rules | No problems in `src/`, `test/` or `tools/` |
| `tsc --checkJs` on `src/` | 37 errors, 26 of them in `app.js`. Most are missing DOM types. None looked at was a bug. |
| Engine speed on this computer | A coach's read takes 110 to 160 ms |
| GitHub | `main` has no branch protection or rulesets. `PUBLISH_PAGES` is `true`, so a push to `main` goes live if the build job passes. |

### What happened when things were broken on purpose

Each fault was injected into a scratch copy of the page in headless Edge.

| Fault | Result |
|---|---|
| Worker reports an error | Recovers: the engine runs on the page instead |
| `localStorage` blocked | Works, but forgets on reload |
| Unknown coaching setting | Works, but asks no questions |
| Saved game has a group no line uses | Works |
| Saved game has no wall | Dropped, and a new game starts |
| **Worker never answers** | **Freezes for good.** The player's own move goes through after 12 seconds, then the game waits forever for the AI players. |
| **Saved game has an unknown phase, an impossible tile or an empty opponent's hand** | **An uncaught error.** The bad game is still saved, so reloading brings it back. With the unknown phase, starting a new game was tried and does recover. |
| **Settings have `folds: null`** | **The page stops before a game appears**, on every reload. New game still works for that visit. |

The game's own code doesn't write saves or settings like these. A release that changes the saved format, or a bug, could.

### By area

1. **Architecture.** Good. Dependencies run one way, from `tiles.js` up to `app.js`. Rules, engine and coach have no DOM. `viewOf` stops the AI and coach from seeing hidden tiles, and a test proves it. The one large, mixed file is `app.js` (423 lines): game loop, saving, scoring, drawing and controls, all untested by unit tests.
2. **Contracts.** Partly there. `game.js` refuses most illegal actions, `cardProblems` checks the card, and `training.js` checks every stored row. The saved game gets only a shallow check, settings almost none, and worker messages none. An unknown action type gives a bare `TypeError`.
3. **Errors.** The weakest area. Nothing catches a failure in `drive` or `play`, and there is no page-wide error handler, so a failure looks like a slow opponent. If a move throws inside `play`, `busy` also stays set.
4. **Tests.** Strong unit and whole-game tests. The page has one browser check, not yet run by CI. Nothing pins the engine's exact reads.
5. **Resilience.** The worker has a fallback for errors, but not for silence. If the fallback itself throws after a worker error, the promise never settles.
6. **CI.** Tests and the build gate every deploy, actions are pinned to commits, and permissions are narrow. Linting, the browser check, an audit and branch protection are missing. CI uses Node 22; `package.json` doesn't say which version is needed.
7. **Observability.** None. `storage.durable` records whether saving works, but the page never reads it.
8. **Security.** Low risk: no server, accounts, secrets or user-written HTML. `build.js` runs no shell and clears only folders it made. Saved feedback is put into the page as HTML, and `localStorage` is shared by every site on `eputnam77.github.io`, so stored data shouldn't be trusted. There is no Content Security Policy.
9. **Production readiness.** No written checklist or rollback steps. Both are below.
10. **Simplicity.** Good. There's one fallback (worker to page), and it's worth having. The delicate part is the `epoch`, `busy`, `pending` and `seen` flags in `app.js`, which together decide whether a late answer still counts.

## Stability Risks

| Risk | Likelihood | Effect | Task |
|---|---|---|---|
| A page bug ships because CI never opens the page | Medium | High: broken for everyone | 4 |
| An error in the game loop freezes the game silently | Low | High | 3 |
| The worker stops answering | Low | High: frozen until reload | 2 |
| A format change makes old saves or settings unreadable | Medium, at the next change | High for returning players | 5 |
| The browser check fails at random, so people stop trusting it | Certain today: 2 of 10 runs | Medium | 1 |
| An engine edit quietly changes the coach's advice | Medium | Medium | 8 |
| Two tabs overwrite each other's saved game and score | Low | Low | Accepted |

## Missing Infrastructure

- **Testing:** the browser check in CI, tests for the faults above, a fuzz test, pinned engine reads.
- **Validation:** saved games and settings.
- **Failure reporting:** a visible message, and a report to copy.
- **Release gates:** linting, required checks on `main`, dependency updates.
- **Security:** a Content Security Policy.
- **Process:** a release checklist and rollback steps.

## Implementation Roadmap

Do the P0 tasks in order: 4 depends on 1. Each task should be its own small pull request.

### P0 – Critical Reliability Work

#### Task 1: Make the browser check dependable
- **Problem:** It failed 2 of 10 runs on a working page with "Nothing was announced for screen readers". `announce()` empties the live region for 30 ms before filling it, and the check sometimes looks during that gap.
- **Recommendation:** Wait for the text instead of looking once.
- **Implementation:** Poll `#announcer` for up to a second before failing.
- **Affected files:** `tools/browser-check.js`
- **Done when:** 30 runs in a row pass, and removing the text from `announce()` still makes it fail.

#### Task 2: Give the engine a time limit and a way to fail
- **Problem:** `createEngine` waits forever for a silent worker. After a worker error, `local(job).then(done)` has no failure path, so a second error leaves the caller waiting forever.
- **Recommendation:** Every request must end in an answer or an error.
- **Implementation:** Keep both `done` and `fail` for each request. Start a timer (10 seconds, under the trainer's 12) when a request is posted. If it runs out, terminate the worker, answer everything waiting on the page, and stay there. Handle `onmessageerror` the same way. Don't add retries: the same input gives the same result.
- **Affected files:** `src/engine.js`, `test/engine.test.js`
- **Done when:** tests cover a silent worker, an unreadable message, and a job that fails in both places.

#### Task 3: Catch failures in the game loop and tell the player
- **Problem:** An error in `drive`, `play`, `price` or a click handler freezes the game with no message.
- **Recommendation:** One place handles every unexpected failure, and always offers a way on.
- **Implementation:** Add `fail(error)` to `app.js`. It clears `busy`, shows and announces "Something went wrong", and offers **Take back** (if there's a move to take back) and **New game**. Call it from a `catch` around the loop's async functions, and from `error` and `unhandledrejection` listeners as a backstop. Ignore errors from an old `epoch`. Don't save a state that has just failed.
- **Affected files:** `src/app.js`, `index.html`, `style.css`, `tools/browser-check.js`
- **Done when:** a failure injected into the engine shows the message, and both buttons recover.

#### Task 4: Check the real page before it can go live
- **Problem:** CI never opens the page. An undefined name in `render()` passed all 57 tests. `main` accepts direct pushes, and a push to `main` deploys.
- **Recommendation:** Run the browser check on the built site before it's uploaded, and require the build job on `main`.
- **Implementation:** In `pages.yml`, run `node tools/browser-check.js --dir dist` after the build and before the upload. Confirm the runner's browser starts; if its sandbox refuses, fix that for CI only. Then add a GitHub ruleset for `main` that requires a pull request and the `build` check.
- **Affected files:** `.github/workflows/pages.yml`, `tools/browser-check.js`, GitHub repository settings
- **Impact:** the ruleset stops direct pushes to `main`. No approval should be required, so one person can still merge.
- **Done when:** a pull request with an undefined name in `render()` can't be merged.

### P1 – Stability Improvements

#### Task 5: Validate saved games and settings
- **Problem:** Three kinds of damaged save raise errors, and `folds: null` stops the page from starting. `restore()` can't catch errors that come later, in `drive()`.
- **Recommendation:** Check stored data once, at the edge. Drop a bad game; replace a bad setting with its default.
- **Implementation:** Add `src/saved.js`, with no DOM. `readSettings(raw)` checks each field's type and range. `readGame(raw)` checks the version, phase, seats, tile numbers 0 to 35, and that all 152 tiles are present exactly once. Store the card's version with the game, and drop the game if it differs. Rebuild feedback as text, or check it, before it's drawn as HTML. No library is needed.
- **Affected files:** `src/saved.js` (new), `src/app.js`, `test/saved.test.js` (new)
- **Done when:** every damaged save in the table above starts a playable game.

#### Task 6: Turn the fault injection into a test
- **Problem:** The faults above were tried by hand, in throwaway scripts.
- **Recommendation:** Keep them, so recovery stays working.
- **Implementation:** Add `--faults` to the browser check: silent worker, failing worker, blocked storage, damaged save, damaged settings. Run them side by side, a few at a time. Also cover a call, a win, the end of a game, and reloading a saved game, using `window.tileFirst.set`.
- **Affected files:** `tools/browser-check.js`, `.github/workflows/pages.yml`
- **Depends on:** tasks 2, 3 and 5

#### Task 7: Keep a small fuzz test
- **Problem:** Whole games are tested, but not the coach's output at every decision in them.
- **Recommendation:** Check that nothing throws, no move is illegal, and no text has a gap.
- **Implementation:** Play a fixed set of seeds with few samples. At seat 0's decisions, run questions, clue, hints, feedback, challenge and what's next. Keep it to a few seconds. Print the seed on failure.
- **Affected files:** `test/fuzz.test.js` (new)

#### Task 8: Pin the engine's reads
- **Problem:** A change to `evaluate.js` or `card-data.js` can alter the coach's advice while every test passes.
- **Recommendation:** Make such changes visible in review, not forbidden.
- **Implementation:** Store the best move, its chance rounded to three places, and its top line for about 20 fixed positions. Add a script that rewrites the file on purpose. Round because `Math.exp`, `Math.log` and `Math.cos` may differ slightly between JavaScript engines.
- **Affected files:** `test/reads.test.js`, `test/fixtures/reads.json`, `tools/update-reads.js` (all new)

#### Task 9: Add linting to CI
- **Problem:** Nothing checks for undefined names or unused imports. An unused import of something that doesn't exist passes the tests and the build, yet stops the source page from loading.
- **Recommendation:** ESLint with its recommended rules. The code already passes, so there's no clean-up.
- **Implementation:** Add ESLint as a dev dependency, `eslint.config.js`, and `npm run lint`. Run it in CI before the tests. Skip an automatic formatter: it would rewrite nearly every file for no gain in reliability.
- **Affected files:** `package.json`, `package-lock.json`, `eslint.config.js` (new), `.github/workflows/pages.yml`

#### Task 10: Tell the player when nothing is being saved
- **Problem:** If storage is full or blocked, the game forgets everything on reload without warning.
- **Recommendation:** Say so once.
- **Implementation:** When `storage.durable` is false after a save, show and announce one short message.
- **Affected files:** `src/app.js`

#### Task 11: Keep dependencies and Node current
- **Problem:** esbuild is at 0.25.10; 0.28.2 is out. Nothing prompts an update, and the Node version isn't recorded.
- **Recommendation:** Automate the prompts and state the version.
- **Implementation:** Add Dependabot for npm and GitHub Actions, monthly. Run `npm audit --audit-level=high` on a schedule, not as a merge gate, so a new advisory can't block an unrelated fix. Add `engines` to `package.json`, matching CI. Turn on CodeQL's default setup.
- **Affected files:** `.github/dependabot.yml` (new), `.github/workflows/audit.yml` (new), `package.json`, GitHub repository settings

### P2 – Long-term Hardening

#### Task 12: A problem report the player can copy
- **Problem:** A failure on somebody else's computer leaves nothing to work from.
- **Recommendation:** Keep a short record on the device. Send nothing: the README promises that games stay there.
- **Implementation:** Keep the last 50 events in memory: time, type, game id, `seq`, phase. Add **Copy problem report** to the message from task 3, with the error, the build's hash, the browser, and the seed. Say what it contains.
- **Affected files:** `src/log.js` (new), `src/app.js`, `src/engine.js`

#### Task 13: Check types without converting to TypeScript
- **Problem:** The shapes of the state, view, move and read are known only from comments.
- **Recommendation:** Describe them in JSDoc and check with `tsc --checkJs --noEmit`.
- **Implementation:** Start with `game.js`, `evaluate.js` and `engine.js`, then add `app.js`. Gate each file once it's clean.
- **Affected files:** `src/types.js` (new), `jsconfig.json` (new), `src/*.js`, `package.json`

#### Task 14: Move the game loop out of `app.js`
- **Problem:** The code most likely to have timing bugs is the only important code that Node can't test.
- **Recommendation:** Split off the loop, following the pattern `trainer.js` already uses. Leave the drawing where it is.
- **Implementation:** Move `drive`, `theirMove`, `play`, `price` and `takeBack`, with their flags, to `src/session.js`, and pass in the engine, timers and callbacks. Do this after tasks 3 and 6, so there are tests to catch a slip.
- **Affected files:** `src/session.js` (new), `src/app.js`, `test/session.test.js` (new)

#### Task 15: Add a Content Security Policy
- **Problem:** If stored data ever reached the page as script, nothing would stop it.
- **Recommendation:** Allow only the site's own scripts and workers.
- **Implementation:** A `<meta>` policy in `index.html`: `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'`. The page uses inline styles, so those have to stay allowed. Test the source and the built site.
- **Affected files:** `index.html`

#### Task 16: Watch the strength of the AI levels
- **Problem:** The README's win rates and the coach's stated chances are measured by hand.
- **Recommendation:** Measure on request, not on every push: the results vary by a few points.
- **Implementation:** A workflow started by hand that runs `levels.js` and `calibrate.js` and adds the tables to the run's summary.
- **Affected files:** `.github/workflows/measure.yml` (new)

## Error types

Three kinds are enough. `ProviderError`, `ParseError` and `RetryableError` would have nothing to describe.

| Kind | Example | What happens |
|---|---|---|
| `RuleError` | An illegal or unknown move reaches `apply` | A bug: show the task 3 message |
| `EngineError` | The engine fails in the worker and on the page | Show the task 3 message |
| `SavedDataError` | A damaged save or setting | Drop it, use defaults, carry on |

## Release checklist

A push to `main` publishes the site, so go through this before merging.

- [ ] CI passes: lint, types, tests, build, and the browser check on the built site
- [ ] After a change to the page: played a few turns by keyboard, and looked at it on a narrow screen
- [ ] After a change to the saved format: raised its version, and tried a save from the live site
- [ ] After a change to the card: raised its `version`, `node tools/levels.js 60`, no League hands, and the notice still shows
- [ ] After a change to the engine: `levels.js`, `calibrate.js` and `coach-audit.js` rerun, and the changes to the pinned reads reviewed
- [ ] README figures still true
- [ ] After publishing: opened the live site and made one move

**To roll back:** `git revert` the bad commit and merge it to `main`. The last publish took 33 seconds from start to finish. Check that saves written by the bad version still load; if they don't, players will need **New game**.

## Not recommended

| Idea | Why not |
|---|---|
| Pydantic, pytest, ruff, mypy, bandit | There's no Python here |
| Retries, backoff, circuit breakers | No network calls. The engine gives the same answer every time, so a retry can't help. |
| A schema library | It would be the first runtime dependency, for two small checks |
| Analytics or remote error reporting | Breaks the promise that games stay on the device |
| Service layers, or splitting up small modules | The boundaries are already clear |
| A coverage target | Coverage is already high; the gap is the page itself, which task 6 covers |

## Limits of this review

- Browser tests used Edge on Windows only. Firefox, Safari, phones and screen readers weren't tried.
- The fuzzing used AI players in all four seats, so it covers fewer odd choices than people make.
- No strong human player has checked the coach's advice, as the README says. Reliability isn't the same as being right.

---
name: browser-check
description: Check the TileFirst page in a real browser. Use after changing app.js, panel.js, worker.js, index.html or style.css, or when asked to run, screenshot or confirm the game works.
---

1. Run `node tools/browser-check.js --all --shot local/page.png`, about 15 seconds. It serves the source and plays it in headless Edge or Chrome, and fails on any page error or if the game stops moving. Scenarios: the opening, a win, a call, a new game, a reload, and faults made on purpose. Without `--all` it only plays the opening. `--only name` runs one. Add `--dir dist` after `npm run build` to check the built site.
2. If it fails, fix the cause and run it again.
3. For a change to how something looks, read `local/page.png`.
4. It doesn't cover the voice, joker trades, narrow screens, or browsers other than Edge and Chrome. If the change touches one of those, say it wasn't checked, or add a scenario.

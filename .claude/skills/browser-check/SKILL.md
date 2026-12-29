---
name: browser-check
description: Check the TileFirst page in a real browser. Use after changing app.js, panel.js, worker.js, index.html or style.css, or when asked to run, screenshot or confirm the game works.
---

1. Run `node tools/browser-check.js --shot local/page.png`. It serves the source, opens it in headless Edge or Chrome, plays the Charleston and two discards with the coach on, and fails on any page error or if the game stops moving. Add `--dir dist` after `npm run build` to check the built site.
2. If it fails, fix the cause and run it again.
3. For a change to how something looks, read `local/page.png`.
4. It doesn't cover calls, wins, the end of a game, saved games, the dialogs, or the voice. If the change touches one of those, say it wasn't checked, or extend the script.

# TileFirst Mahjong

Learn American mahjong by playing. Full four-player games against AI players, with
a coach that asks before you move, stops serious mistakes, and explains every decision.

## ▶ [Play TileFirst Mahjong in your browser](https://eputnam77.github.io/TileFirstMahjong/)

![A game in progress, with the coach beside the table](social.png)

> **About the card.** The game uses its own practice card, written for this app. It
> isn't the National Mah Jongg League's card, and this project isn't affiliated with the
> League. The skills carry over; the lines don't. To play in a League game, buy its
> current card.

## What you get

- **A whole game.** The Charleston, a second one if you like, the courtesy trade,
  calling, jokers, joker trades and concealed lines.
- **A coach that thinks with you before you move.** It asks one to three short questions:
  which part of the card fits, how far away you are, what the others are showing. If
  your choice is a serious mistake, it asks you to look again. You can always go ahead.
- **Give me a clue** narrows it to three places to look. **Show best moves** gives the
  answer, and why.
- **What's next?** After each move: your plan, the tiles to watch for, and what to do next.
- **Feedback at once.** A grade and a plain reason for every decision.
- **Memory.** The coach asks more about what you miss, and ends each game with one thing to work on.
- **Five AI levels**, from Seedling to Phoenix. Win and the next game is harder.
- **Keyboard and screen reader play**, and a voice you can turn on.

Everything runs in your browser. There's no account, and your games stay on your device.

## How good is the engine?

Chess has Stockfish and Go has KataGo. We found nothing comparable for American mahjong, so
TileFirst has its own engine. It compares your hand with all 563 exact hands on the
card, then plays out the rest of the wall hundreds of times. It uses only what your seat can see.

Its percentages are estimates, matched to how its own games turned out. No strong human
player has checked its advice.

In self-play, with two seats each, every level won more games than the one below it:

| Level | Against | Share of won games |
|---|---|---|
| Sparrow | Seedling | 85% (270 to 48) |
| Magpie | Sparrow | 69% (263 to 120) |
| Crane | Magpie | 55% (211 to 174) |
| Phoenix | Crane | 61% (239 to 153) |

The margin of error is about 4 to 5 points, so Crane's edge over Magpie is small.

## What's simplified

- No blind passes in the Charleston.
- You're asked about a discard only when calling it could reasonably help.
- Your hand can't be ruled dead.
- No bonus for winning without jokers.

## Run it

Serve this folder with any static web server and open `index.html`. No build is needed.

| Command | Does |
|---|---|
| `npm install` | Gets the tools that build and check the game |
| `npm test` | Runs the tests |
| `npm run lint`, `npm run types` | Check the code |
| `npm run browser -- --all` | Plays the page in headless Edge or Chrome |
| `npm run build` | Builds the site into `dist/` |
| `node tools/levels.js` | Plays the AI levels against each other |
| `node tools/coach-audit.js` | Checks the coach's grades against a deeper read |
| `node tools/calibrate.js` | Checks the win chances against real results |

A push to `main` publishes the site only when the repository variable `PUBLISH_PAGES` is `true`.

## License

[GPL-3.0](LICENSE). The coaching design and some code come from
[GoYomi](https://github.com/KilledByAPixel/GoYomi) © 2026 Frank Force. See
[THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).

// Plays the real page in a headless browser and fails on any page error, or if
// the game stops moving. Needs Edge or Chrome; set BROWSER to its path if it
// isn't found. Each scenario has its own storage, and they run side by side.
// Usage: node tools/browser-check.js [--all] [--only name] [--dir dist] [--shot file.png]
//   --all: also the end of a game, calls, reloads, and faults made on purpose
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';

const option = name => { const at = process.argv.indexOf(name); return at > 0 ? process.argv[at + 1] : null; };
const root = resolve(import.meta.dirname, '..', option('--dir') || '.'), shot = option('--shot'), only = option('--only');
const wait = ms => new Promise(r => setTimeout(r, ms));
const LIMIT = 45000, STUCK = 15000;

// ------------------------------------------------------------------ in the page

// Does the next thing a player would, by clicking, and says what.
function step(done) {
  const { game, turn, busy, failure } = window.tileFirst, click = s => { const el = document.querySelector(s); if (!el) return null; el.click(); return s; };
  if (game.phase === 'over' || done.discards >= (done.want || 2)) return 'done';
  if (busy || failure) return null;
  if (game.phase === 'vote') return click('[data-do="no"]');
  if (turn.stage === 'choosing' && !done.clue) return click('#trainerBody [data-act="clue"]');
  if (turn.stage === 'choosing' && done.clue && !done.best) return click('#trainerBody [data-act="best"]');
  if (['asking', 'after'].includes(turn.stage)) return click('#trainerBody [data-act="skip"]');
  if (turn.stage === 'challenged') return click('#trainerBody [data-act="insist"]');
  if (turn.stage !== 'choosing') return null;
  if (!done.next && document.querySelector('#feedback [data-act="next"]')) return click('#feedback [data-act="next"]');
  if (game.phase === 'pass') return click('[data-do="give"]:not(:disabled)') || click('#rack button[aria-pressed="false"]:not([aria-label^="Joker"])');
  if (game.phase === 'courtesy') return click('[data-do="give"]');
  if (game.phase === 'call') return click('[data-do="skip"]');
  return click('#rack button:not([aria-label^="Joker"])') && 'discard';
}
// The same tiles every time, and no pauses for show.
const ALWAYS = 'crypto.getRandomValues = a => a.fill(7); Math.random = () => 0.5;';
const settings = (over = {}) => `if (!localStorage.getItem("tileFirst.settings.v1")) localStorage.setItem("tileFirst.settings.v1", ${JSON.stringify(JSON.stringify({ pace: 0, ...over }))});`;
const savedGame = text => `if (!localStorage.getItem("tileFirst.game.v1")) localStorage.setItem("tileFirst.game.v1", ${JSON.stringify(text)});`;

// ------------------------------------------------------------------ what's tried

const DEN = [31, 31, 31, 31, 32, 32, 32, 33, 33, 33, 34, 34, 34];
const visible = id => `!document.getElementById("${id}").hidden`;
const press = selector => `document.querySelector(${JSON.stringify(selector)}).click()`;
const setGame = over => `tileFirst.session.set({ ...tileFirst.game, exposures: [[], [], [], []], ...${JSON.stringify(over)} })`;
const others = '#trainerBody [data-act="skip"], #trainerBody [data-act="insist"]';

// before: runs ahead of the page's own code. expect: errors that should be seen.
const SCENARIOS = {
  // The slowest, so it goes first: the engine waits ten seconds before giving up on the worker.
  silentWorker: { before: `${settings()} window.Worker = class { postMessage() {} terminate() {} };`, go: p => p.play() },
  opening: { always: true, before: settings(), async go(p) {
    const done = await p.play();
    for (const k of ['clue', 'best', 'next']) if (!done[k]) p.problem(`Never got to try "${k}".`);
    await p.until('document.getElementById("announcer").textContent.trim()', 'an announcement for screen readers');
    if (shot) writeFileSync(shot, Buffer.from((await p.send('Page.captureScreenshot')).data, 'base64'));
  } },
  reload: { before: settings(), async go(p) {
    await p.play();
    await p.until('!tileFirst.busy && tileFirst.analysis', 'a decision to come back to');
    const what = 'JSON.stringify([tileFirst.session.gameId, tileFirst.game, tileFirst.session.feedback.length])', was = await p.run(what);
    await p.load();
    if (await p.run(what) !== was) p.problem('The game wasn\'t the same after a reload.');
    await p.play({ clue: true, best: true, next: true, want: 1 });
  } },
  win: { before: settings(), async go(p) {
    await p.run(setGame({ phase: 'discard', turn: 0, drawn: null, hands: [[...DEN, 33].sort((a, b) => a - b), DEN, DEN, DEN] }));
    await p.run(press('#btnMahjong'));
    await p.until(`${visible('result')} && /You win/.test(document.getElementById("result").textContent)`, 'the result');
    await p.run(press('[data-do="again"]'));
    await p.until('tileFirst.game.phase === "pass"', 'the next game');
    await p.play({ clue: true, best: true, next: true, want: 1 });
  } },
  call: { before: settings({ guide: 'stop' }), async go(p) {
    await p.run(setGame({ phase: 'call', last: { tile: 27, seat: 3 }, hands: [[27, 27, 27, 30, 30, 30, 0, 0, 0, 9, 9, 1, 2], [], [], []].map((h, i) => i ? DEN : h) }));
    await p.until('tileFirst.analysis && document.querySelector("[data-do=e4]")', 'the offer to call');
    await p.run(press('[data-do="e4"]'));
    await p.until(`(document.querySelector(${JSON.stringify(others)}) || { click() {} }).click(), tileFirst.game.exposures[0].length === 1`, 'the group on the table');
  } },
  newGame: { before: settings(), async go(p) {
    await p.run(press('#btnNew'));
    await p.run('document.querySelector("#levelList input[value=\\"3\\"]").checked = true');
    await p.run(press('#newGame button[value="ok"]'));
    await p.until('tileFirst.settings.level === 3 && document.getElementById("optLevel").selectedOptions[0].text.includes("Crane")', 'a game at the level chosen');
    await p.run('{ const el = document.getElementById("optLevel"); el.value = "4"; el.dispatchEvent(new Event("change")); }');
    await p.run(press('#btnTheme'));
    const theme = await p.run('document.documentElement.dataset.theme');
    if (!theme) p.problem('The light and dark button did nothing.');
    await p.load();
    await p.until(`document.getElementById("optLevel").value === "4" && document.documentElement.dataset.theme === "${theme}"`, 'the strength and the colors to be remembered');
  } },
  failingWorker: { before: `${settings()} window.Worker = class { postMessage() { setTimeout(() => this.onerror(), 5); } };`, go: p => p.play() },
  blockedStorage: { before: 'Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } });', async go(p) {
    await p.until('/isn\'t saving/.test(document.getElementById("message").textContent)', 'the warning that nothing is saved');
    await p.run('tileFirst.settings.pace = 0');
    await p.play();
  } },
  damagedSave: { before: settings() + savedGame('{"game":{"v":1,"phase":"nonsense"},"gameId":"x","feedback":[],"points":[]}'), async go(p) {
    await p.until('/couldn\'t be opened/.test(document.getElementById("message").textContent)', 'word that the saved game was dropped');
    await p.play();
  } },
  damagedSettings: { before: 'localStorage.setItem("tileFirst.settings.v1", \'{"pace":0,"folds":null,"guide":"bogus","level":99}\');', go: p => p.play() },
  recovery: { before: settings(), expect: /There's no "\w+" action|made up/, async go(p) {
    const trouble = visible('trouble');
    await p.play({ clue: true, best: true, next: true, want: 1 });
    await p.run('tileFirst.session.fail(new Error("made up"))');
    await p.until(trouble, 'the message');
    await p.run(press('#btnReport'));
    await p.until('document.getElementById("report").value.includes("made up") || document.getElementById("btnReport").textContent === "Copied"', 'the report');
    await p.run(press('#btnRetry'));
    await p.until(`!(${trouble})`, 'trying again');
    await p.play({ clue: true, best: true, next: true, want: 1 });
    // A real failure in the game's own loop, and an error in a button.
    await p.run(setGame({ phase: 'nonsense', turn: 1, seq: 500 }));
    await p.until(trouble, 'the message after a broken game');
    await p.run(press('#btnTroubleUndo'));
    await p.until(`!(${trouble}) && tileFirst.game.phase !== "nonsense"`, 'taking back');
    await p.run('setTimeout(() => { throw new Error("made up"); }), 0');
    await p.until(trouble, 'the message after a stray error');
    await p.run(press('#btnTroubleNew'));
    await p.until(`!(${trouble}) && tileFirst.game.phase === "pass"`, 'a new game');
    await p.play({ clue: true, best: true, next: true, want: 1 });
  } },
};

// ------------------------------------------------------------------ the browser

const browser = [process.env.BROWSER, ...['C:/Program Files (x86)', 'C:/Program Files'].flatMap(p => [`${p}/Microsoft/Edge/Application/msedge.exe`, `${p}/Google/Chrome/Application/chrome.exe`]),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/microsoft-edge'].find(p => p && existsSync(p));
if (!browser) throw new Error('No Edge or Chrome found. Set BROWSER to its path.');
const names = Object.keys(SCENARIOS).filter(n => only ? n === only : SCENARIOS[n].always || process.argv.includes('--all'));
if (!names.length) throw new Error(`No scenario called ${only}. There are: ${Object.keys(SCENARIOS).join(', ')}.`);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = createServer((req, res) => {
  const path = resolve(root, `.${decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html')}`);
  if (!path.startsWith(root + sep) || !existsSync(path)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'text/plain' }).end(readFileSync(path));
});
await new Promise(r => server.listen(0, '127.0.0.1', () => r()));
const url = `http://127.0.0.1:${server.address().port}/`;

const profile = mkdtempSync(join(tmpdir(), 'tilefirst-browser-')), started = Date.now();
const child = spawn(browser, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--disable-extensions', '--window-size=1280,900',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  // A CI runner may not allow the browser's sandbox. It only opens our own page there.
  ...(process.env.CI ? ['--no-sandbox', '--disable-dev-shm-usage'] : []), 'about:blank'], { stdio: 'ignore' });
let socket;
const waiting = new Map(), listeners = new Map();
let id = 0;
const send = (method, params = {}, sessionId = undefined) => new Promise((ok, no) => { waiting.set(++id, { ok, no }); socket.send(JSON.stringify({ id, method, params, sessionId })); });

async function open(name) {
  const { before, go, expect } = SCENARIOS[name], errors = [], began = Date.now();
  const { browserContextId } = await send('Target.createBrowserContext'), { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }), tell = (method, params) => send(method, params, sessionId);
  const problem = text => { if (!expect || !expect.test(text)) errors.push(text); };
  listeners.set(sessionId, ({ method, params: p }) => {
    if (method === 'Runtime.exceptionThrown') problem(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
    else if (method === 'Runtime.consoleAPICalled' && p.type === 'error') problem(p.args.map(a => a.value ?? a.description).join(' '));
    else if (method === 'Log.entryAdded' && p.entry.level === 'error') problem(`${p.entry.text} ${p.entry.url || ''}`);
  });
  const run = async expression => { const r = await tell('Runtime.evaluate', { expression, returnByValue: true }); if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.exception?.description || r.exceptionDetails.text} in ${expression.slice(0, 200)}`); return r.result.value; };
  const state = () => run('window.tileFirst ? JSON.stringify({ phase: tileFirst.game.phase, stage: tileFirst.turn.stage, busy: tileFirst.busy, failure: String(tileFirst.failure) }) : "the page never started"');
  const until = async (expression, what) => {
    for (const from = Date.now(); !errors.length; await wait(20)) {
      if (await run(expression)) return;
      if (Date.now() - from > STUCK) { errors.push(`Never saw ${what}. State: ${await state()}`); return; }
    }
  };
  const load = async () => { await tell('Page.navigate', { url }); await until('document.readyState === "complete" && !!window.tileFirst', 'the page start'); };
  const play = async (done = {}) => {
    const seen = [];
    let moved = Date.now();
    done.discards = 0;
    while (!errors.length) {
      const did = await run(`(${step})(${JSON.stringify(done)})`);
      if (did === 'done') break;
      if (did) {
        seen.push(did); moved = Date.now();
        if (did === 'discard') done.discards++;
        for (const k of ['clue', 'best', 'next']) if (did.includes(`"${k}"`)) done[k] = true;
      }
      if (Date.now() - moved > STUCK || Date.now() - began > LIMIT) errors.push(`The game stopped moving. Last steps: ${seen.slice(-5).join(', ') || 'none'}. State: ${await state()}`);
      await wait(20);
    }
    return done;
  };
  try {
    await Promise.all(['Runtime', 'Log', 'Page'].map(d => tell(`${d}.enable`)));
    await tell('Page.addScriptToEvaluateOnNewDocument', { source: `if (location.protocol === "http:") { ${ALWAYS} ${before} }` });
    await load();
    if (!errors.length) await go({ run, until, load, play, send: tell, problem: text => errors.push(text) });
  } catch (error) { errors.push(String(error.message)); }
  return { name, errors: [...new Set(errors)], seconds: ((Date.now() - began) / 1000).toFixed(1) };
}

try {
  const portFile = join(profile, 'DevToolsActivePort');
  while (!existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n')) { if (Date.now() - started > 15000) throw new Error('The browser didn\'t start.'); await wait(50); }
  const [port, path] = readFileSync(portFile, 'utf8').split('\n');
  socket = new WebSocket(`ws://127.0.0.1:${port}${path.trim()}`);
  await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = () => no(new Error('The browser can\'t be reached.')); });
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (!m.id) { listeners.get(m.sessionId)?.(m); return; }
    const { ok, no } = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.error) no(new Error(m.error.message)); else ok(m.result);
  };
  // A few at a time, so a small machine isn't swamped.
  const queue = [...names], results = [];
  await Promise.all([1, 2, 3, 4].map(async () => { while (queue.length) results.push(await open(queue.shift())); }));
  for (const r of results) console.log(`${r.errors.length ? 'FAILED' : 'passed'}  ${r.name} (${r.seconds} s)${r.errors.map(e => `\n  ${e}`).join('')}`);
  const failed = results.filter(r => r.errors.length).length;
  console.log(failed ? `Browser check failed: ${failed} of ${results.length}.` : `Browser check passed: ${results.length} of ${results.length}, no page errors.`);
  if (failed) process.exitCode = 1;
  await Promise.race([send('Browser.close').catch(() => {}), wait(1000)]);
} finally {
  socket?.close();
  server.close();
  if (child.exitCode === null) await Promise.race([new Promise(r => child.once('exit', r)), wait(3000)]);
  child.kill();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* the browser still holds it; it's in the temp folder */ }
}

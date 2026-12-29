// Plays the opening of a game on the real page, in a headless browser, and
// fails on any page error or if the game stops moving. Needs Edge or Chrome;
// set BROWSER to its path if it isn't found.
// Usage: node tools/browser-check.js [--dir dist] [--shot file.png]
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';

const option = name => { const at = process.argv.indexOf(name); return at > 0 ? process.argv[at + 1] : null; };
const root = resolve(import.meta.dirname, '..', option('--dir') || '.'), shot = option('--shot');
const wait = ms => new Promise(r => setTimeout(r, ms));
const LIMIT = 45000;

const browser = [process.env.BROWSER, ...['C:/Program Files (x86)', 'C:/Program Files'].flatMap(p => [`${p}/Microsoft/Edge/Application/msedge.exe`, `${p}/Google/Chrome/Application/chrome.exe`]),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/microsoft-edge'].find(p => p && existsSync(p));
if (!browser) throw new Error('No Edge or Chrome found. Set BROWSER to its path.');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = createServer((req, res) => {
  const path = resolve(root, `.${decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html')}`);
  if (!path.startsWith(root + sep) || !existsSync(path)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'text/plain' }).end(readFileSync(path));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));

// Runs in the page: does the next thing a player would, by clicking, and says what.
function step(done) {
  const { game, turn, busy } = window.tileFirst, click = s => { const el = document.querySelector(s); if (!el) return null; el.click(); return s; };
  if (game.phase === 'over' || done.discards >= 2) return 'done';
  if (busy) return null;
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

const profile = mkdtempSync(join(tmpdir(), 'tilefirst-browser-')), errors = [], started = Date.now();
const child = spawn(browser, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--disable-extensions', '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });
let socket;
try {
  const portFile = join(profile, 'DevToolsActivePort');
  while (!existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n')) { if (Date.now() - started > 15000) throw new Error('The browser didn\'t start.'); await wait(50); }
  const port = readFileSync(portFile, 'utf8').split('\n')[0], pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  socket = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl);
  await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = no; });
  const waiting = new Map();
  let id = 0;
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data), p = m.params;
    if (m.id) { const { ok, no } = waiting.get(m.id); waiting.delete(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
    else if (m.method === 'Runtime.consoleAPICalled' && p.type === 'error') errors.push(p.args.map(a => a.value ?? a.description).join(' '));
    else if (m.method === 'Log.entryAdded' && p.entry.level === 'error') errors.push(`${p.entry.text} ${p.entry.url || ''}`);
  };
  const send = (method, params = {}) => new Promise((ok, no) => { waiting.set(++id, { ok, no }); socket.send(JSON.stringify({ id, method, params })); });
  const run = async expression => { const r = await send('Runtime.evaluate', { expression, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };

  await Promise.all(['Runtime', 'Log', 'Page'].map(d => send(`${d}.enable`)));
  // The same tiles every time, and no pauses for show.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: 'crypto.getRandomValues = a => a.fill(7); Math.random = () => 0.5; localStorage.setItem("tileFirst.settings.v1", JSON.stringify({ pace: 0 }));' });
  await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });

  const done = { discards: 0 }, seen = [];
  let moved = Date.now();
  while (!errors.length) {
    const did = await run(`window.tileFirst && document.readyState === 'complete' ? (${step})(${JSON.stringify(done)}) : null`);
    if (did === 'done') break;
    if (did) {
      seen.push(did); moved = Date.now();
      if (did === 'discard') done.discards++;
      for (const k of ['clue', 'best', 'next']) if (did.includes(`"${k}"`)) done[k] = true;
    }
    if (Date.now() - moved > 15000 || Date.now() - started > LIMIT) { errors.push(`The game stopped moving. Last steps: ${seen.slice(-5).join(', ') || 'none'}. State: ${await run('window.tileFirst ? JSON.stringify({ phase: tileFirst.game.phase, stage: tileFirst.turn.stage, busy: tileFirst.busy }) : "the page never started"')}`); break; }
    await wait(20);
  }
  if (!errors.length) {
    for (const k of ['clue', 'best', 'next']) if (!done[k]) errors.push(`Never got to try "${k}".`);
    // The region is emptied for a moment before each announcement, so look more than once.
    const heard = () => run('document.getElementById("announcer").textContent.trim()');
    let text = await heard();
    for (const until = Date.now() + 1000; !text && Date.now() < until; text = await heard()) await wait(20);
    if (!text) errors.push('Nothing was announced for screen readers.');
  }
  if (shot) writeFileSync(shot, Buffer.from((await send('Page.captureScreenshot')).data, 'base64'));
  if (errors.length) { console.error(`Browser check failed:\n${[...new Set(errors)].join('\n')}`); process.exitCode = 1; }
  else console.log(`Browser check passed: ${seen.length} steps, ${done.discards} discards, no page errors, ${((Date.now() - started) / 1000).toFixed(1)} s.`);
  await send('Browser.close').catch(() => {});
} finally {
  socket?.close();
  server.close();
  if (child.exitCode === null) await Promise.race([new Promise(r => child.once('exit', r)), wait(3000)]);
  child.kill();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* the browser still holds it; it's in the temp folder */ }
}

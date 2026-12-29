// Runs the tests for Claude, quiet when they pass; exit 2 hands failures over.
// PostToolUse: after an Edit or Write to code. Stop: at the end of a turn, if
// code has uncommitted changes, however they were made (the shell skips the
// first hook). It sends Claude back once at most.
import { execFile, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..'), input = JSON.parse(readFileSync(0, 'utf8')), stopping = input.hook_event_name === 'Stop';
const CODE = ['src', 'test', 'tools', 'index.html', 'style.css', 'package.json'];

if (stopping) {
  if (input.stop_hook_active) process.exit(0);
  const git = spawnSync('git', ['status', '--porcelain', '--', ...CODE], { cwd: root, encoding: 'utf8' });
  if (git.status === 0 && !git.stdout.trim()) process.exit(0);
} else {
  const file = input.tool_input?.file_path;
  if (!file || !CODE.includes(relative(root, resolve(root, file)).split(/[\\/]/)[0])) process.exit(0);
}

const js = dir => readdirSync(resolve(root, dir)).filter(f => f.endsWith('.js')).map(f => `${dir}/${f}`);
const node = (...args) => new Promise(done => execFile(process.execPath, args, { cwd: root, timeout: 50000, maxBuffer: 2 ** 26 }, (error, out, err) => done(error ? `${out}${err}` || error.message : '')));
// The tests don't load every tool, so those are checked for syntax too.
const failed = (await Promise.all([node('--test', '--test-reporter=dot', ...js('test').filter(f => f.endsWith('.test.js'))), ...js('tools').map(f => node('--check', f))])).filter(Boolean);
if (!failed.length) process.exit(0);
console.error(`${stopping ? 'The tests fail with the changes in the working tree. Fix them, or tell the user what still fails and why.' : 'The tests fail after this edit. If you\'re partway through a change, carry on; they must pass at the end.'}\n${failed.join('\n').slice(-6000)}`);
process.exitCode = 2;

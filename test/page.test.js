import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), page = readFileSync(join(root, 'index.html'), 'utf8');

test('every element the code asks for is on the page', () => {
  const app = readFileSync(join(root, 'src/app.js'), 'utf8');
  for (const [, id] of app.matchAll(/(?:\$|bind)\('([\w-]+)'/g)) assert.ok(page.includes(`id="${id}"`), id);
});
test('the page says the card isn\'t the League\'s', () => assert.match(page, /isn't the National Mah Jongg League's card/));
test('the build is complete and uses relative links', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tilefirst-')), out = join(dir, 'site');
  try {
    execFileSync(process.execPath, [join(root, 'tools/build.js'), '--out', out]);
    const html = readFileSync(join(out, 'index.html'), 'utf8'), files = readdirSync(out);
    for (const [, url] of html.matchAll(/(?:src|href)="([^"#]+)"/g)) { if (/^https:/.test(url)) continue; assert.ok(!url.startsWith('/')); assert.ok(files.includes(url), url); }
    const app = readFileSync(join(out, files.find(f => f.startsWith('app.'))), 'utf8');
    assert.ok(app.includes(files.find(f => f.startsWith('worker.'))));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARD } from '../src/card-data.js';
import { TILES, SECTION_TILES, galleryHtml, tileAbout } from '../src/panel.js';
import { TYPES, tileName, suitOf } from '../src/tiles.js';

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
test('the picture guide shows every kind of tile and every section of the card', () => {
  const shown = new Set(TILES.flatMap(([, tiles]) => tiles.map(t => suitOf(t) < 0 ? t : `suit ${suitOf(t)}`)));
  for (let t = 0; t < TYPES; t++) { assert.ok(shown.has(suitOf(t) < 0 ? t : `suit ${suitOf(t)}`), tileName(t)); assert.ok(tileAbout(t).startsWith(`${tileName(t)}. `)); }
  assert.deepEqual(Object.keys(SECTION_TILES), CARD.sections.map(s => s.id));
  for (const s of CARD.sections) assert.ok(galleryHtml().includes(`<dt>${s.name}</dt><dd>${s.about}</dd>`), s.name);
});

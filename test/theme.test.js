import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isDark } from '../src/theme.js';

test('the button overrides the computer\'s light or dark setting, both ways', () => {
  assert.deepEqual([['auto', true], ['auto', false], ['light', true], ['dark', false]].map(([t, c]) => isDark(t, c)), [true, false, false, true]);
});
test('dark is the same colors however it was turned on', () => {
  const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
  const colors = start => css.slice(css.indexOf(start) + start.length).split('}')[0].split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const auto = colors(':root:not([data-theme="light"]) {');
  assert.ok(auto.length > 8);
  assert.deepEqual(auto, colors(':root[data-theme="dark"] {'));
});

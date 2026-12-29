import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reads } from '../tools/update-reads.js';

test('the engine reads the fixed positions as before', () => {
  const kept = JSON.parse(readFileSync(new URL('./fixtures/reads.json', import.meta.url), 'utf8')), now = reads(), hint = 'If you meant to change the engine, run tools/update-reads.js and check the difference.';
  assert.deepEqual(Object.keys(now), Object.keys(kept), hint);
  for (const [name, was] of Object.entries(kept)) {
    assert.deepEqual([now[name].best, now[name].line], [was.best, was.line], `${name}. ${hint}`);
    assert.ok(Math.abs(now[name].chance - was.chance) <= 0.002, `${name}: ${now[name].chance}, was ${was.chance}. ${hint}`);
  }
});

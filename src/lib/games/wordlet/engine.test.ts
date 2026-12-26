// Run with: node --test src/lib/games/wordlet/engine.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ignoredHint } from './engine.ts';

test('Hard makes you use what you know', () => {
  // CRANE against CLEAR: C is placed; R, A and E are in the word.
  assert.match(ignoredHint('BREAD', ['CRANE'], 'CLEAR')!, /Letter 1/);
  assert.match(ignoredHint('CLOTH', ['CRANE'], 'CLEAR')!, /has to use R/);
  assert.equal(ignoredHint('CLEAR', ['CRANE'], 'CLEAR'), null);
  assert.equal(ignoredHint('CRANE', [], 'CLEAR'), null);
});

test('a letter proved twice is needed twice', () => {
  assert.match(ignoredHint('STEAL', ['GEESE'], 'ELDER')!, /2 × E/);
  assert.equal(ignoredHint('ELDER', ['GEESE'], 'ELDER'), null);
});

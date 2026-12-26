// Run with: node --test src/lib/games/route-the-robots/presets.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS } from './presets.ts';

test('every level has more than one puzzle, and harder ones have more robots', () => {
  for (const [level, n] of [['easy', 2], ['medium', 4], ['hard', 6]] as const) {
    const counts = PRESETS.filter((p) => p.level === level).map((p) => p.robots.length);
    assert.ok(counts.length > 1);
    assert.deepEqual(new Set(counts), new Set([n]), level);
  }
});

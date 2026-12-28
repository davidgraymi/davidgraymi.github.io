// Run with: node --test src/lib/games/reaction/rival.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rival } from './rival.ts';

const rng = (seed: number) => () => (((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) / 2 ** 24);

test('reacts about as fast as a person, and is sometimes fooled by blue', () => {
  const rand = rng(1);
  const r = new Rival();
  const times: number[] = [];
  let early = 0;
  let fooled = 0;
  for (let i = 0; i < 2000; i++) {
    r.reset();
    if (r.watch('nothing', 2500, rand) !== null) early++;
    r.reset();
    if (r.watch('blue', 700, rand) !== null) fooled++;
    r.reset();
    // A frame at a time, as the page does it.
    for (let t = 0; ; t += 16) {
      const at = r.watch('amber', 16, rand);
      if (at === null) continue;
      times.push(t + at);
      break;
    }
  }
  const median = times.sort((a, b) => a - b)[1000];
  assert.ok(median > 150 && median < 260, `median ${median} ms`);
  assert.ok(early < 60, `${early} early`);
  assert.ok(fooled > 100 && fooled < 700, `${fooled} fooled`);
});

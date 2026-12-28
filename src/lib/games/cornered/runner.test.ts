// Run with: node --test src/lib/games/cornered/runner.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIVES, STEP, YOUR_SPEED, advance, give, plan, regroup, world, type Level } from './engine.ts';
import { flee } from './runner.ts';

function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

function play(level: Level, seed: number) {
  const w = world(level, rng(seed));
  let lives = LIVES;
  let waited = 0;
  for (let t = 0; t < 180; t += 1 / 60) {
    if (w.asked) give(w, plan(w.walls, w.asked, w.you.to, YOUR_SPEED / w.speed), w.asked);
    const want = flee(w, waited);
    assert.ok(want !== null && !w.walls[w.you.to + STEP[want]], 'steers into a wall');
    const { left } = w;
    const r = advance(w, 1 / 60, want);
    waited = w.left < left ? 0 : waited + 1 / 60;
    if (r === 'won') return true;
    if (r === 'caught') {
      if (!--lives) return false;
      regroup(w);
    }
  }
  assert.fail('neither side won');
}

test('the runner usually gets away on Easy, and the pursuers always have a chance on Hard', () => {
  const wins = (level: Level) => Array.from({ length: 20 }, (_, i) => play(level, i + 1)).filter(Boolean).length;
  const easy = wins('easy');
  const hard = wins('hard');
  assert.ok(easy >= 13, `won ${easy} of 20 on Easy`);
  assert.ok(hard <= 14 && hard < easy, `won ${hard} of 20 on Hard`);
});

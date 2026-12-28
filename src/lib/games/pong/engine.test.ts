// Run with: node --test src/lib/games/pong/engine.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DECIDE_EVERY, H, PARAMS, R, W, argmax, clampPaddle, forward, mirror, moveBot, observe, serve, step } from './engine.ts';
import weights from './weights.json' with { type: 'json' };

const rng = (seed: number) => () => (((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) / 2 ** 24);

/** Share of balls a checkpoint returns against an opponent that never misses. */
function returned(w: number[]) {
  const rand = rng(9);
  let faced = 0;
  let back = 0;
  for (let s = 0; s < 300; s++) {
    const c = serve('right', rand);
    let action = 1;
    let aim = 0;
    faced++;
    for (let t = 0; c.rally < 17; t++) {
      if (t % DECIDE_EVERY === 0) action = argmax(forward(w, observe(c)));
      moveBot(c, action);
      if (c.vx < 0) c.left = clampPaddle(c.y - aim);
      const e = step(c);
      assert.ok(c.y >= R - 1e-9 && c.y <= H - R + 1e-9, 'ball left the court');
      if (e.hit === 'right') {
        back++;
        aim = (rand() - 0.5) * 0.53;
      }
      if (e.hit === 'left') faced++;
      if (e.point) break;
    }
  }
  return back / faced;
}

test('each checkpoint has a full set of weights', () => {
  for (const c of Object.values(weights)) assert.equal(c.w.length, PARAMS);
});

test('more training means more balls returned', () => {
  const r = [weights.untrained, weights.early, weights.later, weights.trained].map((c) => returned(c.w));
  assert.ok(r[0] < r[1] && r[1] < r[2] && r[2] < r[3], r.join(' '));
  assert.ok(r[3] > 0.95, `trained returns ${r[3]}`);
});

test('the ball cannot pass through a paddle at top speed', () => {
  for (let i = 0; i < 200; i++) {
    const c = { ...serve('right', rng(i)), x: W / 2 + i * 0.003, vx: 4.4, vy: 0 };
    c.right = clampPaddle(c.y);
    let e = {} as ReturnType<typeof step>;
    while (!e.hit && !e.point) e = step(c);
    assert.equal(e.hit, 'right');
  }
});

test('the network can play both paddles, and a rally always ends', () => {
  const { w } = weights.trained;
  const rand = rng(4);
  const won = { left: 0, right: 0 };
  for (let s = 0; s < 40; s++) {
    const c = serve(s % 2 ? 'left' : 'right', rand);
    let left = 1;
    let right = 1;
    for (let t = 0; ; t++) {
      assert.ok(t < 120 * 90, 'endless rally');
      if (t % DECIDE_EVERY === 0) {
        right = argmax(forward(w, observe(c)));
        left = argmax(forward(w, observe(mirror(c))));
      }
      moveBot(c, left, 'left');
      moveBot(c, right);
      const e = step(c, Infinity);
      if (e.point) {
        won[e.point]++;
        break;
      }
    }
  }
  assert.ok(Math.min(won.left, won.right) >= 8, JSON.stringify(won));
});

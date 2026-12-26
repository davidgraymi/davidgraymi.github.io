#!/usr/bin/env node
// Trains the Pong policy with evolution strategies (Salimans et al., 2017) and
// saves four checkpoints from the same run, untrained to fully trained.
//
//   node scripts/pong/train.mjs        # about a minute
//
// Reward: +1 for every ball returned, and on the miss that ends a rally, minus
// how far away the paddle was. The opponent never misses and aims at random, so
// the policy sees every speed and angle. Output: src/lib/games/pong/weights.json.
import { writeFile } from 'node:fs/promises';
import { DECIDE_EVERY, H, PADDLE_H, PARAMS, argmax, clampPaddle, forward, moveBot, observe, serve, step } from '../../src/lib/games/pong/engine.ts';

const PAIRS = 32;
const SIGMA = 0.1;
const LR = 0.06;
const SERVES = 10;
const MAX_RALLY = 12;
/** Checkpoint name -> generation it is taken from. */
const CHECKPOINTS = { untrained: 0, early: 12, later: 60, trained: 500 };
const GENERATIONS = 500;

const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

/** Plays `serves` rallies; returns reward and how many balls came at it and went back. */
function evaluate(w, seed, serves) {
  const rand = rng(seed);
  let reward = 0, faced = 0, returned = 0;
  for (let s = 0; s < serves; s++) {
    const c = serve('right', rand);
    c.right = clampPaddle(rand() * H);
    let action = 1, aim = (rand() - 0.5) * 0.9;
    faced++;
    for (let t = 0; t < 120 * 60; t++) {
      if (t % DECIDE_EVERY === 0) action = argmax(forward(w, observe(c)));
      moveBot(c, action);
      if (c.vx < 0) c.left = clampPaddle(c.y - aim * PADDLE_H / 2);
      const e = step(c);
      if (e.hit === 'right') { reward++; returned++; aim = (rand() - 0.5) * 1.9; if (c.rally >= MAX_RALLY * 2) break; }
      if (e.hit === 'left') faced++;
      if (e.point === 'left') { reward -= Math.min(1, Math.abs(c.y - c.right) / H); break; }
      if (e.point === 'right') { faced -= 0; break; }
    }
  }
  return { reward: reward / serves, rate: returned / faced };
}

const rand = rng(1);
let w = Float64Array.from({ length: PARAMS }, () => gauss(rand) * 0.3);
const m = new Float64Array(PARAMS), v = new Float64Array(PARAMS);
const out = {};
for (let g = 0; g <= GENERATIONS; g++) {
  const name = Object.keys(CHECKPOINTS).find((k) => CHECKPOINTS[k] === g);
  if (name) {
    const { rate } = evaluate(w, 987654, 400);
    out[name] = { generation: g, returned: +rate.toFixed(3), w: Array.from(w, (x) => +x.toFixed(4)) };
    console.log(name, g, `returns ${(rate * 100).toFixed(1)}%`);
  }
  if (g === GENERATIONS) break;
  const seed = 1000 + g;
  const noise = [], scores = [];
  for (let p = 0; p < PAIRS; p++) {
    const e = Float64Array.from({ length: PARAMS }, () => gauss(rand));
    noise.push(e);
    for (const s of [1, -1]) scores.push(evaluate(w.map((x, i) => x + s * SIGMA * e[i]), seed, SERVES).reward);
  }
  // Rank-shape the scores so one lucky rally can't dominate an update.
  const order = scores.map((s, i) => [s, i]).sort((a, b) => a[0] - b[0]);
  const u = new Float64Array(scores.length);
  order.forEach(([, i], r) => (u[i] = r / (scores.length - 1) - 0.5));
  const lr = LR * (1 - 0.8 * (g / GENERATIONS));
  for (let i = 0; i < PARAMS; i++) {
    let grad = 0;
    for (let p = 0; p < PAIRS; p++) grad += (u[2 * p] - u[2 * p + 1]) * noise[p][i];
    grad /= PAIRS * 2 * SIGMA;
    m[i] = 0.9 * m[i] + 0.1 * grad;
    v[i] = 0.999 * v[i] + 0.001 * grad * grad;
    w[i] += (lr * m[i]) / (1 - 0.9 ** (g + 1)) / (Math.sqrt(v[i] / (1 - 0.999 ** (g + 1))) + 1e-8);
  }
  if (g % 50 === 0) console.log('gen', g, evaluate(w, 987654, 100));
}
await writeFile(new URL('../../src/lib/games/pong/weights.json', import.meta.url), JSON.stringify(out) + '\n');

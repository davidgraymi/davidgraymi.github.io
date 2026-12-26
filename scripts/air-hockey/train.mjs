#!/usr/bin/env node
// Trains the air hockey policy with evolution strategies (Salimans et al.,
// 2017) in the same physics the browser runs.
//
//   node scripts/air-hockey/train.mjs     # two minutes or so; an optional seed follows
//
// Half of every evaluation is against a scripted chaser, half against earlier
// copies of itself. Reward: goals for minus goals against, plus a little for
// sending the puck back over the line, more if it is quick or on target, and a small cost for leaving it sitting.
// Output: src/lib/games/air-hockey/weights.json
import { writeFile } from 'node:fs/promises';
import { AGENT_SPEED, DECIDE_EVERY, DT, H, PARAMS, W, faceOff, flip, forecast, GOAL_W, moveAgent, moveToward, observe, policy, step } from '../../src/lib/games/air-hockey/engine.ts';

const PAIRS = 32, SIGMA = 0.08, LR = 0.05, GENERATIONS = 600, SECONDS = 14;
// The committed weights are the best of seeds 1-3.
const SEED = Number(process.argv[2] ?? 1);

const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

/** A plain opponent: sit behind the puck, then hit it at a random spot on the far rail. */
function scripted(t, st, rand) {
  const { puck: p, human: h } = t;
  if (rand() < 0.01) st.aim = W * (0.1 + 0.8 * rand());
  if (p.y > H / 2 - 0.02 && p.y < h.y - 0.02) {
    const dx = st.aim - p.x, dy = -p.y, d = Math.hypot(dx, dy);
    const bx = p.x - (dx / d) * 0.13, by = p.y - (dy / d) * 0.13;
    if (Math.hypot(h.x - bx, h.y - by) < 0.04 || st.go > 0) { st.go = st.go > 0 ? st.go - 1 : 30; moveToward(t, 'human', p.x + dx, p.y + dy, st.speed); }
    else moveToward(t, 'human', bx, by, st.speed);
  } else moveToward(t, 'human', W / 2 + (p.x - W / 2) * 0.5, H - 0.17, st.speed);
}

function match(w, foe, seed) {
  const rand = rng(seed);
  let t = faceOff(rand() < 0.5 ? 'agent' : 'human', (rand() - 0.5) * 0.5);
  const st = { aim: W / 2, speed: 1 + rand() * 1.6, go: 0 };
  let gf = 0, ga = 0, r = 0, act = [0, 0], foeAct = [0, 0], idle = 0, touched = false;
  for (let i = 0; i < SECONDS / DT; i++) {
    if (i % DECIDE_EVERY === 0) {
      act = policy(w, observe(t));
      if (foe) foeAct = policy(foe, observe(flip(t)));
    }
    moveAgent(t, act, AGENT_SPEED);
    if (foe) { const f = flip(t); moveAgent(f, foeAct, AGENT_SPEED); const b = flip(f).human; t.human = b; } else scripted(t, st, rand);
    const before = t.puck.y;
    const e = step(t);
    if (e.hit === 'agent') touched = true;
    if (before < H / 2 && t.puck.y >= H / 2 && touched) {
      const aim = forecast(flip(t).puck);
      r += 0.08 + 0.2 * Math.min(2, t.puck.vy) + (aim.t < 1.5 && Math.abs(aim.x - W / 2) < GOAL_W / 2 ? 0.3 : 0);
      touched = false;
    }
    if (t.puck.y < H / 2) { idle += DT; if (idle > 1.2) r -= 0.4 * DT; } else idle = 0;
    if (e.goal) {
      if (e.goal === 'agent') gf++; else ga++;
      t = faceOff(e.goal === 'agent' ? 'human' : 'agent', (rand() - 0.5) * 0.5);
      idle = 0; touched = false;
    }
  }
  return { r: r + gf - ga * 1.2, gf, ga };
}

const rand = rng(SEED);
let w = Float64Array.from({ length: PARAMS }, () => gauss(rand) * 0.2);
const m = new Float64Array(PARAMS), v = new Float64Array(PARAMS);
const league = [w.slice()];
const test = (w) => { let gf = 0, ga = 0; for (let s = 0; s < 40; s++) { const e = match(w, null, 5e6 + s); gf += e.gf; ga += e.ga; } return { gf, ga }; };
let best = { d: -Infinity };
for (let g = 0; g <= GENERATIONS; g++) {
  if (g % 25 === 0) {
    const e = test(w);
    console.log('gen', g, `vs script ${e.gf}-${e.ga}`);
    const d = (e.gf + 5) / (e.ga + 5);
    if (d > best.d) best = { d, g, w: w.slice(), ...e };
    if (g) league.push(w.slice());
  }
  if (g === GENERATIONS) break;
  const foe = league[Math.floor(rand() * league.length)];
  const noise = [], scores = [];
  for (let p = 0; p < PAIRS; p++) {
    const e = Float64Array.from({ length: PARAMS }, () => gauss(rand));
    noise.push(e);
    for (const s of [1, -1]) {
      const c = w.map((x, i) => x + s * SIGMA * e[i]);
      scores.push(match(c, null, 9 * g + 1).r + match(c, null, 9 * g + 2).r + match(c, foe, 9 * g + 3).r);
    }
  }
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
}
console.log('best', best.g, best.gf, best.ga);
await writeFile(
  process.argv[3] ?? new URL('../../src/lib/games/air-hockey/weights.json', import.meta.url),
  JSON.stringify({ generation: best.g, goalsFor: best.gf, goalsAgainst: best.ga, w: Array.from(best.w, (x) => +x.toFixed(4)) }) + '\n',
);

#!/usr/bin/env node
// Trains the Snake duel value network with TD(λ).
//
//   node scripts/snake-duel/train.mjs       # a couple of minutes
//
// Training judges moves by the network alone; tests (and the game) also look one
// exchange ahead. Half the games are against itself, half against a greedy
// player. A win is 1, a loss is -1 and eating is worth a little on the way. A
// draw is nearly as bad as a loss: score it 0 and the snakes learn to end every
// round head-on at the food. Going back over the same squares without eating costs
// a little each time, or two copies of the agent circle the food forever, each
// waiting for the other. Output: src/lib/games/snake-duel/weights.json
import { writeFile } from 'node:fs/promises';
import { HID, IN, PARAMS, choose, features, glance, newDuel, spawnFood, step, value, impulse, fairFood, toll, winner, next, opposite, N } from '../../src/lib/games/snake-duel/engine.ts';

const GAMES = 8000, MAX_TICKS = 700, GAMMA = 0.99, LAMBDA = 0.8, FOOD = 0.1, DRAW = -0.6;
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const rand = rng(8);
const w = Float64Array.from({ length: PARAMS }, () => (rand() - 0.5) * 0.4);

function play(pick, r, onEnd, shuffle = false) {
  const g = newDuel();
  if (shuffle) spawnFood(g, r);
  let res = null;
  while (g.ticks < MAX_TICKS && res === null) {
    step(g, [pick[0](g, 0), pick[1](g, 1)], r);
    res = winner(g);
    onEnd?.(g, res);
  }
  return { res, g }; // null: still going at the tick limit
}

/** Baseline: safest-looking step toward the food, with no idea of space. */
const greedy = (g, me) => {
  const s = g.snakes[me];
  let best = s.dir, bd = Infinity;
  for (const d of [0, 1, 2, 3]) {
    if (!features(g, me, d)) continue;
    const c = next(s.body[0], d);
    const dist = Math.abs((c % N) - (g.food % N)) + Math.abs(Math.floor(c / N) - Math.floor(g.food / N));
    if (dist < bd) { bd = dist; best = d; }
  }
  return best;
};
function test(games = 200) {
  const r = rng(42);
  let win = 0, loss = 0, eaten = 0, ticks = 0;
  for (let i = 0; i < games; i++) {
    const { res, g } = play([greedy, (g, me) => choose(w, g, me).dir], r);
    if (res === 1) win++; else if (res === 0) loss++;
    eaten += g.snakes[1].eaten; ticks += g.ticks;
  }
  return { win: win / games, loss: loss / games, eaten: eaten / games, ticks: ticks / games };
}

/** The share of games against itself that never finish, with and without looking ahead. */
function stuck(games = 60) {
  return [choose, impulse].map((f) => {
    const r = rng(43);
    let n = 0;
    for (let i = 0; i < games; i++) {
      const g = newDuel();
      fairFood(g, r);
      while (winner(g) === null && g.ticks < 1500) step(g, [f(w, g, 0).dir, f(w, g, 1).dir], r);
      if (winner(g) === null) n++;
    }
    return n / games;
  });
}

const traces = [new Float64Array(PARAMS), new Float64Array(PARAMS)];
const h = new Array(HID);
/** Decay the trace, then add dV/dw at x. */
function accumulate(e, x) {
  const v = value(w, x, h);
  const dv = 1 - v * v;
  for (let i = 0; i < PARAMS; i++) e[i] *= GAMMA * LAMBDA;
  const base = HID * (IN + 1);
  for (let j = 0, k = 0; j < HID; j++) {
    const back = dv * w[base + j] * (1 - h[j] * h[j]);
    for (let i = 0; i < IN; i++) e[k++] += back * x[i];
    e[k++] += back;
    e[base + j] += dv * h[j];
  }
  e[PARAMS - 1] += dv;
}

let best = { score: -Infinity };
for (let n = 0; n <= GAMES; n++) {
  if (n % 1000 === 0) {
    const t = test(), [ahead, alone] = stuck();
    Object.assign(t, { ahead, alone });
    console.log(n, JSON.stringify(t));
    const score = t.win - t.loss - ahead - alone;
    if (score > best.score) best = { score, games: n, ...t, w: Array.from(w, (x) => +x.toFixed(4)) };
  }
  const lr = 0.003 * (1 - 0.9 * (n / GAMES)), eps = 0.08 * (1 - n / GAMES);
  traces.forEach((e) => e.fill(0));
  const prev = [null, null], eaten = [0, 0];
  const pick = (g, me) => {
    const v = glance(w, g, me);
    let dir = v.reduce((b, x, i) => (x !== null && (b < 0 || x > v[b]) ? i : b), -1);
    if (dir < 0) dir = g.snakes[me].dir;
    if (rand() < eps) { const ok = [0, 1, 2, 3].filter((d) => features(g, me, d)); if (ok.length) dir = ok[Math.floor(rand() * ok.length)]; }
    const x = features(g, me, dir);
    if (x) {
      if (prev[me] !== null) {
        const delta = eaten[me] + GAMMA * value(w, x) - prev[me];
        const e = traces[me];
        for (let i = 0; i < PARAMS; i++) w[i] += lr * delta * e[i];
      }
      accumulate(traces[me], x);
      prev[me] = value(w, x);
      eaten[me] = -toll(x); // paid for on the next move
    }
    return dir;
  };
  let had = [0, 0];
  // Half the games are against the greedy player. Against only itself, it learns
  // to mirror itself. The first food moves around for the same reason.
  const seat = n % 4;
  const { res } = play([seat === 0 ? greedy : pick, seat === 1 ? greedy : pick], rand, (g) => g.snakes.forEach((s, i) => { if (s.eaten > had[i]) { eaten[i] += FOOD; had[i] = s.eaten; } }), true);
  for (const me of [0, 1]) {
    if (prev[me] === null || res === null) continue;
    const z = res === 'draw' ? DRAW : res === me ? 1 : -1;
    for (let i = 0; i < PARAMS; i++) w[i] += lr * (z - prev[me]) * traces[me][i];
  }
}
console.log('best', best.games, best.win, best.loss, 'stuck', best.ahead, best.alone);
await writeFile(new URL('../../src/lib/games/snake-duel/weights.json', import.meta.url), JSON.stringify({ games: best.games, winVsGreedy: best.win, lossVsGreedy: best.loss, stuckVsItself: best.ahead, w: best.w }) + '\n');

#!/usr/bin/env node
// Trains the Reversi pattern evaluation by self-play with TD(0).
//
//   node scripts/reversi/train.mjs [games]      # 150,000 games, a few minutes
//
// Every position looks up 46 board patterns in shared weight tables; after each
// move the tables are nudged toward the value of the position that followed, and
// at the end toward the real disc difference. Output: 8-bit weights in
// public/games/reversi/weights.i8.bin (first 4 bytes: float32 scale).
import { writeFile } from 'node:fs/promises';
import { ACTIVE, PARAMS, active, count, evaluate, moves, other, play, search, start } from '../../src/lib/games/reversi/engine.ts';

const GAMES = Number(process.argv[2] ?? 150000);
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const rand = rng(11);
const w = new Float32Array(PARAMS);

/** One-ply greedy on the evaluation, looking at the board the opponent gets. */
function pick(w, b, p, ms, discs) {
  let best = ms[0], bv = -Infinity;
  for (const m of ms) {
    play(b, m, p);
    const v = -evaluate(w, b, other(p), discs + 1);
    b[m.cell] = 0; for (const c of m.flips) b[c] = other(p);
    if (v > bv) { bv = v; best = m; }
  }
  return best;
}
const on = new Int32Array(ACTIVE);
function learn(b, p, discs, target, lr) {
  const v = evaluate(w, b, p, discs);
  const n = active(b, p, discs, on);
  const g = lr * (target - v) * (1 - v * v);
  for (let i = 0; i < n; i++) w[on[i]] += g;
}

/** Classic positional weights: a fair, widely used baseline. */
const PST = [100, -20, 10, 5, 5, 10, -20, 100, -20, -50, -2, -2, -2, -2, -50, -20, 10, -2, -1, -1, -1, -1, -2, 10, 5, -2, -1, -1, -1, -1, -2, 5];
const pst = (c) => PST[c < 32 ? c : (7 - (c >> 3)) * 8 + (c % 8)];
function baseline(b, p, ms) {
  let best = ms[0], bv = -Infinity;
  for (const m of ms) {
    play(b, m, p);
    let v = -3 * moves(b, other(p)).length;
    for (let c = 0; c < 64; c++) if (b[c]) v += (b[c] === p ? 1 : -1) * pst(c);
    b[m.cell] = 0; for (const c of m.flips) b[c] = other(p);
    if (v > bv) { bv = v; best = m; }
  }
  return best;
}
export function test(weights, games = 300) {
  const r = rng(77);
  let win = 0, margin = 0;
  for (let g = 0; g < games; g++) {
    const b = start(); let p = 1, discs = 4, passed = false; const me = g % 2 ? 1 : 2;
    for (;;) {
      const ms = moves(b, p);
      if (!ms.length) { if (passed) break; passed = true; p = other(p); continue; }
      passed = false;
      const m = discs < 12 ? ms[Math.floor(r() * ms.length)] : p === me ? pick(weights, b, p, ms, discs) : baseline(b, p, ms);
      play(b, m, p); discs++; p = other(p);
    }
    const [d, l] = count(b); const diff = me === 1 ? d - l : l - d;
    win += diff > 0 ? 1 : diff === 0 ? 0.5 : 0; margin += diff;
  }
  return `${(100 * win / games).toFixed(1)}% of games, ${(margin / games).toFixed(1)} discs a game`;
}

for (let g = 0; g < GAMES; g++) {
  if (g % 25000 === 0) console.log(g, 'one move ahead vs positional baseline:', test(w));
  const lr = 0.004 * (1 - 0.9 * (g / GAMES)), eps = 0.06;
  const b = start(); let p = 1, discs = 4, passed = false; const hist = [];
  for (;;) {
    const ms = moves(b, p);
    if (!ms.length) { if (passed) break; passed = true; p = other(p); continue; }
    passed = false;
    hist.push([b.slice(), p, discs]);
    const m = discs < 10 || rand() < eps ? ms[Math.floor(rand() * ms.length)] : pick(w, b, p, ms, discs);
    play(b, m, p); discs++; p = other(p);
  }
  const [d, l] = count(b);
  let next = (d - l) / 64, np = 1; // value of the successor, from np's side
  for (let i = hist.length - 1; i >= 0; i--) {
    const [bb, pp, dd] = hist[i];
    const target = pp === np ? next : -next;
    learn(bb, pp, dd, target, lr);
    // A little of the real result keeps the early tables honest: TD(λ), λ = 0.6.
    next = 0.4 * evaluate(w, bb, pp, dd) + 0.6 * target; np = pp;
  }
}
const max = w.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
// Clip the few outliers so 8 bits go to the weights that matter.
const sorted = Float32Array.from(w, Math.abs).filter((x) => x > 0).sort();
const scale = Math.min(max, sorted[Math.floor(sorted.length * 0.9995)]) / 127;
const q = Int8Array.from(w, (x) => Math.max(-127, Math.min(127, Math.round(x / scale))));
const buf = new Uint8Array(4 + q.length);
new DataView(buf.buffer).setFloat32(0, scale, true);
buf.set(new Uint8Array(q.buffer), 4);
await writeFile(new URL('../../public/games/reversi/weights.i8.bin', import.meta.url), buf);
const dq = Float32Array.from(q, (x) => x * scale);
console.log('final', test(w), '| quantized', test(dq), '| bytes', buf.length);
const t0 = performance.now(); const r = search(dq, start(), 1, { depth: 6, endgame: 10, ms: 3000 }); console.log('depth', r.depth, 'nodes', r.nodes, Math.round(performance.now() - t0), 'ms');

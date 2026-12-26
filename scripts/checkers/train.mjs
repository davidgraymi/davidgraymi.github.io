#!/usr/bin/env node
// Learns the checkers evaluation by self-play with TD(λ).
//
//   node scripts/checkers/train.mjs [games]     # 20,000 games, about a minute
//
// Both sides look one move ahead (and finish every capture) with the current
// weights; each position is then nudged toward what the later ones, and finally
// the result, turned out to be worth. It starts from zeros: nobody tells it that
// a king is worth more than a man. Output: src/lib/games/checkers/weights.json
import { writeFile } from 'node:fs/promises';
import { DRAW_PLIES, PARAMS, apply, evaluate, features, isProgress, moves, other, search, start } from '../../src/lib/games/checkers/engine.ts';

const GAMES = Number(process.argv[2] ?? 20000);
const LAMBDA = 0.8;
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const rand = rng(21);
const w = new Float64Array(PARAMS);

function game(pickers, r, record) {
  let b = start(), p = 1, quiet = 0;
  for (let ply = 0; ; ply++) {
    const legal = moves(b, p);
    if (!legal.length) return other(p);
    if (quiet >= DRAW_PLIES || ply > 240) return 0;
    record?.push([b, p]);
    const m = ply < 6 ? legal[Math.floor(r() * legal.length)] : legal.length === 1 ? legal[0] : pickers[p - 1](b, p, legal);
    quiet = isProgress(b, m) ? 0 : quiet + 1;
    b = apply(b, m); p = other(p);
  }
}
/** Baseline: the same search, scoring a man 1 and a king 1.5 and nothing else. */
const material = new Float64Array(PARAMS).fill(0.1, 0, 32).fill(0.15, 32, 64);
function test(w, depth, games) {
  const r = rng(99); let win = 0, loss = 0;
  const by = (x) => (b, p) => search(x, b, p, { depth, ms: 1e9 }).best;
  for (let g = 0; g < games; g++) {
    const me = (g % 2) + 1;
    const res = game(me === 1 ? [by(w), by(material)] : [by(material), by(w)], r);
    if (res === me) win++; else if (res) loss++;
  }
  return { games, win, loss, draw: games - win - loss };
}

const f = new Float64Array(PARAMS);
for (let g = 0; g < GAMES; g++) {
  if (g % 5000 === 0) console.log(g, 'depth 3 vs material only', JSON.stringify(test(w, 3, 60)));
  const lr = 0.01 * (1 - 0.9 * (g / GAMES)), eps = 0.08;
  const hist = [];
  const pick = (b, p, legal) => {
    if (rand() < eps) return legal[Math.floor(rand() * legal.length)];
    return search(w, b, p, { depth: 1, ms: 1e9 }).best;
  };
  const res = game([pick, pick], rand, hist);
  let target = res === 0 ? 0 : res === 1 ? 1 : -1; // from dark's side
  for (let i = hist.length - 1; i >= 0; i--) {
    const [b, p] = hist[i]; const s = p === 1 ? 1 : -1;
    const v = evaluate(w, b, p); features(b, p, f);
    const k = lr * (s * target - v) * (1 - v * v);
    for (let j = 0; j < PARAMS; j++) w[j] += k * f[j];
    target = LAMBDA * target + (1 - LAMBDA) * s * v;
  }
}
const vs = test(w, 5, 100);
console.log('final depth 5 vs material only', JSON.stringify(vs));
const avg = (a, z) => (w.slice(a, z).reduce((x, y) => x + y, 0) / (z - a)).toFixed(3);
console.log('man', avg(4, 32), 'king', avg(32, 64), 'extras', Array.from(w.slice(64), (x) => x.toFixed(3)).join(' '));
await writeFile(new URL('../../src/lib/games/checkers/weights.json', import.meta.url), JSON.stringify({ games: GAMES, vsMaterial: vs, w: Array.from(w, (x) => +x.toFixed(4)) }) + '\n');

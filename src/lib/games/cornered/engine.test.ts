// Run with: node --test src/lib/games/cornered/engine.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distanceField, neighbours } from '../route-the-robots/solver.ts';
import { CELLS, H, LIVES, STEP, W, YOUR_SPEED, advance, assign, exits, give, maze, plan, regroup, world, type Dir, type Order, type World } from './engine.ts';

function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
const field = (walls: boolean[], c: number) => distanceField({ width: W, height: H, walls, starts: [], goals: [] }, c);
const openCells = (walls: boolean[]) => [...Array(CELLS).keys()].filter((c) => !walls[c]);

test('mazes are connected, mirrored and have no dead ends', () => {
  const r = rng(1);
  for (let i = 0; i < 300; i++) {
    const m = maze(r);
    const open = openCells(m);
    const d = field(m, open[0]);
    for (const c of open) {
      assert.ok(d[c] < Infinity);
      assert.ok(neighbours({ width: W, height: H, walls: m }, c).length > 1, 'dead end');
      assert.equal(m[c - (c % W) + W - 1 - (c % W)], false);
    }
  }
});

test('one pursuer takes you and the rest take different exits', () => {
  const r = rng(2);
  for (let i = 0; i < 200; i++) {
    const m = maze(r);
    const open = openCells(m).sort(() => r() - 0.5);
    const you = open[0];
    const goals = assign(m, open.slice(1, 5), you, 1.7);
    assert.equal(new Set(goals).size, 4);
    assert.ok(goals.includes(you));
    const ways = exits(m, you, 6).map((e) => e.cell);
    assert.ok(goals.every((g) => g === you || ways.includes(g)));
  }
});

test('routes are legal, reach their goals and never collide', () => {
  const r = rng(3);
  let worst = 0;
  for (let i = 0; i < 200; i++) {
    const m = maze(r);
    const open = openCells(m).sort(() => r() - 0.5);
    const t = performance.now();
    const o = plan(m, open.slice(1, 5), open[0], 1.7)!;
    worst = Math.max(worst, performance.now() - t);
    assert.ok(o);
    const at = (h: number, s: number) => o.plan[h][Math.min(s, o.plan[h].length - 1)];
    for (let h = 0; h < 4; h++) assert.equal(at(h, 1e9), o.goals[h]);
    for (let s = 1; s < o.plan[0].length; s++) for (let a = 0; a < 4; a++) {
      const move = at(a, s) - at(a, s - 1);
      assert.ok(!m[at(a, s)] && (move === 0 || STEP.includes(move)));
      for (let b = 0; b < a; b++) {
        assert.notEqual(at(a, s), at(b, s));
        assert.ok(!(at(a, s) === at(b, s - 1) && at(b, s) === at(a, s - 1)), 'swapped');
      }
    }
  }
  console.log(`# slowest plan ${worst.toFixed(0)} ms`);
});

/** Collects the nearest dot it can reach ahead of the pursuers. */
function runner(w: World): Dir | null {
  const here = w.you.to;
  const near = w.hunters.map((h) => field(w.walls, h.to));
  const danger = (c: number) => Math.min(...near.map((f) => f[c])) / w.speed;
  const from = new Map([[here, -1]]);
  const queue: [number, number][] = [[here, 0]];
  let dot = -1;
  let calm = -1;
  let refuge = here;
  for (let i = 0; i < queue.length; i++) {
    const [c, d] = queue[i];
    if (w.dots[c] && dot < 0) dot = c;
    const spare = danger(c) - d / YOUR_SPEED;
    if (spare > calm) [calm, refuge] = [spare, c];
    for (const n of neighbours({ width: W, height: H, walls: w.walls }, c)) {
      if (from.has(n) || (d + 1) / YOUR_SPEED + 0.35 >= danger(n)) continue;
      from.set(n, c);
      queue.push([n, d + 1]);
    }
  }
  let t = dot < 0 ? refuge : dot;
  if (t === here) return null;
  while (from.get(t) !== here) t = from.get(t)!;
  return STEP.indexOf(t - here) as Dir;
}

/** Everyone runs straight at you, the way it would work with no plan. */
function rush(w: World, from: number[]): Order {
  const f = field(w.walls, w.you.to);
  return {
    goals: from.map(() => w.you.to),
    plan: from.map((c) => {
      const route = [c];
      while (f[c] > 0) route.push((c = neighbours({ width: W, height: H, walls: w.walls }, c).find((n) => f[n] < f[c])!));
      return route;
    }),
  };
}

test('a planned team stops a runner more often than a rush does', () => {
  // Whole games with three lives. The first catch comes about as soon either way;
  // the difference is that a rush bunches up behind you and leaves the rest open.
  const escapes = (planned: boolean) => {
    let won = 0;
    for (let g = 0; g < 30; g++) {
      const w = world('medium', rng(5000 + g));
      let lives = LIVES;
      for (let t = 0; t < 120 && lives; t += 1 / 60) {
        if (w.asked) give(w, planned ? plan(w.walls, w.asked, w.you.to, YOUR_SPEED / w.speed, 4) : rush(w, w.asked), w.asked);
        const r = advance(w, 1 / 60, runner(w));
        if (r === 'won') {
          won++;
          break;
        }
        if (r === 'caught' && --lives) regroup(w);
      }
    }
    return won;
  };
  const [p, q] = [escapes(true), escapes(false)];
  console.log(`# the runner won ${p} of 30 against the plan, ${q} of 30 against a rush`);
  assert.ok(p < q, `${p} against ${q}`);
});

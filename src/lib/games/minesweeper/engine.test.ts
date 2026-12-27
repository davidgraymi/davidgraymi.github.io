// Run with: node --test src/lib/games/minesweeper/engine.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HIDDEN, SIZES, blank, deal, deduce, grid, left, name, open, solve, type Size } from './engine.ts';

function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const sizes = Object.keys(SIZES) as Size[];
const GAMES = { easy: 150, medium: 60, hard: 40 };

test('deals the right mines around a clear opening, wherever you start', () => {
  const r = rng(1);
  for (const size of sizes) {
    const g = grid(size);
    const times: number[] = [];
    for (let i = 0; i < GAMES[size]; i++) {
      // Corners first: they have the least to go on.
      const first = i < 4 ? [0, g.w - 1, g.cells - g.w, g.cells - 1][i] : Math.floor(r() * g.cells);
      const t0 = performance.now();
      const d = deal(g, first, r);
      times.push(performance.now() - t0);
      assert.equal(d.mines.reduce((a, b) => a + b, 0), g.mines);
      const seen = blank(g);
      open(g, d.mines, seen, first);
      assert.equal(seen[first], 0);
      assert.equal(solve(g, d).left, 0);
    }
    times.sort((a, b) => a - b);
    console.log(`# ${size}: ${times[times.length >> 1].toFixed(0)} ms a deal, slowest ${times.at(-1)!.toFixed(0)}`);
  }
});

test('every deduction is right, and they finish every board', () => {
  const r = rng(2);
  for (const size of sizes) {
    const g = grid(size);
    const tiers = [0, 0, 0, 0];
    let opens = 0;
    for (let i = 0; i < GAMES[size]; i++) {
      const d = deal(g, Math.floor(r() * g.cells), r);
      const seen = blank(g);
      const known = new Uint8Array(g.cells);
      open(g, d.mines, seen, d.first);
      while (left(g, seen) > 0) {
        const s = deduce(g, seen, known);
        assert.ok(s, 'stuck');
        assert.ok(s.safe.length + s.mines.length > 0);
        for (const c of s.safe) assert.equal(d.mines[c], 0, s.why);
        for (const c of s.mines) assert.equal(d.mines[c], 1, s.why);
        for (const c of s.from) assert.ok(seen[c] > 0);
        s.mines.forEach((c) => (known[c] = 1));
        s.safe.forEach((c) => (opens += Number(open(g, d.mines, seen, c).length > 0)));
        tiers[s.tier]++;
      }
    }
    console.log(`# ${size}: ${(opens / GAMES[size]).toFixed(1)} clicks a board; tiers ${tiers.slice(1)}`);
    assert.ok(tiers[2] > 0 && tiers[3] > 0);
  }
});

test('the solver reads only what is visible', () => {
  // Same visible squares, different mines underneath: same answer.
  const g = grid('easy');
  const seen = blank(g);
  assert.equal(deduce(g, seen, new Uint8Array(g.cells)), null);
  seen[0] = 3;
  const s = deduce(g, seen, new Uint8Array(g.cells))!;
  assert.deepEqual([...s.mines].sort((a, b) => a - b), [1, 9, 10]);
  assert.equal(s.tier, 1);
  assert.equal(seen[1], HIDDEN);
});

test('a wide board stands up on a phone', () => {
  const g = grid('hard', true);
  assert.deepEqual([g.w, g.h, g.mines], [16, 30, 99]);
  assert.equal(name(grid('hard'), 29), 'ad1');
  assert.equal(name(g, 16), 'a2');
});

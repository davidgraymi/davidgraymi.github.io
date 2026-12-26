// Run with: node --test src/lib/games/minesweeper-race/engine.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AROUND, CELLS, HIDDEN, MINES, blank, deal, deduce, left, open } from './engine.ts';

function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

test('deals the right mines around a clear opening', () => {
  const r = rng(1);
  let slow = 0;
  const t = performance.now();
  for (let i = 0; i < 150; i++) {
    const t0 = performance.now();
    const d = deal(r);
    slow = Math.max(slow, performance.now() - t0);
    assert.equal(d.mines.reduce((a, b) => a + b, 0), MINES);
    assert.ok([d.first, ...AROUND[d.first]].every((c) => !d.mines[c]));
    const seen = blank();
    assert.ok(open(d.mines, seen, d.first).length >= 9);
    assert.equal(seen[d.first], 0);
  }
  console.log(`# ${((performance.now() - t) / 150).toFixed(1)} ms a deal, slowest ${slow.toFixed(0)}`);
});

test('every deduction is right, and they finish every board', () => {
  const r = rng(2);
  const tiers = [0, 0, 0, 0];
  let steps = 0;
  let opens = 0;
  for (let g = 0; g < 150; g++) {
    const d = deal(r);
    const seen = blank();
    const known = new Uint8Array(CELLS);
    open(d.mines, seen, d.first);
    while (left(seen) > 0) {
      const s = deduce(seen, known);
      assert.ok(s, 'stuck');
      assert.ok(s.safe.length + s.mines.length > 0);
      for (const c of s.safe) assert.equal(d.mines[c], 0, s.why);
      for (const c of s.mines) assert.equal(d.mines[c], 1, s.why);
      for (const c of s.from) assert.ok(seen[c] > 0);
      s.mines.forEach((c) => (known[c] = 1));
      s.safe.forEach((c) => (opens += Number(open(d.mines, seen, c).length > 0)));
      tiers[s.tier]++;
      steps++;
    }
  }
  console.log(`# ${steps / 150} steps and ${(opens / 150).toFixed(1)} clicks a board; tiers ${tiers.slice(1)}`);
  assert.ok(tiers[2] > 0 && tiers[3] > 0);
});

test('the solver reads only what is visible', () => {
  // Same visible squares, different mines underneath: same answer.
  const seen = blank();
  assert.equal(deduce(seen, new Uint8Array(CELLS)), null);
  seen[0] = 3;
  const s = deduce(seen, new Uint8Array(CELLS))!;
  assert.deepEqual([...s.mines].sort((a, b) => a - b), [1, 9, 10]);
  assert.equal(s.tier, 1);
  assert.equal(seen[1], HIDDEN);
});

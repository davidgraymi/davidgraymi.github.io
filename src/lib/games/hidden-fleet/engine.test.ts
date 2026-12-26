// Run with: node --test src/lib/games/hidden-fleet/engine.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CELLS, FLEET, HIT, MISS, N, SUNK, UNKNOWN, aim, belief, fire, randomFleet, ship, type Level } from './engine.ts';

function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('fleets fit the board without overlapping', () => {
  const r = rng(1);
  for (let i = 0; i < 500; i++) {
    const f = randomFleet(r);
    assert.deepEqual(f.map((s) => s.length), FLEET);
    assert.equal(new Set(f.flat()).size, 12);
  }
  assert.equal(ship(4, 5, 0, false), null);
  assert.deepEqual(ship(3, 7, 5, true), [47, 55, 63]);
});

test('a ship sinks on its last square', () => {
  const seen = new Uint8Array(CELLS);
  const f = [[0, 1]];
  assert.deepEqual(fire(f, seen, 9), { hit: false, sunk: null });
  assert.deepEqual(fire(f, seen, 0), { hit: true, sunk: null });
  assert.deepEqual(fire(f, seen, 1), { hit: true, sunk: [0, 1] });
  assert.deepEqual([seen[0], seen[1], seen[9]], [SUNK, SUNK, MISS]);
});

test('counts one ship exactly', () => {
  const b = belief(new Uint8Array(CELLS), [2]);
  assert.equal(b.layouts, 2 * N * (N - 1));
  near(b.chance[0], 2 / 112);
  near(b.chance[27], 4 / 112);
});

test('the joint count agrees with listing the layouts', () => {
  const r = rng(3);
  for (let g = 0; g < 12; g++) {
    // Only ten squares are still open, so every layout can be written out.
    const f = randomFleet(r).slice(1);
    const seen = new Uint8Array(CELLS).fill(MISS);
    f.flat().forEach((c) => (seen[c] = UNKNOWN));
    for (let i = 0; i < 9; i++) seen[Math.floor(r() * CELLS)] = UNKNOWN;
    seen[f[0][0]] = HIT;
    const lengths = f.map((s) => s.length);
    const seenLayouts = new Map<string, number[]>();
    const lies = (n: number) => [...Array(CELLS).keys()].flatMap((c) => [false, true].map((d) => ship(n, c % N, Math.floor(c / N), d))).filter((s) => !!s && s.every((c) => seen[c] !== MISS) && s.some((c) => seen[c] === UNKNOWN)) as number[][];
    for (const a of lies(lengths[0])) for (const b of lies(lengths[1])) for (const c of lies(lengths[2])) {
      const all = [...a, ...b, ...c];
      if (new Set(all).size !== all.length || !all.includes(f[0][0])) continue;
      seenLayouts.set([a, b].map(String).sort().join('|') + '/' + c, all);
    }
    const b = belief(seen, lengths);
    assert.equal(b.layouts, seenLayouts.size);
    for (let c = 0; c < CELLS; c++) near(b.chance[c], [...seenLayouts.values()].filter((l) => l.includes(c)).length / seenLayouts.size);
  }
});

test('a full count is quick enough for one move', () => {
  const t = performance.now();
  const b = belief(new Uint8Array(CELLS), FLEET);
  const ms = performance.now() - t;
  assert.ok(b.layouts > 1e7, `${b.layouts} layouts`);
  near([...b.chance].reduce((a, x) => a + x, 0), 12);
  assert.ok(ms < 2000, `${ms} ms`);
  console.log(`# ${b.layouts} layouts in ${ms.toFixed(0)} ms`);
});

test('harder levels need fewer shots', () => {
  const mean = (level: Level, games: number) => {
    const r = rng(7);
    let shots = 0;
    for (let g = 0; g < games; g++) {
      const f = randomFleet(r);
      const seen = new Uint8Array(CELLS);
      let afloat = [...FLEET];
      // The first shot is the same every game, so the slow full count is skipped.
      let first = level === 'hard';
      while (afloat.length) {
        const cell = first ? 27 : aim(seen, level === 'hard' ? belief(seen, afloat) : { chance: new Float64Array(CELLS), layouts: 0 }, level, r);
        first = false;
        assert.equal(seen[cell], UNKNOWN);
        const { sunk } = fire(f, seen, cell);
        shots++;
        if (sunk) afloat.splice(afloat.indexOf(sunk.length), 1);
      }
    }
    return shots / games;
  };
  const [e, m, h] = [mean('easy', 400), mean('medium', 400), mean('hard', 25)];
  console.log(`# shots to finish: easy ${e.toFixed(1)}, medium ${m.toFixed(1)}, hard ${h.toFixed(1)}`);
  assert.ok(h < m - 2 && m < e - 2, `${e} ${m} ${h}`);
});

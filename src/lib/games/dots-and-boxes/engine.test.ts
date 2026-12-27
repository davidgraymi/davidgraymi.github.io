// Run with: node --test src/lib/games/dots-and-boxes/engine.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOXES, EDGES, SIDES, TOUCHES, candidates, chains, choose, completes, empty, legal, safe, solver, takeable, type Level, type Lines } from './engine.ts';

function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
/** Everything drawn except the lines listed. */
const except = (...edges: number[]): Lines => {
  const l = new Uint8Array(EDGES).fill(1);
  for (const e of edges) l[e] = 0;
  return l;
};
/** The top row as one closed chain: only the lines between its boxes are open, plus its left end. */
const row = (y: number) => [SIDES[y * 4][3], ...[0, 1, 2, 3].map((x) => SIDES[y * 4 + x][1])];

test('the board is wired up', () => {
  assert.equal(EDGES, 40);
  assert.equal(TOUCHES.flat().length, 4 * BOXES);
  assert.equal(safe(empty()).length, 40);
});

test('finds chains and loops', () => {
  const [c] = chains(except(...row(0)));
  assert.equal(c.boxes.length, 4);
  assert.equal(c.loop, false);
  const ring = chains(except(SIDES[0][1], SIDES[0][2], SIDES[1][2], SIDES[4][1]));
  assert.equal(ring.length, 1);
  assert.equal(ring[0].boxes.length, 4);
  assert.equal(ring[0].loop, true);
});

test('declines the last two boxes to win the next chain', () => {
  // Two chains of four, one just opened: take two, hand back two, take four.
  const l = except(...row(0), ...row(2));
  assert.equal(solver().value(l.slice()), -4);
  l[row(0)[0]] = 1;
  assert.equal(takeable(l), 4);
  for (let i = 0; i < 2; i++) {
    const m = choose(l, 'hard');
    assert.equal(completes(l, m.edge).length, 1);
    l[m.edge] = 1;
  }
  assert.equal(candidates(l).length, 2);
  assert.equal(completes(l, choose(l, 'hard').edge).length, 0);
});

test('the pruned search agrees with trying every move', () => {
  const memo = new Map<string, number>();
  const brute = (l: Lines): number => {
    const k = l.join('');
    if (memo.has(k)) return memo.get(k)!;
    let v = -Infinity;
    for (const e of legal(l)) {
      const won = completes(l, e).length;
      l[e] = 1;
      v = Math.max(v, won ? won + brute(l) : -brute(l));
      l[e] = 0;
    }
    if (v === -Infinity) v = 0;
    memo.set(k, v);
    return v;
  };
  const r = rng(5);
  for (let g = 0; g < 60; g++) {
    const l = empty();
    while (legal(l).length > 13) {
      const s = safe(l);
      const from = s.length && r() < 0.8 ? s : legal(l);
      l[from[Math.floor(r() * from.length)]] = 1;
    }
    assert.equal(solver().value(l), brute(l), l.join(''));
  }
});

function match(a: Level, b: Level, games: number, r: () => number) {
  let wins = 0;
  for (let g = 0; g < games; g++) {
    const l = empty();
    const score = [0, 0];
    let turn = g % 2;
    while (legal(l).length) {
      const { edge } = choose(l, turn === 0 ? a : b, { ms: 40, rng: r });
      assert.equal(l[edge], 0);
      const won = completes(l, edge).length;
      score[turn] += won;
      l[edge] = 1;
      if (!won) turn = 1 - turn;
    }
    assert.equal(score[0] + score[1], BOXES);
    wins += score[0] > score[1] ? 1 : score[0] === score[1] ? 0.5 : 0;
  }
  return wins;
}

test('each level beats the one below', () => {
  const r = rng(9);
  const hm = match('hard', 'medium', 30, r);
  const me = match('medium', 'easy', 60, r);
  assert.ok(hm >= 20, `hard took ${hm} of 30 from medium`);
  assert.ok(me >= 36, `medium took ${me} of 60 from easy`);
});

test('an equal choice is not always the same one', () => {
  const l = empty();
  const seen = new Set<number>();
  for (let i = 0; i < 30; i++) seen.add(choose(l, 'medium').edge);
  assert.ok(seen.size > 5);
});

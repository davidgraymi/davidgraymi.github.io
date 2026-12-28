// Run with: node --test src/lib/games/mine-hunt/engine.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { G, WIN, deal, fresh, odds, pick, pickable, think, type Level } from './engine.ts';
import { HIDDEN } from '../minesweeper/engine.ts';

function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

test('a mine scores and goes again, a number passes the turn', () => {
  const mines = deal(rng(1));
  assert.equal(mines.reduce((a, b) => a + b, 0), G.mines);
  const s = fresh();
  assert.equal(pick(mines, s, mines.indexOf(1)), true);
  assert.equal(pick(mines, s, mines.indexOf(0)), false);
  assert.ok(!pickable(s, mines.indexOf(1)) && !pickable(s, mines.indexOf(0)));
});

test('the odds match how often there really is a mine', () => {
  const r = rng(2);
  const bins = Array.from({ length: 10 }, () => ({ said: 0, was: 0, n: 0 }));
  let estimates = 0;
  let calls = 0;
  let slow = 0;
  for (let g = 0; g < 60; g++) {
    const mines = deal(r);
    const s = fresh();
    for (let k = 0; k < 60; k++) {
      const cells = [...s.seen.keys()].filter((c) => pickable(s, c));
      if (!cells.length) break;
      const t = performance.now();
      const o = odds(s);
      slow = Math.max(slow, performance.now() - t);
      calls++;
      if (!o.draw) estimates++;
      else {
        const sum = cells.reduce((a, c) => a + o.mine[c], 0);
        assert.ok(Math.abs(sum - (G.mines - s.found.reduce((a, b) => a + b, 0))) < 1e-6);
        for (const c of cells) {
          const b = bins[Math.min(9, Math.floor(o.mine[c] * 10))];
          b.said += o.mine[c];
          b.was += mines[c];
          b.n++;
          if (o.mine[c] < 1e-9) assert.equal(mines[c], 0);
          if (o.mine[c] > 1 - 1e-9) assert.equal(mines[c], 1);
        }
        // A drawn board has the right mines and agrees with every number.
        const d = o.draw(r);
        assert.equal(d.reduce((a, b) => a + b, 0), G.mines);
        s.seen.forEach((v, c) => v !== HIDDEN && assert.equal(G.around[c].reduce((n, x) => n + d[x], 0), v));
      }
      pick(mines, s, cells[Math.floor(r() * cells.length)]);
    }
  }
  console.log(`# ${estimates} of ${calls} fell back to an estimate; slowest ${slow.toFixed(0)} ms`);
  for (const b of bins) if (b.n > 300) assert.ok(Math.abs(b.said - b.was) / b.n < 0.06, `said ${b.said / b.n}, was ${b.was / b.n}`);
  assert.ok(estimates < calls * 0.02);
});

function match(a: Level, b: Level, games: number, seed: number) {
  const r = rng(seed);
  let wins = 0;
  let slow = 0;
  for (let g = 0; g < games; g++) {
    const mines = deal(r);
    const s = fresh();
    const score = [0, 0];
    let turn = g % 2;
    while (Math.max(...score) < WIN) {
      const t = performance.now();
      const c = think(s, turn ? b : a, r);
      slow = Math.max(slow, performance.now() - t);
      assert.ok(pickable(s, c));
      if (pick(mines, s, c)) score[turn]++;
      else turn = 1 - turn;
    }
    wins += Number(score[0] === WIN);
  }
  return { wins, slow };
}

test('each level beats the one below', () => {
  const m = match('medium', 'easy', 60, 3);
  const h = match('hard', 'medium', 120, 4);
  console.log(`# medium ${m.wins}/60 against easy; hard ${h.wins}/120 against medium; slowest move ${h.slow.toFixed(0)} ms`);
  assert.ok(m.wins >= 45);
  assert.ok(h.wins > 60);
});

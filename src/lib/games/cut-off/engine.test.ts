// Run with: node --test src/lib/games/cut-off/engine.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CELLS, LEVELS, N, ahead, choose, start, swap as flip, territory, tick, type Dir, type Level, type State } from './engine.ts';

function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

test('walls, lines and head-on meetings all crash', () => {
  const s = start();
  assert.deepEqual(tick(s, 1, 3), [false, false]);
  assert.deepEqual(tick(s, 3, 3), [true, false]);
  const m = start();
  m.head = [100, 102];
  assert.deepEqual(tick(m, 1, 3), [true, true]);
  const e = start();
  e.head = [0, CELLS - 1];
  assert.deepEqual(tick(e, 0, 2), [true, true]);
});

test('territory is even at the start and covers the board', () => {
  const t = territory(start());
  assert.equal(t.you, t.bot);
  assert.equal(t.owner.filter((o) => o > 0).length, CELLS - 2);
});

test('fills a room it has to itself', () => {
  // Bot sealed in a 5 by 4 corner: 19 open squares.
  const s = start();
  s.wall.fill(0);
  for (let y = 0; y < 5; y++) s.wall[y * N + 5] = 1;
  for (let x = 0; x < 6; x++) s.wall[4 * N + x] = 1;
  s.head = [20 * N + 20, 0];
  s.wall[s.head[0]] = 1;
  s.wall[0] = 2;
  s.dir = [1, 1];
  let n = 0;
  for (;; n++) {
    const d = choose(s, { depth: 8, ms: 200 });
    const to = ahead(s.head[1], d);
    if (to < 0 || s.wall[to]) break;
    s.wall[to] = 2;
    s.head[1] = to;
    s.dir[1] = d;
  }
  assert.ok(n >= 18, `lasted ${n} of 19`);
});

function match(a: Level, b: Level, rounds: number) {
  const r = rng(4);
  const score = [0, 0];
  let worst = 0;
  for (let g = 0; g < rounds; g++) {
    const s = start(4 + ((g * 5) % 17));
    for (;;) {
      const time = (st: State, l: Level): Dir => {
        const t = performance.now();
        // A third of its usual time keeps the test short.
        const d = choose(st, { ...LEVELS[l], ms: 12 }, undefined, r);
        worst = Math.max(worst, performance.now() - t);
        return d;
      };
      const [x, y] = tick(s, time(flip(s), a), time(s, b));
      if (!x && !y) continue;
      if (!x) score[0]++;
      if (!y) score[1]++;
      break;
    }
  }
  return { score, worst };
}

test('each level beats the one below, inside its time limit', () => {
  const me = match('medium', 'easy', 40);
  const hm = match('hard', 'medium', 14);
  console.log(`# medium ${me.score.join('-')} easy, hard ${hm.score.join('-')} medium, slowest ${Math.max(me.worst, hm.worst).toFixed(0)} ms`);
  assert.ok(me.score[0] > me.score[1] * 2);
  assert.ok(hm.score[0] > hm.score[1]);
  assert.ok(Math.max(me.worst, hm.worst) < 80);
});

test('two bots on rows of their own do not just mirror each other into a crash', () => {
  const r = rng(6);
  const ends = { you: 0, bot: 0, both: 0 };
  for (let i = 0; i < 30; i++) {
    const row = () => 5 + Math.floor(r() * (N - 10));
    const s = start(row(), row());
    for (;;) {
      const [you, bot] = tick(s, choose(flip(s), LEVELS.easy), choose(s, LEVELS.easy));
      if (!you && !bot) continue;
      ends[you && bot ? 'both' : you ? 'bot' : 'you']++;
      break;
    }
  }
  assert.ok(ends.both <= 15 && ends.you >= 4 && ends.bot >= 4, JSON.stringify(ends));
});

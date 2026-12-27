// Run with: node --test src/lib/games/2048/engine.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canMove, choose, draw, slide, spawn, start, type Board, type Dir } from './engine.ts';

const board = (...rows: number[][]): Board => Uint8Array.from([...rows.flat(), ...Array(16).fill(0)].slice(0, 16));
const row = (b: Board, y = 0) => [...b.slice(y * 4, y * 4 + 4)];

test('slides and merges by the usual rules', () => {
  const s = slide(board([1, 1, 1, 1]), 3)!;
  assert.deepEqual(row(s.board), [2, 2, 0, 0]);
  assert.equal(s.gained, 8);
  assert.deepEqual(row(slide(board([1, 1, 2, 0]), 3)!.board), [2, 2, 0, 0]);
  assert.deepEqual(row(slide(board([1, 1, 1, 0]), 1)!.board), [0, 0, 1, 2]);
  assert.equal(slide(board([1, 2, 3, 4]), 3), null);
  const down = slide(board([1], []), 2)!;
  assert.equal(down.board[12], 1);
  assert.deepEqual(down.steps, [{ from: 0, to: 12, merged: false }]);
});

test('other board sizes slide the same way', () => {
  const five = new Uint8Array(25);
  five.set([1, 1, 1, 1, 2]);
  assert.deepEqual([...slide(five, 3)!.board.slice(0, 5)], [2, 2, 2, 0, 0]);
  const three = Uint8Array.from([1, 0, 0, 1, 0, 0, 2, 0, 0]);
  assert.deepEqual([...slide(three, 2)!.board], [0, 0, 0, 2, 0, 0, 2, 0, 0]);
  assert.equal(canMove(Uint8Array.from([1, 2, 1, 2, 1, 2, 1, 2, 1])), false);
});

test('tiles past 2048 keep merging', () => {
  const s = slide(board([16, 16, 11, 11]), 3)!;
  assert.deepEqual(row(s.board), [17, 12, 0, 0]);
  assert.equal(s.gained, 2 ** 17 + 2 ** 12);
});

test('a tile depends only on the seed and its number', () => {
  const a = new Uint8Array(16);
  const b = board([3, 4, 5, 6], [6, 5, 4, 3]);
  for (let k = 0; k < 8; k++) assert.equal(a[spawn(a, 42, k)], b[spawn(b, 42, k)]);
  let fours = 0;
  for (let k = 0; k < 20000; k++) if (draw(7, k)[0] >= 0.9) fours++;
  assert.ok(Math.abs(fours / 20000 - 0.1) < 0.01);
});

/** Follow every hint until the board fills up, or for `most` moves. */
function play(n: number, seed: number, depth: number, most: number) {
  let b = start(seed, n);
  let moves = 0;
  let slow = 0;
  for (; moves < most; moves++) {
    const t = performance.now();
    const c = choose(b, depth);
    slow = Math.max(slow, performance.now() - t);
    if (!c) break;
    const s = slide(b, c.dir)!;
    assert.ok(s, 'an illegal hint');
    b = s.board;
    spawn(b, seed, moves + 2);
  }
  assert.ok(moves === most || !canMove(b));
  return { top: 2 ** Math.max(...b), moves, slow };
}

test('following the hints goes past 2048', () => {
  const runs = Array.from({ length: 10 }, (_, i) => play(4, 500 + i, 1, Infinity));
  const tops = runs.map((r) => r.top).sort((a, b) => a - b);
  console.log(`# 4x4, one tile ahead: ${tops.join(' ')}`);
  assert.ok(tops.filter((t) => t >= 2048).length >= 6);
  for (const n of [3, 4, 5]) {
    const r = play(n, 9, 2, 300);
    console.log(`# ${n}x${n}, as in the game: ${r.top} after ${r.moves} moves, slowest hint ${r.slow.toFixed(0)} ms`);
  }
});

test('a hint rates exactly the directions that can move', () => {
  for (let k = 0; k < 200; k++) {
    const b = Uint8Array.from({ length: 16 }, (_, i) => Math.floor(draw(k, i)[0] * 5));
    const c = choose(b, 1);
    for (let d = 0; d < 4; d++) assert.equal(c ? c.rate[d] === null : true, slide(b, d as Dir) === null);
  }
});

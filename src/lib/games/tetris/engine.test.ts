// Run with: node --test src/lib/games/tetris/engine.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PIECE_NAMES, PieceQueue } from './engine.ts';

const deal = (seed: number, n: number) => {
  const q = new PieceQueue(seed);
  return Array.from({ length: n }, () => q.next());
};

test('both boards get the same pieces, and another match gets different ones', () => {
  assert.deepEqual(deal(7, 200), deal(7, 200));
  assert.notDeepEqual(deal(7, 200), deal(8, 200));
});

test('the preview is what comes next', () => {
  const q = new PieceQueue(3);
  for (let i = 0; i < 50; i++) assert.equal(q.peek(1)[0], q.next());
});

test('any piece can follow any other, all equally often', () => {
  const n = 70_000;
  const pieces = deal(1, n);
  const follows = new Map<string, number>();
  for (let i = 1; i < n; i++) follows.set(`${pieces[i - 1]}${pieces[i]}`, (follows.get(`${pieces[i - 1]}${pieces[i]}`) ?? 0) + 1);
  assert.equal(follows.size, PIECE_NAMES.length ** 2);
  const even = n / PIECE_NAMES.length ** 2;
  for (const [pair, count] of follows) assert.ok(Math.abs(count / even - 1) < 0.15, `${pair} came up ${count} times`);
});

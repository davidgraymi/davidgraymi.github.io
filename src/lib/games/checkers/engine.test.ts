// Run with: node --test src/lib/games/checkers/engine.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apply, moves, other, search, squareAt, start, type Board, type Player } from './engine.ts';
import weights from './weights.json' with { type: 'json' };

const perft = (b: Board, p: Player, d: number): number => {
  const m = moves(b, p);
  return d === 1 ? m.length : m.reduce((n, x) => n + perft(apply(b, x), other(p), d - 1), 0);
};
const board = (pieces: [number, number, number][]) => {
  const b = new Uint8Array(32);
  for (const [r, c, v] of pieces) b[squareAt(r, c)] = v;
  return b;
};

test('move generation matches the published perft counts for English draughts', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((d) => perft(start(), 1, d)), [7, 49, 302, 1469, 7361, 36768, 179740]);
});

test('captures are forced and must be finished', () => {
  const b = board([[7, 0, 1], [6, 1, 2], [4, 3, 2], [7, 6, 1]]);
  const m = moves(b, 1);
  assert.equal(m.length, 1);
  assert.equal(m[0].captured.length, 2);
});

test('a man stops when it is crowned; a king moves backwards', () => {
  // Jumping to the top row crowns it, even though a king could jump on.
  const b = board([[2, 1, 1], [1, 2, 2], [1, 4, 2]]);
  const [m] = moves(b, 1);
  assert.equal(m.captured.length, 1);
  const after = apply(b, m);
  assert.equal(after[m.path[1]], 3);
  assert.ok(moves(after, 1)[0].captured.length > 0);
});

test('the search takes a free piece and sees a win', () => {
  const r = search(weights.w, board([[4, 3, 3], [2, 1, 2], [6, 1, 1]]), 1, { depth: 6, ms: 2000 });
  assert.equal(r.line[0], r.best);
  assert.ok(r.value > 0.5);
});

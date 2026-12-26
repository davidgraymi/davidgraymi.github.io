// Run with: node --test src/lib/games/race-2048/engine.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOVES, canMove, choose, draw, slide, spawn, start, type Board, type Dir, type Level } from './engine.ts';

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

test('both sides get the same tiles', () => {
  // Different boards, same seed: every spawn has the same value.
  const a = new Uint8Array(16);
  const b = board([3, 4, 5, 6], [6, 5, 4, 3]);
  for (let k = 0; k < 8; k++) assert.equal(a[spawn(a, 42, k)], b[spawn(b, 42, k)]);
  let fours = 0;
  for (let k = 0; k < 20000; k++) if (draw(7, k)[0] >= 0.9) fours++;
  assert.ok(Math.abs(fours / 20000 - 0.1) < 0.01);
});

function race(level: Level, seed: number) {
  const b = { board: start(seed), score: 0, moves: 0 };
  for (; b.moves < MOVES; b.moves++) {
    const c = choose(b.board, level, () => draw(seed ^ 99, b.moves)[0]);
    if (!c) break;
    const s = slide(b.board, c.dir)!;
    assert.ok(s, 'an illegal move');
    b.board = s.board;
    b.score += s.gained;
    spawn(b.board, seed, b.moves + 2);
  }
  assert.ok(b.moves === MOVES || !canMove(b.board));
  return b;
}

test('the bot moves whenever it can, and each level beats the one below', () => {
  const games = 40;
  const all = (l: Level) => Array.from({ length: games }, (_, i) => race(l, 1000 + i));
  const t = performance.now();
  const hard = all('hard');
  const ms = (performance.now() - t) / hard.reduce((n, r) => n + r.moves, 0);
  const [easy, medium] = [all('easy'), all('medium')];
  const mean = (r: { score: number }[]) => Math.round(r.reduce((s, x) => s + x.score, 0) / games);
  const wins = (a: { score: number }[], b: { score: number }[]) => a.filter((x, i) => x.score > b[i].score).length;
  console.log(`# mean score: easy ${mean(easy)}, medium ${mean(medium)}, hard ${mean(hard)}; hard ${wins(hard, medium)}-${wins(medium, hard)} medium ${wins(medium, easy)}-${wins(easy, medium)} easy; ${ms.toFixed(1)} ms a move`);
  assert.equal(hard.filter((r) => r.moves === MOVES).length, games);
  assert.ok(wins(hard, medium) > wins(medium, hard));
  assert.ok(wins(medium, easy) >= games * 0.8);
});

test('the packed slides agree with the plain ones', () => {
  // choose() rates a direction null exactly when slide() says it can't move.
  for (let k = 0; k < 400; k++) {
    const b = Uint8Array.from({ length: 16 }, (_, i) => Math.floor(draw(k, i)[0] * 5));
    const c = choose(b, 'medium');
    for (let d = 0; d < 4; d++) assert.equal(c ? c.rate[d] === null : true, slide(b, d as Dir) === null);
  }
});

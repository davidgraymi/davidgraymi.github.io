// Run with: node --test src/lib/games/reversi/engine.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PARAMS, count, evaluate, flips, moves, other, play, search, start, type Board, type Player } from './engine.ts';

const buf = readFileSync(new URL('../../../../public/games/reversi/weights.i8.bin', import.meta.url));
const scale = buf.readFloatLE(0);
const weights = Float32Array.from(new Int8Array(buf.buffer, buf.byteOffset + 4, buf.length - 4), (x) => x * scale);

const perft = (b: Board, p: Player, d: number, passed = false): number => {
  if (d === 0) return 1;
  const ms = moves(b, p);
  if (!ms.length) return passed ? 1 : perft(b, other(p), d - 1, true);
  return ms.reduce((n, m) => {
    const c = b.slice();
    play(c, m, p);
    return n + perft(c, other(p), d - 1);
  }, 0);
};

test('move generation matches the published perft counts', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((d) => perft(start(), 1, d)), [4, 12, 56, 244, 1396, 8200, 55092]);
});

test('weights fit the evaluation, which is fair to both sides', () => {
  assert.equal(weights.length, PARAMS);
  const b = start();
  assert.ok(Math.abs(evaluate(weights, b, 1, 4) - evaluate(weights, b, 2, 4)) < 1e-6);
});

test('a move must turn something over', () => {
  assert.deepEqual(flips(start(), 0, 1), []);
  assert.equal(flips(start(), 19, 1).length, 1);
});

test('takes an open corner, and solves the end exactly', () => {
  const b = start();
  b.fill(0);
  b[1] = b[2] = 2;
  b[3] = 1;
  b[27] = 2;
  b[28] = 1;
  assert.equal(search(weights, b, 1, { depth: 4, endgame: 0, ms: 2000 }).best, 0);
  const end = new Uint8Array(64).fill(1);
  end[0] = 0;
  end[1] = 2;
  const r = search(weights, end, 1, { depth: 1, endgame: 10, ms: 2000 });
  assert.ok(r.exact);
  assert.equal(Math.round(r.scores[0].margin), 64);
});

test('its games differ, but only between moves about as good', () => {
  const b = start();
  play(b, moves(b, 1)[0], 1);
  const played = new Set<number>();
  for (let i = 0; i < 40; i++) {
    const r = search(weights, b, 2, { depth: 4, endgame: 8, ms: 5000, loose: 1 });
    played.add(r.best);
    assert.ok(r.scores.find((s) => s.cell === r.best)!.margin >= r.scores[0].margin - 1);
  }
  assert.ok(played.size > 1);
});

test('three moves deep, it beats one that grabs the most discs', () => {
  let wins = 0;
  for (let g = 0; g < 10; g++) {
    const b = start();
    let p: Player = 1;
    let passed = false;
    let ply = 0;
    const me = ((g % 2) + 1) as Player;
    for (;;) {
      const ms = moves(b, p);
      if (!ms.length) {
        if (passed) break;
        passed = true;
        p = other(p);
        continue;
      }
      passed = false;
      const greedy = ply < 4 ? ms[(g + ply) % ms.length] : ms.reduce((a, z) => (z.flips.length > a.flips.length ? z : a));
      const best = p === me && ply >= 4 ? search(weights, b, p, { depth: 3, endgame: 6, ms: 1e4 }).best : -1;
      const m = ms.find((x) => x.cell === best) ?? greedy;
      play(b, m, p);
      ply++;
      p = other(p);
    }
    const [d, l] = count(b);
    if ((me === 1 ? d - l : l - d) > 0) wins++;
  }
  assert.ok(wins >= 9, `won ${wins} of 10`);
});

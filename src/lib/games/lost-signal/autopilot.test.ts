// Run with: node --test src/lib/games/lost-signal/autopilot.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CELL, H, PW, W, dodge, steer, touches, type Packet } from './autopilot.ts';

const rng = (seed: number) => () => (((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) / 2 ** 24);

test('steps out from under a packet and stays on the board', () => {
  const x = dodge([{ x: 176, y: 100, v: 80 }], W / 2, 1);
  assert.ok(Math.abs(x - W / 2) > (PW + CELL) / 2 - 4, `went to ${x}`);
  assert.equal(steer(W / 2, -500, 60), PW / 2);
  assert.equal(steer(W / 2, W + 500, 60), W - PW / 2);
});

test('stays alive for at least half a minute as the packets speed up', () => {
  for (let seed = 1; seed <= 8; seed++) {
    const rand = rng(seed);
    let packets: Packet[] = [];
    let px = W / 2;
    let target = px;
    let spawn = 0;
    for (let i = 0; i < 30 * 60; i++) {
      const pace = 1 + i / 60 / 25;
      if (i % 3 === 0) target = dodge(packets, px, pace);
      px = steer(px, target, 1 / 60);
      if ((spawn -= pace / 60) <= 0) {
        spawn = 0.42;
        packets.push({ x: Math.floor(rand() * (W / CELL)) * CELL, y: -CELL, v: 55 + rand() * 45 });
      }
      for (const p of packets) p.y += (p.v * pace) / 60;
      packets = packets.filter((p) => p.y < H);
      assert.ok(!packets.some((p) => touches(p, px)), `hit after ${(i / 60).toFixed(1)} s with seed ${seed}`);
    }
  }
});

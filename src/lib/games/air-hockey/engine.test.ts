// Run with: node --test src/lib/games/air-hockey/engine.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DECIDE_EVERY, DT, GOAL_W, H, HUMAN_SPEED, MALLET_R, PARAMS, PUCK_R, W, faceOff, flip, forecast, hurry, moveAgent, moveToward, observe, policy, step } from './engine.ts';
import weights from './weights.json' with { type: 'json' };

const rng = (seed: number) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) / 2 ** 24;

test('weights fit the network', () => assert.equal(weights.w.length, PARAMS));

test('two minutes of flailing: the puck never tunnels, sticks in a mallet or leaves except by a goal', () => {
  const rand = rng(4);
  let t = faceOff('human');
  let aim: [number, number] = [0.5, 1.2];
  let goals = 0;
  for (let i = 0; i < 120 / DT; i++) {
    if (i % 25 === 0) aim = rand() < 0.6 ? [t.puck.x, t.puck.y] : [rand() * W, rand() * H];
    moveToward(t, 'human', aim[0], aim[1], HUMAN_SPEED);
    moveToward(t, 'agent', rand() * W, t.puck.y, HUMAN_SPEED);
    const before = { ...t.puck };
    const e = step(t);
    const p = t.puck;
    assert.ok(Number.isFinite(p.x + p.y));
    assert.ok(p.x >= PUCK_R - 1e-9 && p.x <= W - PUCK_R + 1e-9, 'through a side rail');
    if (p.y < 0 || p.y > H) assert.ok(Math.abs(p.x - W / 2) < GOAL_W / 2, 'through an end rail');
    for (const m of [t.agent, t.human]) {
      assert.ok(Math.hypot(p.x - m.x, p.y - m.y) > PUCK_R + MALLET_R - 0.03, 'inside a mallet');
    }
    assert.ok(Math.hypot(p.x - before.x, p.y - before.y) < 0.12, 'teleported');
    if (e.goal) {
      goals++;
      t = faceOff('human');
    }
  }
  assert.ok(goals > 0);
});

test('the forecast matches where an untouched puck really goes', () => {
  const t = faceOff('human');
  Object.assign(t.puck, { x: 0.3, y: 1.1, vx: 0.9, vy: -1.2 });
  t.agent.x = t.agent.y = -9; // out of the way
  t.human.x = t.human.y = 99;
  const f = forecast(t.puck);
  while (t.puck.y > 0.2) step(t);
  assert.ok(Math.abs(f.x - t.puck.x) < 0.03, `${f.x} vs ${t.puck.x}`);
});

test('the agent blocks most straight shots', () => {
  const rand = rng(8);
  let saved = 0;
  for (let s = 0; s < 100; s++) {
    const t = faceOff('human', (rand() - 0.5) * 0.6);
    const a = Math.atan2(-t.puck.y, W / 2 + (rand() - 0.5) * GOAL_W * 0.7 - t.puck.x);
    t.puck.vx = 1.3 * Math.cos(a);
    t.puck.vy = 1.3 * Math.sin(a);
    let act: [number, number] = [0, 0];
    let conceded = false;
    for (let i = 0; i < 2 / DT; i++) {
      if (i % DECIDE_EVERY === 0) act = policy(weights.w, observe(t));
      moveAgent(t, act);
      if (step(t).goal === 'human') {
        conceded = true;
        break;
      }
    }
    if (!conceded) saved++;
  }
  assert.ok(saved >= 70, `saved ${saved} of 100`);
});

test('the network scores against itself at every speed, from both ends, as the puck speeds up', () => {
  const rand = rng(7);
  const goals = { human: 0, agent: 0 };
  for (const speed of [0.8, 1.4, 2]) {
    let t = faceOff('human', 0.1);
    let hits = 0;
    let last = '';
    for (let i = 0, n = 0; n < 8; i++) {
      assert.ok(i < 400 / DT, `only ${n} goals at speed ${speed}`);
      if (i % DECIDE_EVERY === 0) {
        const [x, y] = policy(weights.w, observe(flip(t)));
        acts = [policy(weights.w, observe(t)), [-x, -y]];
      }
      moveAgent(t, acts[0], speed);
      moveAgent(t, acts[1], speed, 'human');
      const { goal, hit } = step(t, Infinity);
      if (hit && hit !== last) {
        hurry(t, ++hits);
        last = hit;
      }
      if (!goal) continue;
      n++;
      goals[goal]++;
      hits = 0;
      last = '';
      t = faceOff(goal === 'human' ? 'agent' : 'human', (rand() - 0.5) * 0.4);
    }
  }
  assert.ok(Math.min(goals.human, goals.agent) >= 6, JSON.stringify(goals));
});
let acts: [number, number][] = [[0, 0], [0, 0]];

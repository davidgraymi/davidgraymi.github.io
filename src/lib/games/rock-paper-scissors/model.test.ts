// Run with: node --test src/lib/games/rock-paper-scissors/model.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beats, Learner, outcome, type Throw } from './model.ts';

/** Seeded, so a run is repeatable. */
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

function winRate(player: (l: Learner, rand: () => number) => Throw, rounds: number) {
  const rand = rng(7);
  const l = new Learner();
  let wins = 0;
  for (let i = 0; i < rounds; i++) {
    const { move } = l.predict(rand);
    const you = player(l, rand);
    if (outcome(move, you) === 1) wins++;
    l.update({ you, bot: move });
  }
  return wins / rounds;
}

test('who beats whom', () => {
  assert.equal(beats(0), 1); // paper beats rock
  assert.equal(outcome(0, 2), 1); // rock beats scissors
  assert.equal(outcome(2, 0), -1);
  assert.equal(outcome(1, 1), 0);
});

test('starts out guessing', () => {
  for (const p of new Learner().predict().dist) assert.ok(Math.abs(p - 1 / 3) < 1e-9);
});

test('catches a fixed throw, a cycle and win-stay lose-shift', () => {
  assert.ok(winRate(() => 0, 60) > 0.85);
  assert.ok(winRate((l) => (l.rounds.length % 3) as Throw, 100) > 0.8);
  assert.ok(
    winRate((l) => {
      const last = l.rounds.at(-1);
      if (!last) return 0;
      return outcome(last.you, last.bot) === 1 ? last.you : beats(last.you);
    }, 100) > 0.75,
  );
});

test('gets no edge on random throws', () => {
  assert.ok(Math.abs(winRate((_, rand) => Math.floor(rand() * 3) as Throw, 6000) - 1 / 3) < 0.03);
});

test('the prediction is a probability distribution', () => {
  const l = new Learner();
  for (const you of [0, 0, 1, 2, 0, 0, 1, 2] as Throw[]) {
    const p = l.predict();
    assert.ok(Math.abs(p.dist[0] + p.dist[1] + p.dist[2] - 1) < 1e-9);
    l.update({ you, bot: p.move });
  }
});

test('each level sees the patterns it says it does', () => {
  const rate = (level: 'easy' | 'medium' | 'hard', next: (i: number) => Throw) => {
    const rand = rng(11);
    const l = new Learner(level);
    let wins = 0;
    for (let i = 0; i < 300; i++) {
      const { move } = l.predict(rand);
      const you = next(i);
      if (outcome(move, you) === 1) wins++;
      l.update({ you, bot: move });
    }
    return wins / 300;
  };
  // Rock, paper, scissors, over and over: no bias to count, but easy to follow.
  const cycle = (i: number) => (i % 3) as Throw;
  assert.ok(rate('easy', cycle) < 0.5);
  assert.ok(rate('medium', cycle) > 0.8);
  // Rock, rock, paper, paper: the last throw alone doesn't say what comes next.
  const pairs = (i: number) => [0, 0, 1, 1][i % 4] as Throw;
  assert.ok(rate('hard', pairs) > 0.8);
  assert.ok(rate('hard', pairs) > rate('medium', pairs) + 0.1);
});

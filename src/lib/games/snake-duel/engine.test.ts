// Run with: node --test src/lib/games/snake-duel/engine.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CELLS, N, PARAMS, choose, fairFood, features, impulse, newDuel, next, plan, step, winner, type Dir, type Duel } from './engine.ts';
import weights from './weights.json' with { type: 'json' };

const rng = (seed: number) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) / 2 ** 24;
const at = (x: number, y: number) => y * N + x;
const duel = (a: number[], ad: Dir, b: number[], bd: Dir, food = at(0, 0)): Duel => ({
  snakes: [
    { body: a, dir: ad, alive: true, eaten: 0, seen: new Uint8Array(CELLS) },
    { body: b, dir: bd, alive: true, eaten: 0, seen: new Uint8Array(CELLS) },
  ],
  food,
  ticks: 0,
  fed: 0,
});

test('weights fit the network', () => assert.equal(weights.w.length, PARAMS));

test('walls, bodies and head-ons end the round', () => {
  let g = duel([at(N - 1, 5), at(N - 2, 5)], 0, [at(3, 3), at(2, 3)], 0);
  step(g, [0, 0], Math.random);
  assert.equal(g.snakes[0].cause, 'wall');
  assert.equal(winner(g), 1);

  g = duel([at(5, 5), at(4, 5)], 0, [at(6, 4), at(6, 5), at(6, 6), at(6, 7)], 3);
  step(g, [0, 3], Math.random);
  assert.equal(g.snakes[0].cause, 'other');

  g = duel([at(5, 5), at(4, 5)], 0, [at(7, 5), at(8, 5)], 2);
  step(g, [0, 2], Math.random);
  assert.equal(winner(g), 'draw');
});

test('following a tail that is moving away is safe', () => {
  const g = duel([at(5, 5), at(4, 5)], 0, [at(8, 5), at(7, 5), at(6, 5)], 0);
  step(g, [0, 0], Math.random);
  assert.equal(winner(g), null);
});

test('reversing is ignored; eating grows and scores, but never ends the round', () => {
  const g = duel([at(5, 5), at(4, 5)], 0, [at(9, 9), at(9, 10)], 3, at(6, 5));
  g.snakes[0].eaten = 11;
  step(g, [2, 3], Math.random);
  assert.equal(g.snakes[0].body.length, 3);
  assert.equal(g.snakes[0].eaten, 12);
  assert.equal(winner(g), null);
});

test('the first food moves around but is never nearer to one snake', () => {
  const rand = rng(5);
  const seen = new Set<number>();
  for (let i = 0; i < 200; i++) {
    const g = newDuel();
    fairFood(g, rand);
    const [a, b] = g.snakes.map((s) => Math.abs((s.body[0] % N) - (g.food % N)) + Math.abs(Math.floor(s.body[0] / N) - Math.floor(g.food / N)));
    assert.equal(a, b);
    seen.add(g.food);
  }
  assert.ok(seen.size > 10);
});

/** Rounds the agent wins, loses and doesn't (draws, or still going) against a player that only chases food. */
function versusGreedy(agent: (g: Duel) => Dir, rounds: number) {
  const rand = rng(3);
  const tally = { won: 0, lost: 0, other: 0 };
  for (let i = 0; i < rounds; i++) {
    const g = newDuel();
    fairFood(g, rand);
    while (winner(g) === null && g.ticks < 3000) {
      const s = g.snakes[0];
      let dir = s.dir;
      let near = Infinity;
      for (const d of [0, 1, 2, 3] as Dir[]) {
        if (!features(g, 0, d)) continue;
        const c = next(s.body[0], d);
        const far = Math.abs((c % N) - (g.food % N)) + Math.abs(Math.floor(c / N) - Math.floor(g.food / N));
        if (far < near) [near, dir] = [far, d];
      }
      step(g, [dir, agent(g)], rand);
    }
    const won = winner(g);
    tally[won === 1 ? 'won' : won === 0 ? 'lost' : 'other']++;
  }
  return tally;
}

test('Hard beats a greedy player every time', () => {
  const rand = rng(9);
  assert.deepEqual(versusGreedy((g) => plan(weights.w, g, 1, rand).dir, 40), { won: 40, lost: 0, other: 0 });
});

test('Medium beats a greedy player nearly always, Easy only mostly', () => {
  const medium = versusGreedy((g) => choose(weights.w, g, 1).dir, 100);
  const easy = versusGreedy((g) => impulse(weights.w, g, 1).dir, 100);
  assert.ok(medium.won >= 90, `Medium won ${medium.won} of 100`);
  assert.ok(easy.won >= 50 && easy.won < medium.won, `Easy won ${easy.won} of 100`);
});

test('two copies of the agent always finish a round', () => {
  const rand = rng(12);
  const hard = (w: number[], g: Duel, me: 0 | 1) => plan(w, g, me, rand);
  for (const think of [choose, impulse, hard]) {
    for (let i = 0; i < (think === hard ? 3 : 40); i++) {
      const g = newDuel();
      fairFood(g, rand);
      while (winner(g) === null) {
        step(g, [think(weights.w, g, 0).dir, think(weights.w, g, 1).dir], rand);
        assert.ok(g.ticks < 5000, `${think.name} is going in circles in round ${i}`);
      }
    }
  }
});

test('on Easy it still never picks a move that crashes when another is open', () => {
  const g = duel([at(N - 1, 5), at(N - 2, 5), at(N - 3, 5)], 0, [at(3, 3), at(2, 3)], 0);
  const { dir, values } = impulse(weights.w, g, 0);
  assert.equal(values[0], null);
  assert.notEqual(values[dir], null);
});

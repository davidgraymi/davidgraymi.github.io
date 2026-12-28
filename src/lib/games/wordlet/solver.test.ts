// Run with: node --test src/lib/games/wordlet/solver.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_GUESSES, ignoredHint } from './engine.ts';
import { candidates, nextGuess } from './solver.ts';
import { ANSWERS } from './words.ts';

const rng = (seed: number) => () => (((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) / 2 ** 24);

for (const level of ['easy', 'medium', 'hard'] as const)
  test(`solves words within the rules on ${level}`, () => {
    const rand = rng(3);
    let lost = 0;
    for (let i = 0; i < 80; i++) {
      const answer = ANSWERS[Math.floor(rand() * ANSWERS.length)];
      const guesses: string[] = [];
      while (guesses.length < MAX_GUESSES && !guesses.includes(answer)) {
        assert.ok(candidates(ANSWERS, guesses, answer, level).includes(answer));
        const { word } = nextGuess(ANSWERS, guesses, answer, level, rand);
        if (level === 'hard') assert.equal(ignoredHint(word, guesses, answer), null);
        guesses.push(word);
      }
      if (!guesses.includes(answer)) lost++;
    }
    assert.ok(lost <= 2, `lost ${lost} of 80`);
  });

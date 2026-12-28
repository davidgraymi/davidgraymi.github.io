// The AI that plays when you watch Wordlet. It knows the word pool and the hints, nothing
// else: it guesses the word whose hints would split what is left into the most, smallest groups.
import { MAX_GUESSES, WORD_LENGTH, ignoredHint, score } from './engine.ts';
import type { Level } from '../bar.ts';

/** The hints for a guess as one number. */
const code = (guess: string, answer: string) => score(guess, answer).reduce((n, h) => n * 3 + (h === 'correct' ? 2 : h === 'present' ? 1 : 0), 0);

/** Words that fit every hint so far. On Easy it is told the first letter, like you. */
export function candidates(pool: readonly string[], guesses: readonly string[], answer: string, level: Level): string[] {
  const seen = guesses.map((g) => code(g, answer));
  return pool.filter((w) => (level !== 'easy' || w[0] === answer[0]) && guesses.every((g, i) => code(g, w) === seen[i]));
}

/** Most first guesses worth comparing: enough to find a good one without a pause. */
const TRIES = 120;

/** `answer` is only ever used to read the hints it has been shown. */
export function nextGuess(pool: readonly string[], guesses: readonly string[], answer: string, level: Level, rand: () => number = Math.random): { word: string; left: number } {
  const left = candidates(pool, guesses, answer, level);
  if (left.length <= 2 || guesses.length === MAX_GUESSES - 1) return { word: left[Math.floor(rand() * left.length)], left: left.length };
  const possible = new Set(left);
  // A word that can't be the answer may still tell it more, unless the rules say no.
  let tries = level === 'hard' ? pool.filter((w) => !ignoredHint(w, guesses, answer)) : [...pool];
  if (left.length * tries.length > 60_000) {
    // Early on, a sample of the pool holds a word nearly as good as the best.
    const some = new Set<string>();
    while (some.size < Math.min(TRIES, tries.length)) some.add(tries[Math.floor(rand() * tries.length)]);
    tries = [...some];
  }
  let word = left[0];
  let top = -Infinity;
  for (const w of tries) {
    const groups = new Uint16Array(3 ** WORD_LENGTH);
    for (const a of left) groups[code(w, a)]++;
    let bits = 0;
    for (const n of groups) if (n) bits -= (n / left.length) * Math.log2(n / left.length);
    if (possible.has(w)) bits += 0.1;
    if (bits > top) {
      top = bits;
      word = w;
    }
  }
  return { word, left: left.length };
}

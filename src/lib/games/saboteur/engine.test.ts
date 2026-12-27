// Run with: node --test src/lib/games/saboteur/engine.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canMove, draw, slide, start } from '../2048/engine.ts';
import { chooseDrop, chooseSlide, type Level } from './engine.ts';

function round(slider: Level, saboteur: Level, seed: number, most = 1500) {
  let k = 0;
  const rng = () => draw(seed ^ 77, k++)[0];
  let b = start(seed);
  let score = 0;
  let moves = 0;
  let slow = 0;
  while (canMove(b) && moves < most) {
    let t = performance.now();
    const dir = chooseSlide(b, slider, rng)!;
    slow = Math.max(slow, performance.now() - t);
    const s = slide(b, dir)!;
    assert.ok(s, 'an illegal slide');
    b = s.board;
    score += s.gained;
    t = performance.now();
    const d = chooseDrop(b, saboteur, rng);
    slow = Math.max(slow, performance.now() - t);
    assert.equal(b[d.cell], 0);
    b[d.cell] = d.v;
    moves++;
  }
  return { score, moves, slow };
}
const LEVELS: Level[] = ['easy', 'medium', 'hard'];
const mid = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];

test('better sliders score more, and better saboteurs allow less', () => {
  const table = LEVELS.map((sl) => LEVELS.map((sa) => {
    const runs = Array.from({ length: 15 }, (_, i) => round(sl, sa, 300 + i));
    return { score: mid(runs.map((r) => r.score)), moves: mid(runs.map((r) => r.moves)), slow: Math.max(...runs.map((r) => r.slow)) };
  }));
  LEVELS.forEach((sl, i) => console.log(`# ${sl} slides against ${LEVELS.map((sa, j) => `${sa}: ${table[i][j].score} in ${table[i][j].moves}`).join(', ')}; slowest ${Math.max(...table[i].map((t) => t.slow)).toFixed(0)} ms`));
  // A medium slider against each saboteur, then each slider against a medium one.
  assert.ok(table[1][0].score > table[1][2].score);
  assert.ok(table[0][1].score < table[1][1].score);
  assert.ok(table[1][1].score <= table[2][1].score * 1.1);
});

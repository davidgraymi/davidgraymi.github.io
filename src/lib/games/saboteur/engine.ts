// The bot for "Saboteur": 2048 where one side slides and the other places every
// new tile. The rules of a slide are in ../2048/engine.ts.
import { push, slide, value, type Board, type Dir } from '../2048/engine.ts';

export type Level = 'easy' | 'medium' | 'hard';
/** Where a tile goes, and its exponent: 1 is a 2, 2 is a 4. */
export interface Drop {
  cell: number;
  v: 1 | 2;
}

const STUCK = -2_000_000;

/** The best the slider can do from here. `floor` and `roof` cut off lines neither side would allow. */
function slider(b: Board, depth: number, floor: number, roof: number): number {
  const next = new Uint8Array(b.length);
  let top = STUCK;
  for (let d = 0; d < 4; d++) {
    if (!push(b, next, d)) continue;
    top = Math.max(top, depth ? placer(next, depth - 1, Math.max(floor, top), roof) : value(next));
    if (top >= roof) break;
  }
  return top;
}

/** The worst the saboteur can make of a board. */
function placer(b: Board, depth: number, floor: number, roof: number): number {
  let low = Infinity;
  for (let c = 0; c < b.length && low > floor; c++) {
    if (b[c]) continue;
    for (const v of [1, 2]) {
      b[c] = v;
      low = Math.min(low, slider(b, depth, floor, Math.min(roof, low)));
    }
    b[c] = 0;
  }
  return low;
}

/** The bot's slide. Null when nothing can move. */
export function chooseSlide(b: Board, level: Level, rng: () => number = Math.random): Dir | null {
  let dir: Dir | null = null;
  let top = -Infinity;
  for (let d = 0; d < 4; d++) {
    const s = slide(b, d as Dir);
    if (!s) continue;
    // Easy takes the biggest merge. Medium expects the worst tile next, and Hard
    // looks one slide and tile further.
    const v = level === 'easy' ? s.gained + rng() : placer(s.board, level === 'hard' ? 1 : 0, -Infinity, Infinity);
    if (v > top) [top, dir] = [v, d as Dir];
  }
  return dir;
}

/** The bot's tile, somewhere empty. */
export function chooseDrop(b: Board, level: Level, rng: () => number = Math.random): Drop {
  let drops = [...b.keys()].filter((c) => !b[c]).flatMap((cell) => [{ cell, v: 1 }, { cell, v: 2 }] as Drop[]);
  // Easy only considers a few of them.
  if (level === 'easy') drops = Array.from({ length: 3 }, () => drops[Math.floor(rng() * drops.length)]);
  const next = b.slice();
  let low = Infinity;
  let at = drops[0];
  for (const d of drops) {
    next[d.cell] = d.v;
    const v = slider(next, level === 'hard' ? 1 : 0, -Infinity, low) + rng();
    next[d.cell] = 0;
    if (v < low) [low, at] = [v, d];
  }
  return at;
}

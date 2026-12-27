// Rules and solver for 2048, on any square board. No imports, so the tests can
// load it in Node.
//
// Tile number k of a game is a fixed draw from the game's seed, so undoing a move
// and making it again brings the same tile.

export const DIRS = ['up', 'right', 'down', 'left'] as const;
export type Dir = 0 | 1 | 2 | 3;
/** Exponents, row by row: 0 is empty, 1 is a 2, 2 is a 4. */
export type Board = Uint8Array;

/** The k-th pair of random numbers for a seed. */
export function draw(seed: number, k: number): [number, number] {
  const mix = (n: number) => {
    let t = (seed + Math.imul(n + 1, 0x9e3779b9)) >>> 0;
    t = Math.imul(t ^ (t >>> 16), 0x21f0aaad);
    t = Math.imul(t ^ (t >>> 15), 0x735a2d97);
    return ((t ^ (t >>> 15)) >>> 0) / 2 ** 32;
  };
  return [mix(2 * k), mix(2 * k + 1)];
}

export function spawn(b: Board, seed: number, k: number): number {
  const [value, place] = draw(seed, k);
  const open: number[] = [];
  b.forEach((v, c) => v || open.push(c));
  if (!open.length) return -1;
  const c = open[Math.floor(place * open.length)];
  b[c] = value < 0.9 ? 1 : 2;
  return c;
}

/** A board `n` squares wide with its first two tiles. */
export function start(seed: number, n = 4): Board {
  const b = new Uint8Array(n * n);
  spawn(b, seed, 0);
  spawn(b, seed, 1);
  return b;
}

/** For each direction, the lines of cells a move slides along, each from the wall it slides toward. */
const lines = new Map<number, number[][][]>();
function linesOf(n: number) {
  let all = lines.get(n);
  if (!all) {
    const k = Array.from({ length: n }, (_, i) => i);
    const last = n - 1;
    all = [0, 1, 2, 3].map((d) => k.map((i) => k.map((j) => (d === 0 ? j * n + i : d === 1 ? i * n + last - j : d === 2 ? (last - j) * n + i : i * n + j))));
    lines.set(n, all);
  }
  return all;
}

export interface Slide {
  board: Board;
  gained: number;
  /** Every tile that was on the board: where it went, and whether it merged there. */
  steps: { from: number; to: number; merged: boolean }[];
}

/** Null when nothing would move. */
export function slide(b: Board, dir: Dir): Slide | null {
  const board = new Uint8Array(b.length);
  const steps: Slide['steps'] = [];
  let gained = 0;
  let moved = false;
  for (const line of linesOf(Math.sqrt(b.length))[dir]) {
    let at = -1;
    let open = false; // can the tile at `at` still take a merge?
    for (const from of line) {
      const v = b[from];
      if (!v) continue;
      const merged: boolean = open && board[line[at]] === v;
      if (merged) {
        board[line[at]]++;
        gained += 2 ** (v + 1);
      } else board[line[++at]] = v;
      open = !merged;
      steps.push({ from, to: line[at], merged });
      moved ||= from !== line[at];
    }
  }
  return moved ? { board, gained, steps } : null;
}

export const canMove = (b: Board) => DIRS.some((_, d) => slide(b, d as Dir));

// ---- the solver behind Hint ----

const ORDER = Float64Array.from({ length: 40 }, (_, v) => v ** 4);
const WEIGHT = Float64Array.from({ length: 40 }, (_, v) => v ** 3.5);
/** Worse than any board you can still play. */
const LOST = -2_000_000;

/** What a board is worth: room to move, neighbors that match, and rows that run in order. */
export function value(b: Board): number {
  let sum = 0;
  const all = linesOf(Math.sqrt(b.length));
  for (const d of [0, 3]) for (const line of all[d]) {
    let up = 0;
    let down = 0;
    let was = -1;
    for (const c of line) {
      const v = b[c];
      sum -= 11 * WEIGHT[v];
      if (!v) sum += 270;
      else if (v === was) sum += 700;
      if (was >= 0) {
        const step = ORDER[v] - ORDER[was];
        if (step > 0) up += step;
        else down -= step;
      }
      was = v;
    }
    sum -= 47 * Math.min(up, down);
  }
  return sum;
}

/** `slide` without the bookkeeping: writes to `out` and says whether anything moved. */
export function push(b: Board, out: Board, dir: number): boolean {
  let moved = false;
  out.fill(0);
  for (const line of linesOf(Math.sqrt(b.length))[dir]) {
    let at = -1;
    let open = false;
    for (const from of line) {
      const v = b[from];
      if (!v) continue;
      if (open && out[line[at]] === v) {
        out[line[at]]++;
        open = false;
      } else {
        out[line[++at]] = v;
        open = true;
      }
      if (from !== line[at]) moved = true;
    }
  }
  return moved;
}

/** Average over every tile that could appear next, each answered with the best slide. */
function chance(b: Board, depth: number): number {
  if (depth === 0) return value(b);
  const next = new Uint8Array(b.length);
  let sum = 0;
  let n = 0;
  for (let c = 0; c < b.length; c++) {
    if (b[c]) continue;
    n++;
    for (const [v, odds] of [[1, 0.9], [2, 0.1]]) {
      b[c] = v;
      let top = LOST;
      for (let d = 0; d < 4; d++) if (push(b, next, d)) top = Math.max(top, chance(next, depth - 1));
      sum += odds * top;
    }
    b[c] = 0;
  }
  return sum / n;
}

export interface Choice {
  dir: Dir;
  /** What it makes of each direction, 0 to 1 against the best. Null can't move. */
  rate: (number | null)[];
}

/** Sees only the board, never the seed. Looks `depth` tiles ahead, or fewer while there is plenty of room. */
export function choose(b: Board, depth = 2): Choice | null {
  const room = b.reduce((n, v) => n + Number(!v), 0);
  const look = room > 10 ? Math.min(1, depth) : depth;
  const scores = [0, 1, 2, 3].map((d) => {
    const s = slide(b, d as Dir);
    return s && chance(s.board, look);
  });
  const live = scores.filter((s) => s !== null);
  if (!live.length) return null;
  const top = Math.max(...live);
  return { dir: scores.indexOf(top) as Dir, rate: scores.map((s) => (s === null ? null : Math.exp((s - top) / 1500))) };
}

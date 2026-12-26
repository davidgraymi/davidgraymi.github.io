// Rules and bot for "2048 race". No imports, so the tests can load it in Node.
//
// Both sides get the same tiles: spawn number k has the same value for both, and
// the same draw picks its square from whichever squares each side has empty. So
// the only difference between the scores is how well each side merges.

export const MOVES = 200;
export const DIRS = ['up', 'right', 'down', 'left'] as const;
export type Dir = 0 | 1 | 2 | 3;
/** 16 exponents, row by row: 0 is empty, 1 is a 2, 2 is a 4. */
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

export function start(seed: number): Board {
  const b = new Uint8Array(16);
  spawn(b, seed, 0);
  spawn(b, seed, 1);
  return b;
}

/** The four lines of cells a move slides along, each from the wall it slides toward. */
const LINES: number[][][] = [0, 1, 2, 3].map((d) =>
  [0, 1, 2, 3].map((i) => [0, 1, 2, 3].map((j) => (d === 0 ? j * 4 + i : d === 1 ? i * 4 + 3 - j : d === 2 ? (3 - j) * 4 + i : i * 4 + j))),
);

export interface Slide {
  board: Board;
  gained: number;
  /** Every tile that was on the board: where it went, and whether it merged there. */
  steps: { from: number; to: number; merged: boolean }[];
}

/** Null when nothing would move. */
export function slide(b: Board, dir: Dir): Slide | null {
  const board = new Uint8Array(16);
  const steps: Slide['steps'] = [];
  let gained = 0;
  let moved = false;
  for (const line of LINES[dir]) {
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

// ---- the bot ----
// Rows are packed into 16 bits so slides and scores are table lookups.

let left: Uint16Array;
let right: Uint16Array;
let gain: Float32Array;
let worth: Float32Array;

function tables() {
  if (left) return;
  left = new Uint16Array(65536);
  right = new Uint16Array(65536);
  gain = new Float32Array(65536);
  worth = new Float32Array(65536);
  const flip = (r: number) => ((r & 15) << 12) | ((r & 0xf0) << 4) | ((r >> 4) & 0xf0) | (r >> 12);
  const row = new Uint8Array(16);
  for (let r = 0; r < 65536; r++) {
    const t = [r & 15, (r >> 4) & 15, (r >> 8) & 15, r >> 12];
    row.fill(0);
    row.set(t);
    const s = slide(row, 3);
    const out = s ? s.board : row;
    left[r] = out[0] | (out[1] << 4) | (out[2] << 8) | (out[3] << 12);
    gain[r] = s ? s.gained : 0;
    // Room to move, neighbors that match, and rows that run in order.
    let empties = 0;
    let pairs = 0;
    let up = 0;
    let down = 0;
    let sum = 0;
    for (let i = 0; i < 4; i++) {
      sum += t[i] ** 3.2;
      if (!t[i]) empties++;
      if (!i) continue;
      if (t[i] && t[i] === t[i - 1]) pairs++;
      const step = t[i] ** 3.6 - t[i - 1] ** 3.6;
      if (step > 0) up += step;
      else down -= step;
    }
    worth[r] = 270 * empties + 500 * pairs - 1.6 * Math.min(up, down) - 5 * sum;
  }
  for (let r = 0; r < 65536; r++) right[flip(r)] = flip(left[r]);
}

type Rows = [number, number, number, number];
const pack = (b: Board): Rows => [0, 1, 2, 3].map((y) => b[y * 4] | (b[y * 4 + 1] << 4) | (b[y * 4 + 2] << 8) | (b[y * 4 + 3] << 12)) as Rows;
const turn = ([a, b, c, d]: Rows): Rows =>
  [0, 4, 8, 12].map((s) => ((a >> s) & 15) | (((b >> s) & 15) << 4) | (((c >> s) & 15) << 8) | (((d >> s) & 15) << 12)) as Rows;

const value = (r: Rows) => {
  const t = turn(r);
  return worth[r[0]] + worth[r[1]] + worth[r[2]] + worth[r[3]] + worth[t[0]] + worth[t[1]] + worth[t[2]] + worth[t[3]];
};
const LOST = -20000;
/** The race is short, so points on the board now count for more than room later. */
const POINTS = 25;

/** After a slide in `dir`, or null. Up and down are done on the turned board. */
function go(r: Rows, turned: Rows, dir: number): { rows: Rows; gained: number } | null {
  const table = dir === 0 || dir === 3 ? left : right;
  const from = dir === 0 || dir === 2 ? turned : r;
  const to = [table[from[0]], table[from[1]], table[from[2]], table[from[3]]] as Rows;
  if (to[0] === from[0] && to[1] === from[1] && to[2] === from[2] && to[3] === from[3]) return null;
  return { rows: from === r ? to : turn(to), gained: gain[from[0]] + gain[from[1]] + gain[from[2]] + gain[from[3]] };
}

function best(r: Rows, depth: number): number {
  const turned = turn(r);
  let top = LOST;
  for (let d = 0; d < 4; d++) {
    const s = go(r, turned, d);
    if (s) top = Math.max(top, POINTS * s.gained + chance(s.rows, depth));
  }
  return top;
}

/** Average over every tile that could appear next. */
function chance(r: Rows, depth: number): number {
  if (depth === 0) return value(r);
  let sum = 0;
  let n = 0;
  for (let y = 0; y < 4; y++) {
    for (let s = 0; s < 16; s += 4) {
      if ((r[y] >> s) & 15) continue;
      n++;
      const was = r[y];
      r[y] = was | (1 << s);
      sum += 0.9 * best(r, depth - 1);
      r[y] = was | (2 << s);
      sum += 0.1 * best(r, depth - 1);
      r[y] = was;
    }
  }
  return sum / n;
}

export type Level = 'easy' | 'medium' | 'hard';
export interface Choice {
  dir: Dir;
  /** What it makes of each direction, 0 to 1 against the best. Null can't move. */
  rate: (number | null)[];
}

/** Sees only its own board, never the seed. */
export function choose(b: Board, level: Level, rng: () => number = Math.random): Choice | null {
  tables();
  const r = pack(b);
  const turned = turn(r);
  const depth = level === 'hard' ? 2 : 0;
  const scores = [0, 1, 2, 3].map((d) => {
    const s = go(r, turned, d);
    if (!s) return null;
    // Easy takes the biggest merge on offer. Medium judges the board each slide
    // leaves. Hard also plays out the next two tiles.
    return level === 'easy' ? s.gained + rng() : POINTS * s.gained + chance(s.rows, depth);
  });
  const live = scores.filter((s) => s !== null);
  if (!live.length) return null;
  const top = Math.max(...live);
  const spread = level === 'easy' ? 8 : 700;
  return { dir: scores.indexOf(top) as Dir, rate: scores.map((s) => (s === null ? null : Math.exp((s - top) / spread))) };
}

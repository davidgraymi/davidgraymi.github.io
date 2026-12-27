/**
 * Reversi rules, a pattern evaluation and the search that uses it. Shared by the
 * browser (in a worker) and the trainer (scripts/reversi/train.mjs).
 *
 * The board is 64 cells, row by row: 0 empty, 1 dark, 2 light. Dark moves first.
 */
export type Player = 1 | 2;
export type Board = Uint8Array;
export const other = (p: Player) => (3 - p) as Player;

const RAYS: number[][][] = Array.from({ length: 64 }, (_, c) => {
  const x = c % 8;
  const y = c >> 3;
  const rays: number[][] = [];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
    const ray: number[] = [];
    for (let i = x + dx, j = y + dy; i >= 0 && j >= 0 && i < 8 && j < 8; i += dx, j += dy) ray.push(j * 8 + i);
    if (ray.length > 1) rays.push(ray);
  }
  return rays;
});

export function start(): Board {
  const b = new Uint8Array(64);
  b[27] = b[36] = 2;
  b[28] = b[35] = 1;
  return b;
}

/** The discs that playing `c` would turn over. Empty if the move is illegal. */
export function flips(b: Board, c: number, p: Player): number[] {
  if (b[c]) return [];
  const o = 3 - p;
  const out: number[] = [];
  for (const ray of RAYS[c]) {
    if (b[ray[0]] !== o) continue;
    let i = 1;
    while (i < ray.length && b[ray[i]] === o) i++;
    if (i < ray.length && b[ray[i]] === p) for (let k = 0; k < i; k++) out.push(ray[k]);
  }
  return out;
}

export interface Move {
  cell: number;
  flips: number[];
}
export function moves(b: Board, p: Player): Move[] {
  const out: Move[] = [];
  for (let c = 0; c < 64; c++) {
    const f = flips(b, c, p);
    if (f.length) out.push({ cell: c, flips: f });
  }
  return out;
}
export function play(b: Board, m: Move, p: Player) {
  b[m.cell] = p;
  for (const c of m.flips) b[c] = p;
}
function undo(b: Board, m: Move, p: Player) {
  b[m.cell] = 0;
  for (const c of m.flips) b[c] = 3 - p;
}
export function count(b: Board): [number, number] {
  let d = 0;
  let l = 0;
  for (const v of b) {
    if (v === 1) d++;
    else if (v === 2) l++;
  }
  return [d, l];
}

// ---- pattern evaluation ----
/** One table of weights per shape; every copy of the shape on the board looks up the same table. */
const at = (x: number, y: number) => y * 8 + x;
const line = (f: (i: number) => number, n = 8) => Array.from({ length: n }, (_, i) => f(i));
const SHAPES: number[][] = [
  line((i) => at(i, 0)), // edge
  line((i) => at(i, 1)),
  line((i) => at(i, 2)),
  line((i) => at(i, 3)),
  line((i) => at(i, i)), // long diagonal
  line((i) => at(i + 1, i), 7),
  line((i) => at(i + 2, i), 6),
  line((i) => at(i + 3, i), 5),
  line((i) => at(i + 4, i), 4),
  [at(0, 0), at(1, 0), at(2, 0), at(0, 1), at(1, 1), at(2, 1), at(0, 2), at(1, 2), at(2, 2)], // corner
];
const SYMMETRIES = [0, 1, 2, 3, 4, 5, 6, 7].map((s) => (c: number) => {
  let x = c % 8;
  let y = c >> 3;
  if (s & 1) x = 7 - x;
  if (s & 2) y = 7 - y;
  if (s & 4) [x, y] = [y, x];
  return at(x, y);
});
interface Pattern {
  offset: number;
  cells: number[];
}
const PATTERNS: Pattern[] = [];
let size = 0;
for (const shape of SHAPES) {
  const seen = new Set<string>();
  for (const s of SYMMETRIES) {
    const cells = shape.map(s);
    const id = [...cells].sort((a, b) => a - b).join();
    if (seen.has(id)) continue;
    seen.add(id);
    PATTERNS.push({ offset: size, cells });
  }
  size += 3 ** shape.length;
}
export const TABLE = size;
/** Separate tables for the opening, middle and end: what is good changes as the board fills. */
export const STAGES = 3;
export const PARAMS = TABLE * STAGES + STAGES;
export const stage = (discs: number) => (discs <= 24 ? 0 : discs <= 44 ? 1 : 2);

/** Weight indices that are on for this position, seen by `p`. */
export function active(b: Board, p: Player, discs: number, out: Int32Array): number {
  const base = stage(discs) * TABLE;
  let n = 0;
  for (const { offset, cells } of PATTERNS) {
    let k = 0;
    for (const c of cells) k = k * 3 + (b[c] === 0 ? 0 : b[c] === p ? 1 : 2);
    out[n++] = base + offset + k;
  }
  out[n++] = TABLE * STAGES + stage(discs); // worth of having the move
  return n;
}
export const ACTIVE = PATTERNS.length + 1;
const scratch = new Int32Array(ACTIVE);

/** Expected final disc difference for `p`, who is about to move, divided by 64. */
export function evaluate(w: ArrayLike<number>, b: Board, p: Player, discs: number): number {
  const n = active(b, p, discs, scratch);
  let s = 0;
  for (let i = 0; i < n; i++) s += w[scratch[i]];
  return Math.tanh(s);
}

// ---- search ----
/** Corners first, then edges; the squares that give corners away last. */
const ORDER = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((y) =>
  [0, 1, 2, 3, 4, 5, 6, 7].map((x) => {
    const ex = Math.min(x, 7 - x);
    const ey = Math.min(y, 7 - y);
    if (ex + ey === 0) return 100;
    if (ex <= 1 && ey <= 1) return -50;
    return ex === 0 || ey === 0 ? 20 : ex === 1 || ey === 1 ? -5 : 5;
  }),
);

class Timeout extends Error {}

export interface Scored {
  cell: number;
  /** Expected margin in discs, for the side to move. */
  margin: number;
}
export interface Result {
  best: number;
  scores: Scored[];
  depth: number;
  /** True once the search has reached the end of the game: the margins are facts. */
  exact: boolean;
  nodes: number;
}

export interface Options {
  depth: number;
  endgame: number;
  ms: number;
  /** Play any move within this many discs of the best, at random, so no two games go the same way. */
  loose?: number;
  rand?: () => number;
}

/** Iterative deepening alpha-beta. Every legal move gets its own score, for the overlay. */
export function search(w: ArrayLike<number>, board: Board, p: Player, { depth, endgame, ms, loose = 0, rand = Math.random }: Options): Result {
  const b = board.slice();
  const [d0, l0] = count(b);
  const empties = 64 - d0 - l0;
  const deadline = performance.now() + ms;
  let nodes = 0;

  function solve(p: Player, left: number, discs: number, alpha: number, beta: number, passed: boolean): number {
    if ((++nodes & 1023) === 0 && performance.now() > deadline) throw new Timeout();
    if (left === 0 && discs < 64) return evaluate(w, b, p, discs);
    const ms = moves(b, p);
    if (!ms.length) {
      if (passed || discs === 64) {
        const [d, l] = count(b);
        const diff = p === 1 ? d - l : l - d;
        return diff / 64 + Math.sign(diff) * 1e-3;
      }
      return -solve(other(p), left, discs, -beta, -alpha, true);
    }
    if (ms.length > 1 && left > 1) ms.sort((a, z) => ORDER[z.cell] - ORDER[a.cell]);
    let best = -Infinity;
    for (const m of ms) {
      play(b, m, p);
      const v = -solve(other(p), left - 1, discs + 1, -beta, -alpha, false);
      undo(b, m, p);
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }

  const legal = moves(b, p);
  const target = empties <= endgame ? empties : Math.min(depth, empties);
  let result: Result = { best: legal[0]?.cell ?? -1, scores: [], depth: 0, exact: false, nodes: 0 };
  let order = legal;
  for (let d = Math.min(2, target); d <= target; d = d < target && d + 2 > target ? target : d + 2) {
    try {
      const scored = order.map((m) => {
        play(b, m, p);
        const v = -solve(other(p), d - 1, d0 + l0 + 1, -Infinity, Infinity, false);
        undo(b, m, p);
        return { m, v };
      });
      scored.sort((a, z) => z.v - a.v);
      order = scored.map((s) => s.m);
      // Once the end is solved, only a move that is just as good will do.
      const near = scored.filter((s) => s.v >= scored[0].v - (d >= empties ? 0 : loose / 64));
      result = {
        best: near[Math.floor(rand() * near.length)].m.cell,
        scores: scored.map(({ m, v }) => ({ cell: m.cell, margin: Math.max(-64, Math.min(64, v * 64)) })),
        depth: d,
        exact: d >= empties,
        nodes,
      };
    } catch (e) {
      if (!(e instanceof Timeout)) throw e;
      break;
    }
    if (d === target) break;
  }
  result.nodes = nodes;
  return result;
}

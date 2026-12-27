/**
 * Checkers (English draughts): rules, a learned evaluation and the search that
 * uses it. Shared by the browser (in a worker) and the trainer
 * (scripts/checkers/train.mjs).
 *
 * Only the 32 dark squares exist. Square s is on row s >> 2, counted from the
 * top. Pieces: 1 dark man, 2 light man, 3 dark king, 4 light king. Dark starts at
 * the bottom, moves up, and goes first.
 */
export type Player = 1 | 2;
export type Board = Uint8Array;
export const other = (p: Player) => (3 - p) as Player;
export const owner = (v: number) => (v === 0 ? 0 : v & 1 ? 1 : 2);
export const isKing = (v: number) => v > 2;

export const rowOf = (s: number) => s >> 2;
export const colOf = (s: number) => (s & 3) * 2 + (rowOf(s) % 2 === 0 ? 1 : 0);
export const squareAt = (r: number, c: number) => (r < 0 || c < 0 || r > 7 || c > 7 || (r + c) % 2 === 0 ? -1 : r * 4 + (c >> 1));

/** For each square: up-left, up-right, down-left, down-right as [next, landing]. */
const JUMPS = Array.from({ length: 32 }, (_, s) =>
  [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([dr, dc]) => [squareAt(rowOf(s) + dr, colOf(s) + dc), squareAt(rowOf(s) + 2 * dr, colOf(s) + 2 * dc)] as const),
);
const DIRS_FOR = [[], [0, 1], [2, 3], [0, 1, 2, 3], [0, 1, 2, 3]];
const crownRow = (p: Player) => (p === 1 ? 0 : 7);

export interface Move {
  /** Every square the piece touches, start first. */
  path: number[];
  captured: number[];
}

export function start(): Board {
  const b = new Uint8Array(32);
  b.fill(2, 0, 12);
  b.fill(1, 20, 32);
  return b;
}

function jumpsFrom(b: Board, s: number, v: number, path: number[], captured: number[], out: Move[]) {
  const p = owner(v);
  let extended = false;
  for (const d of DIRS_FOR[v]) {
    const [over, land] = JUMPS[s][d];
    if (land < 0 || (b[land] && land !== path[0])) continue;
    const t = b[over];
    if (!t || owner(t) === p || captured.includes(over)) continue;
    extended = true;
    path.push(land);
    captured.push(over);
    // A man that reaches the far row is crowned and its move ends there.
    if (!isKing(v) && rowOf(land) === crownRow(p as Player)) out.push({ path: path.slice(), captured: captured.slice() });
    else jumpsFrom(b, land, v, path, captured, out);
    path.pop();
    captured.pop();
  }
  if (!extended && captured.length) out.push({ path: path.slice(), captured: captured.slice() });
}

/** Legal moves. If any capture exists, only captures are legal, and each must be finished. */
export function moves(b: Board, p: Player): Move[] {
  const caps: Move[] = [];
  for (let s = 0; s < 32; s++) if (owner(b[s]) === p) jumpsFrom(b, s, b[s], [s], [], caps);
  if (caps.length) return caps;
  const out: Move[] = [];
  for (let s = 0; s < 32; s++) {
    if (owner(b[s]) !== p) continue;
    for (const d of DIRS_FOR[b[s]]) {
      const n = JUMPS[s][d][0];
      if (n >= 0 && !b[n]) out.push({ path: [s, n], captured: [] });
    }
  }
  return out;
}

export function apply(b: Board, m: Move): Board {
  const n = b.slice();
  const from = m.path[0];
  const to = m.path[m.path.length - 1];
  const v = n[from];
  n[from] = 0;
  for (const c of m.captured) n[c] = 0;
  n[to] = !isKing(v) && rowOf(to) === crownRow(owner(v) as Player) ? v + 2 : v;
  return n;
}
/** Does this move reset the 40-move draw count? */
export const isProgress = (b: Board, m: Move) => m.captured.length > 0 || !isKing(b[m.path[0]]);
export const keyOf = (b: Board, p: Player) => b.join('') + p;
/** Moves by each side without a capture or a man moving before it's a draw. */
export const DRAW_PLIES = 80;

// ---- learned evaluation ----
// 32 weights for a man on each square, 32 for a king, plus four counts. The light
// side reads the same tables with the board turned around.
export const PARAMS = 64 + 4;
export const EXTRAS = ['pieces when ahead', 'safe men', 'moves available', 'the move'] as const;

export function features(b: Board, p: Player, out: Float64Array = new Float64Array(PARAMS)): Float64Array {
  out.fill(0);
  let mine = 0;
  let theirs = 0;
  let guarded = 0;
  let free = 0;
  for (let s = 0; s < 32; s++) {
    const v = b[s];
    if (!v) continue;
    const o = owner(v);
    const sign = o === p ? 1 : -1;
    if (sign > 0) mine++;
    else theirs++;
    out[(isKing(v) ? 32 : 0) + (o === 1 ? s : 31 - s)] += sign;
    let holes = 0;
    for (let d = 0; d < 4; d++) {
      const n = JUMPS[s][d][0];
      if (n >= 0 && !b[n]) {
        holes++;
        if (isKing(v) || (o === 1 ? d < 2 : d > 1)) free += sign;
      }
    }
    if (holes === 0) guarded += sign;
  }
  out[64] = ((mine - theirs) * 4) / Math.max(1, mine + theirs);
  out[65] = guarded / 4;
  out[66] = free / 10;
  out[67] = 1;
  return out;
}
const scratch = new Float64Array(PARAMS);
/** Expected result for `p`, who is about to move: -1 loses, 1 wins. */
export function evaluate(w: ArrayLike<number>, b: Board, p: Player): number {
  features(b, p, scratch);
  let s = 0;
  for (let i = 0; i < PARAMS; i++) s += w[i] * scratch[i];
  return Math.tanh(s);
}

// ---- search ----
class Timeout extends Error {}
export interface Result {
  best: Move;
  /** Expected result for the side to move, -1 to 1. */
  value: number;
  /** The line it expects, starting with `best`. */
  line: Move[];
  depth: number;
  nodes: number;
}

export interface Options {
  depth: number;
  ms: number;
  seen?: string[];
  /** Play any move this close to the best, at random, so no two games go the same way. */
  loose?: number;
  rand?: () => number;
}

/** Iterative deepening alpha-beta. Captures never end the search mid-exchange. */
export function search(w: ArrayLike<number>, b: Board, p: Player, { depth, ms, seen = [], loose = 0, rand = Math.random }: Options): Result {
  const deadline = performance.now() + ms;
  const table = new Map<string, { d: number; v: number; flag: number; best: number }>();
  const repeats = new Set(seen);
  let nodes = 0;
  let root: { v: number; line: Move[] }[] = [];

  function solve(b: Board, p: Player, left: number, ply: number, alpha: number, beta: number): { v: number; line: Move[] } {
    if ((++nodes & 511) === 0 && performance.now() > deadline) throw new Timeout();
    const legal = moves(b, p);
    if (!legal.length) return { v: -2 + ply * 0.001, line: [] };
    if (left <= 0 && !legal[0].captured.length) return { v: evaluate(w, b, p), line: [] };
    const key = keyOf(b, p);
    if (ply && repeats.has(key)) return { v: 0, line: [] };
    const hit = table.get(key);
    if (ply && hit && hit.d >= left) {
      if (hit.flag === 0 || (hit.flag === 1 && hit.v >= beta) || (hit.flag === 2 && hit.v <= alpha)) return { v: hit.v, line: legal[hit.best] ? [legal[hit.best]] : [] };
    }
    const order = legal.map((_, i) => i);
    if (hit) order.sort((x, y) => Number(y === hit.best) - Number(x === hit.best) || legal[y].captured.length - legal[x].captured.length);
    else order.sort((x, y) => legal[y].captured.length - legal[x].captured.length);
    let best = -Infinity;
    let bi = order[0];
    let line: Move[] = [];
    let a = alpha;
    if (!ply) root = [];
    for (const i of order) {
      // At the root the window stays open by `loose`, so near-best moves get true scores too.
      const r = solve(apply(b, legal[i]), other(p), left - 1, ply + 1, -beta, ply ? -a : loose - a);
      if (!ply) root.push({ v: -r.v, line: [legal[i], ...r.line] });
      if (-r.v > best) {
        best = -r.v;
        bi = i;
        line = [legal[i], ...r.line];
      }
      a = Math.max(a, best);
      if (a >= beta) break;
    }
    table.set(key, { d: left, v: best, flag: best >= beta ? 1 : best <= alpha ? 2 : 0, best: bi });
    return { v: best, line };
  }

  const first = moves(b, p)[0];
  let result: Result = { best: first, value: 0, line: [first], depth: 0, nodes: 0 };
  for (let d = 1; d <= depth; d++) {
    try {
      const top = solve(b, p, d, 0, -Infinity, Infinity);
      // A forced result is never traded for a near miss.
      const near = Math.abs(top.v) > 1.5 ? [top] : root.filter((r) => r.v > top.v - loose);
      const r = near.length ? near[Math.floor(rand() * near.length)] : top;
      result = { best: r.line[0], value: Math.max(-1, Math.min(1, r.v)), line: r.line, depth: d, nodes };
      if (Math.abs(r.v) > 1.5) break; // found a forced result
    } catch (e) {
      if (!(e instanceof Timeout)) throw e;
      break;
    }
  }
  result.nodes = nodes;
  return result;
}

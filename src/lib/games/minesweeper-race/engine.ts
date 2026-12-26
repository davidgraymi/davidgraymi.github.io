// Rules and solver for "Minesweeper race". No imports, so the tests can load it
// in Node. Every board can be finished by reasoning alone: `deal` keeps dealing
// until the solver gets through one without a guess.

export const W = 9;
export const H = 10;
export const CELLS = W * H;
export const MINES = 15;

/** What one side can see: a number from 0 to 8, or hidden. */
export const HIDDEN = -1;
export type Seen = Int8Array;
export interface Deal {
  mines: Uint8Array;
  /** The square both sides start from, already opened. */
  first: number;
}

export const AROUND = Array.from({ length: CELLS }, (_, c) => {
  const out: number[] = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const x = (c % W) + dx;
    const y = Math.floor(c / W) + dy;
    if ((dx || dy) && x >= 0 && x < W && y >= 0 && y < H) out.push(y * W + x);
  }
  return out;
});
export const name = (c: number) => 'abcdefghi'[c % W] + (Math.floor(c / W) + 1);

/** Open a square, and everything next to a 0. Returns what opened; the caller checks for a mine. */
export function open(mines: Uint8Array, seen: Seen, cell: number): number[] {
  const out: number[] = [];
  const todo = [cell];
  while (todo.length) {
    const c = todo.pop()!;
    if (seen[c] !== HIDDEN) continue;
    seen[c] = AROUND[c].reduce((n, d) => n + mines[d], 0);
    out.push(c);
    if (!seen[c]) todo.push(...AROUND[c]);
  }
  return out;
}

export const blank = (): Seen => new Int8Array(CELLS).fill(HIDDEN);
/** Safe squares still hidden. */
export const left = (seen: Seen) => seen.reduce((n, v) => n + Number(v === HIDDEN), 0) - MINES;

export interface Step {
  safe: number[];
  mines: number[];
  /** The numbers it used. */
  from: number[];
  /** 1: one number. 2: two numbers compared. 3: every layout, or the mine count. */
  tier: 1 | 2 | 3;
  why: string;
}

const squares = (n: number) => (n === 1 ? 'one hidden square' : `${n} hidden squares`);
const mineCount = (n: number) => (n === 1 ? '1 mine' : `${n} mines`);

/**
 * The simplest thing that follows from what is visible. `known` marks mines it has
 * already worked out. Null when nothing follows, which never happens on a dealt board.
 */
export function deduce(seen: Seen, known: Uint8Array): Step | null {
  // Each number that still says something: which hidden squares, how many mines.
  const facts: { at: number; cells: number[]; n: number }[] = [];
  for (let c = 0; c < CELLS; c++) {
    if (seen[c] <= 0) continue;
    const cells = AROUND[c].filter((d) => seen[d] === HIDDEN && !known[d]);
    if (!cells.length) continue;
    const n = seen[c] - AROUND[c].reduce((k, d) => k + known[d], 0);
    facts.push({ at: c, cells, n });
  }
  for (const f of facts) {
    if (f.n === 0) return { safe: f.cells, mines: [], from: [f.at], tier: 1, why: `The ${seen[f.at]} at ${name(f.at)} already touches ${mineCount(seen[f.at])}, so its other squares are safe.` };
    if (f.n === f.cells.length) return { safe: [], mines: f.cells, from: [f.at], tier: 1, why: `The ${seen[f.at]} at ${name(f.at)} needs ${f.n} more and touches only ${squares(f.n)}. ${f.n === 1 ? "It's a mine." : 'All are mines.'}` };
  }
  // Take away the squares two numbers share and see what is left for the rest.
  for (const a of facts) for (const b of facts) {
    if (a === b) continue;
    const only = b.cells.filter((c) => !a.cells.includes(c));
    if (!only.length || only.length === b.cells.length) continue;
    const pair = `the ${seen[a.at]} at ${name(a.at)} and the ${seen[b.at]} at ${name(b.at)}`;
    // Everything a touches is in b, and they need the same number of mines.
    if (only.length === b.cells.length - a.cells.length && a.n === b.n) return { safe: only, mines: [], from: [a.at, b.at], tier: 2, why: `Compare ${pair}. They share the same ${mineCount(a.n)}, so the rest are safe.` };
    // b needs so many more than a that every extra square must be one.
    if (b.n - a.n === only.length) return { safe: [], mines: only, from: [a.at, b.at], tier: 2, why: `Compare ${pair}. The difference has to be ${only.length === 1 ? 'a mine' : 'mines'}.` };
  }
  return tryAll(seen, known, facts);
}

/** Lists the layouts that fit each connected group of numbers and keeps what they all agree on. */
function tryAll(seen: Seen, known: Uint8Array, facts: { at: number; cells: number[]; n: number }[]): Step | null {
  let budget = 200_000;
  const minesLeft = MINES - known.reduce((n, k) => n + k, 0);
  const hidden = [...seen.keys()].filter((c) => seen[c] === HIDDEN && !known[c]);
  const edge = new Set(facts.flatMap((f) => f.cells));
  let fewest = 0;
  const todo = new Set(facts);
  while (todo.size) {
    // One group of facts linked by shared squares.
    const [first] = todo;
    todo.delete(first);
    const group = [first];
    const cells = [...first.cells];
    for (let i = 0; i < group.length; i++) for (const f of [...todo]) {
      if (!f.cells.some((c) => group[i].cells.includes(c))) continue;
      todo.delete(f);
      group.push(f);
      for (const c of f.cells) if (!cells.includes(c)) cells.push(c);
    }
    const need = group.map((f) => f.n);
    const room = group.map((f) => f.cells.length);
    const touching = new Map(cells.map((c) => [c, group.flatMap((f, i) => (f.cells.includes(c) ? [i] : []))]));
    const value = new Uint8Array(cells.length);
    const mineIn = new Uint32Array(cells.length);
    let fits = 0;
    let least = Infinity;
    const walk = (i: number, used: number) => {
      if (budget-- <= 0 || used > minesLeft) return;
      if (i === cells.length) {
        fits++;
        least = Math.min(least, used);
        value.forEach((v, k) => (mineIn[k] += v));
        return;
      }
      const t = touching.get(cells[i])!;
      for (const v of [0, 1]) {
        let ok = true;
        for (const f of t) {
          need[f] -= v;
          room[f]--;
          if (need[f] < 0 || need[f] > room[f]) ok = false;
        }
        value[i] = v;
        if (ok) walk(i + 1, used + v);
        for (const f of t) {
          need[f] += v;
          room[f]++;
        }
      }
      value[i] = 0;
    };
    walk(0, 0);
    if (budget <= 0 || !fits) return null;
    fewest += least;
    const safe = cells.filter((_, k) => mineIn[k] === 0);
    const mines = cells.filter((_, k) => mineIn[k] === fits);
    if (safe.length || mines.length) {
      const near = group.filter((f) => f.cells.some((c) => safe.includes(c) || mines.includes(c))).map((f) => f.at);
      return { safe, mines, from: near, tier: 3, why: `${fits === 1 ? 'Only one layout fits' : `All ${fits.toLocaleString('en-US')} layouts that fit`} these numbers${fits === 1 ? '' : ' agree here'}.` };
    }
  }
  const inland = hidden.filter((c) => !edge.has(c));
  if (inland.length && fewest === minesLeft) return { safe: inland, mines: [], from: [], tier: 3, why: `Only ${mineCount(minesLeft)} left, and the numbers account for ${minesLeft === 1 ? 'it' : 'all of them'}. Everything else is safe.` };
  return null;
}

/** Can this be finished from its first square without guessing? */
export function solvable({ mines, first }: Deal): boolean {
  const seen = blank();
  const known = new Uint8Array(CELLS);
  open(mines, seen, first);
  while (left(seen) > 0) {
    const s = deduce(seen, known);
    if (!s) return false;
    s.mines.forEach((c) => (known[c] = 1));
    s.safe.forEach((c) => open(mines, seen, c));
  }
  return true;
}

export function deal(rng: () => number = Math.random): Deal {
  for (;;) {
    const first = (3 + Math.floor(rng() * (H - 6))) * W + 3 + Math.floor(rng() * (W - 6));
    const spots = [...Array(CELLS).keys()].filter((c) => c !== first && !AROUND[first].includes(c));
    const mines = new Uint8Array(CELLS);
    for (let i = 0; i < MINES; i++) {
      const j = i + Math.floor(rng() * (spots.length - i));
      [spots[i], spots[j]] = [spots[j], spots[i]];
      mines[spots[i]] = 1;
    }
    const d = { mines, first };
    const seen = blank();
    // An opening that clears half the board would make a short race.
    if (open(mines, seen, first).length <= 30 && solvable(d)) return d;
  }
}

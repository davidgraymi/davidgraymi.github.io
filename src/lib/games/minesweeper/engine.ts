// Rules and solver for Minesweeper. No imports, so the tests can load it in Node.
// Every board can be finished by reasoning alone: `deal` moves mines around until
// the solver gets through without a guess.

export type Size = 'easy' | 'medium' | 'hard';
/** The three classic boards. */
export const SIZES: Record<Size, { w: number; h: number; mines: number }> = {
  easy: { w: 9, h: 9, mines: 10 },
  medium: { w: 16, h: 16, mines: 40 },
  hard: { w: 30, h: 16, mines: 99 },
};

export interface Grid {
  w: number;
  h: number;
  cells: number;
  mines: number;
  /** The squares touching each square. */
  around: number[][];
  /** The squares within two steps, itself included: the only ones that can share a neighbor with it. */
  near: number[][];
}

/** `upright` turns a wide board on its side, for a phone. */
export function grid(size: Size, upright = false): Grid {
  const { w, h, mines } = SIZES[size];
  return upright && w > h ? board(h, w, mines) : board(w, h, mines);
}

export function board(w: number, h: number, mines: number): Grid {
  const cells = w * h;
  const within = (reach: number, self: boolean) =>
    Array.from({ length: cells }, (_, c) => {
      const out: number[] = [];
      for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
        const x = (c % w) + dx;
        const y = Math.floor(c / w) + dy;
        if ((dx || dy || self) && x >= 0 && x < w && y >= 0 && y < h) out.push(y * w + x);
      }
      return out;
    });
  return { w, h, cells, mines, around: within(1, false), near: within(2, true) };
}

/** What one side can see: a number from 0 to 8, or hidden. */
export const HIDDEN = -1;
export type Seen = Int8Array;
export interface Deal {
  mines: Uint8Array;
  /** The square the board was dealt around. Always clear, and so are its neighbors. */
  first: number;
}

/** Columns are letters (aa follows z), rows are numbers. */
export const name = (g: Grid, c: number) => {
  const x = c % g.w;
  return (x > 25 ? 'a' : '') + String.fromCharCode(97 + (x % 26)) + (Math.floor(c / g.w) + 1);
};

/** Open a square, and everything next to a 0. Returns what opened; the caller checks for a mine. */
export function open(g: Grid, mines: Uint8Array, seen: Seen, cell: number): number[] {
  const out: number[] = [];
  const todo = [cell];
  while (todo.length) {
    const c = todo.pop()!;
    if (seen[c] !== HIDDEN) continue;
    seen[c] = g.around[c].reduce((n, d) => n + mines[d], 0);
    out.push(c);
    if (!seen[c]) todo.push(...g.around[c]);
  }
  return out;
}

export const blank = (g: Grid): Seen => new Int8Array(g.cells).fill(HIDDEN);
/** Safe squares still hidden. */
export const left = (g: Grid, seen: Seen) => seen.reduce((n, v) => n + Number(v === HIDDEN), 0) - g.mines;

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
 * already worked out. Null when nothing follows, or when a group of numbers has too
 * many layouts to list.
 */
export function deduce(g: Grid, seen: Seen, known: Uint8Array): Step | null {
  // Each number that still says something: which hidden squares, how many mines.
  const facts: { at: number; cells: number[]; n: number }[] = [];
  const factAt: (typeof facts)[number][] = [];
  for (let c = 0; c < g.cells; c++) {
    if (seen[c] <= 0) continue;
    const cells = g.around[c].filter((d) => seen[d] === HIDDEN && !known[d]);
    if (!cells.length) continue;
    const n = seen[c] - g.around[c].reduce((k, d) => k + known[d], 0);
    facts.push((factAt[c] = { at: c, cells, n }));
  }
  for (const f of facts) {
    if (f.n === 0) return { safe: f.cells, mines: [], from: [f.at], tier: 1, why: `The ${seen[f.at]} at ${name(g, f.at)} already touches ${mineCount(seen[f.at])}, so its other squares are safe.` };
    if (f.n === f.cells.length) return { safe: [], mines: f.cells, from: [f.at], tier: 1, why: `The ${seen[f.at]} at ${name(g, f.at)} needs ${f.n} more and touches only ${squares(f.n)}. ${f.n === 1 ? "It's a mine." : 'All are mines.'}` };
  }
  // Take away the squares two numbers share and see what is left for the rest.
  for (const a of facts) for (const c of g.near[a.at]) {
    const b = factAt[c];
    if (!b || a === b) continue;
    const only = b.cells.filter((c) => !a.cells.includes(c));
    if (!only.length || only.length === b.cells.length) continue;
    const pair = `the ${seen[a.at]} at ${name(g, a.at)} and the ${seen[b.at]} at ${name(g, b.at)}`;
    // Everything a touches is in b, and they need the same number of mines.
    if (only.length === b.cells.length - a.cells.length && a.n === b.n) return { safe: only, mines: [], from: [a.at, b.at], tier: 2, why: `Compare ${pair}. They share the same ${mineCount(a.n)}, so the rest are safe.` };
    // b needs so many more than a that every extra square must be one.
    if (b.n - a.n === only.length) return { safe: [], mines: only, from: [a.at, b.at], tier: 2, why: `Compare ${pair}. The difference has to be ${only.length === 1 ? 'a mine' : 'mines'}.` };
  }
  return tryAll(g, seen, known, facts);
}

/** Lists the layouts that fit each connected group of numbers and keeps what they all agree on. */
function tryAll(g: Grid, seen: Seen, known: Uint8Array, facts: { at: number; cells: number[]; n: number }[]): Step | null {
  const minesLeft = g.mines - known.reduce((n, k) => n + k, 0);
  const hidden = [...seen.keys()].filter((c) => seen[c] === HIDDEN && !known[c]);
  const edge = new Set(facts.flatMap((f) => f.cells));
  let fewest = 0;
  let counted = true;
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
    let budget = 200_000;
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
    if (budget <= 0 || !fits) {
      counted = false; // too many layouts here, but another group may still say something
      continue;
    }
    fewest += least;
    const safe = cells.filter((_, k) => mineIn[k] === 0);
    const mines = cells.filter((_, k) => mineIn[k] === fits);
    if (safe.length || mines.length) {
      const near = group.filter((f) => f.cells.some((c) => safe.includes(c) || mines.includes(c))).map((f) => f.at);
      return { safe, mines, from: near, tier: 3, why: `${fits === 1 ? 'Only one layout fits' : `All ${fits.toLocaleString('en-US')} layouts that fit`} these numbers${fits === 1 ? '' : ' agree here'}.` };
    }
  }
  const inland = hidden.filter((c) => !edge.has(c));
  if (counted && inland.length && fewest === minesLeft) return { safe: inland, mines: [], from: [], tier: 3, why: `Only ${mineCount(minesLeft)} left, and the numbers account for ${minesLeft === 1 ? 'it' : 'all of them'}. Everything else is safe.` };
  return null;
}

/** Play a board from its first square without guessing. `seen` and `known` are how far it got. */
export function solve(g: Grid, { mines, first }: Deal) {
  const seen = blank(g);
  const known = new Uint8Array(g.cells);
  open(g, mines, seen, first);
  // The one-number steps, over and over: deduce() would find them too, one at a time.
  const sweep = () => {
    let any = false;
    for (let c = 0; c < g.cells; c++) {
      if (seen[c] <= 0) continue;
      let hidden = 0;
      let n = seen[c];
      for (const d of g.around[c]) {
        if (known[d]) n--;
        else if (seen[d] === HIDDEN) hidden++;
      }
      if (!hidden || (n && n !== hidden)) continue;
      any = true;
      for (const d of g.around[c]) {
        if (known[d] || seen[d] !== HIDDEN) continue;
        if (n) known[d] = 1;
        else open(g, mines, seen, d);
      }
    }
    return any;
  };
  while (left(g, seen) > 0) {
    if (sweep()) continue;
    const s = deduce(g, seen, known);
    if (!s) break;
    s.mines.forEach((c) => (known[c] = 1));
    s.safe.forEach((c) => open(g, mines, seen, c));
  }
  return { seen, known, left: left(g, seen) };
}

/**
 * A board that can be finished from `first` without guessing. Hardly any random
 * expert board can, so where the solver gets stuck, one of the mines in its way
 * moves somewhere it hasn't reached, and the solver starts over.
 */
export function deal(g: Grid, first: number, rng: () => number = Math.random): Deal {
  const pick = (a: number[]) => a[Math.floor(rng() * a.length)];
  for (;;) {
    const spots = [...Array(g.cells).keys()].filter((c) => c !== first && !g.around[first].includes(c));
    const mines = new Uint8Array(g.cells);
    for (let i = 0; i < g.mines; i++) {
      const j = i + Math.floor(rng() * (spots.length - i));
      [spots[i], spots[j]] = [spots[j], spots[i]];
      mines[spots[i]] = 1;
    }
    let at = { mines, first };
    let got = solve(g, at);
    for (let tries = 0; got.left && tries < 60; tries++) {
      const hidden = [...got.seen.keys()].filter((c) => got.seen[c] === HIDDEN && !got.known[c]);
      const edge = hidden.filter((c) => at.mines[c] && g.around[c].some((d) => got.seen[d] !== HIDDEN));
      const free = hidden.filter((c) => !at.mines[c]);
      const inland = free.filter((c) => g.around[c].every((d) => got.seen[d] === HIDDEN));
      const from = pick(edge.length ? edge : hidden.filter((c) => at.mines[c]));
      if (from === undefined) break;
      const next = { mines: at.mines.slice(), first };
      next.mines[from] = 0;
      next.mines[pick(inland.length ? inland : free)] = 1;
      const then = solve(g, next);
      if (then.left <= got.left) [at, got] = [next, then];
    }
    // An opening that clears a third of the board would leave a short game.
    if (!got.left && open(g, at.mines, blank(g), first).length <= g.cells / 3) return at;
  }
}

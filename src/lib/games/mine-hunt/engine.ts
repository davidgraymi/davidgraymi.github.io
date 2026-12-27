// Rules and bot for "Mine hunt": Minesweeper turned around. Players take turns on
// one board and want the mines. Everything either side finds is there for both.
import { HIDDEN, board, blank, open, type Grid, type Seen } from '../minesweeper/engine.ts';

/** An odd number of mines, so there is always a winner. */
export const G: Grid = board(12, 12, 31);
export const WIN = (G.mines + 1) / 2;

export interface State {
  seen: Seen;
  /** Mines found so far, by either side. */
  found: Uint8Array;
}
export const fresh = (): State => ({ seen: blank(G), found: new Uint8Array(G.cells) });

/** Mines anywhere at all. Nothing is promised about the first square. */
export function deal(rng: () => number = Math.random): Uint8Array {
  const spots = [...Array(G.cells).keys()];
  const mines = new Uint8Array(G.cells);
  for (let i = 0; i < G.mines; i++) {
    const j = i + Math.floor(rng() * (spots.length - i));
    [spots[i], spots[j]] = [spots[j], spots[i]];
    mines[spots[i]] = 1;
  }
  return mines;
}

export const pickable = ({ seen, found }: State, c: number) => seen[c] === HIDDEN && !found[c];

/** Pick a square. True for a mine, which also means the same side goes again. */
export function pick(mines: Uint8Array, s: State, c: number): boolean {
  if (mines[c]) {
    s.found[c] = 1;
    return true;
  }
  open(G, mines, s.seen, c);
  return false;
}

// ---- the odds ----

const choose: number[][] = [];
for (let n = 0; n <= G.cells; n++) choose.push(Array.from({ length: n + 1 }, (_, k) => (k === 0 || k === n ? 1 : choose[n - 1][k - 1] + choose[n - 1][k])));
const ways = (n: number, k: number) => (k < 0 || k > n ? 0 : choose[n][k]);

/** Hidden squares that touch exactly the same numbers, so they are interchangeable. */
type Block = number[];
interface Cluster {
  blocks: Block[];
  /** By mines used: how many layouts, and the mines in each block summed over them. */
  counts: Map<number, { n: number; inBlock: Float64Array; sample: Uint8Array[]; weights: number[] }>;
}

/** Every layout of each connected group of numbers. Null when one has too many to list. */
function clusters({ seen, found }: State): { all: Cluster[]; inland: number[] } | null {
  const facts: { cells: number[]; n: number }[] = [];
  const touching = new Map<number, number[]>();
  for (let c = 0; c < G.cells; c++) {
    if (seen[c] <= 0) continue;
    const cells = G.around[c].filter((d) => seen[d] === HIDDEN && !found[d]);
    if (!cells.length) continue;
    cells.forEach((d) => touching.set(d, [...(touching.get(d) ?? []), facts.length]));
    facts.push({ cells, n: seen[c] - G.around[c].reduce((k, d) => k + found[d], 0) });
  }
  const inland: number[] = [];
  const blocks = new Map<string, Block>();
  for (let c = 0; c < G.cells; c++) {
    if (seen[c] !== HIDDEN || found[c]) continue;
    const t = touching.get(c);
    if (!t) inland.push(c);
    else blocks.set(t.join(), [...(blocks.get(t.join()) ?? []), c]);
  }
  const byFact: string[][] = facts.map(() => []);
  for (const key of blocks.keys()) for (const f of key.split(',')) byFact[+f].push(key);

  const all: Cluster[] = [];
  const todo = new Set(blocks.keys());
  while (todo.size) {
    // Walk outward from one block, so the numbers fill up early and rule things out.
    const [start] = todo;
    todo.delete(start);
    const keys = [start];
    for (let i = 0; i < keys.length; i++) for (const f of keys[i].split(',')) for (const k of byFact[+f]) if (todo.delete(k)) keys.push(k);
    const mine = keys.map((k) => blocks.get(k)!);
    const links = keys.map((k) => k.split(',').map(Number));
    const need = facts.map((f) => f.n);
    const room = facts.map((f) => f.cells.length);
    const value = new Uint8Array(mine.length);
    const counts: Cluster['counts'] = new Map();
    let budget = 300_000;
    const walk = (i: number, used: number, weight: number) => {
      if (budget-- <= 0) return;
      if (i === mine.length) {
        let at = counts.get(used);
        if (!at) counts.set(used, (at = { n: 0, inBlock: new Float64Array(mine.length), sample: [], weights: [] }));
        at.n += weight;
        value.forEach((v, k) => (at.inBlock[k] += v * weight));
        // Enough to draw from; past that, keep a random mix of early and late ones.
        if (at.sample.length < 60) {
          at.sample.push(value.slice());
          at.weights.push(weight);
        } else if (budget % 7 === 0) {
          const k = budget % 60;
          at.sample[k] = value.slice();
          at.weights[k] = weight;
        }
        return;
      }
      const size = mine[i].length;
      for (const f of links[i]) room[f] -= size;
      for (let v = 0; v <= size; v++) {
        if (links[i].every((f) => need[f] >= v && need[f] - v <= room[f])) {
          for (const f of links[i]) need[f] -= v;
          value[i] = v;
          walk(i + 1, used + v, weight * ways(size, v));
          for (const f of links[i]) need[f] += v;
        }
      }
      for (const f of links[i]) room[f] += size;
    };
    walk(0, 0, 1);
    if (budget <= 0 || !counts.size) return null;
    all.push({ blocks: mine, counts });
  }
  return { all, inland };
}

export interface Odds {
  /** The chance that each square is a mine. 0 for squares already open or found. */
  mine: Float64Array;
  /** Draws a whole board that fits everything visible. Null when the odds are an estimate. */
  draw: ((rng: () => number) => Uint8Array) | null;
}

export function odds(s: State): Odds {
  const mine = new Float64Array(G.cells);
  const minesLeft = G.mines - s.found.reduce((a, b) => a + b, 0);
  const got = clusters(s);
  if (!got) return { mine: guess(s, minesLeft), draw: null };
  const { all, inland } = got;
  // rest[i][m]: ways for clusters i and on, and the squares inland, to use m mines.
  const rest: Float64Array[] = [Float64Array.from({ length: minesLeft + 1 }, (_, m) => ways(inland.length, m))];
  for (const c of [...all].reverse()) {
    const next = new Float64Array(minesLeft + 1);
    for (const [k, { n }] of c.counts) for (let m = k; m <= minesLeft; m++) next[m] += n * rest[0][m - k];
    rest.unshift(next);
  }
  const total = rest[0][minesLeft];
  // before[m]: ways for the clusters already passed to use m.
  let before = new Float64Array(minesLeft + 1);
  before[0] = 1;
  all.forEach((c, i) => {
    const next = new Float64Array(minesLeft + 1);
    for (const [k, at] of c.counts) {
      let others = 0;
      for (let m = 0; m + k <= minesLeft; m++) {
        others += before[m] * rest[i + 1][minesLeft - k - m];
        next[m + k] += before[m] * at.n;
      }
      c.blocks.forEach((b, j) => b.forEach((cell) => (mine[cell] += (at.inBlock[j] / b.length) * (others / total))));
    }
    before = next;
  });
  let expected = 0;
  for (let m = 0; m <= Math.min(minesLeft, inland.length); m++) expected += (m * before[minesLeft - m] * ways(inland.length, m)) / total;
  inland.forEach((c) => (mine[c] = expected / inland.length));

  const draw = (rng: () => number) => {
    const out = Uint8Array.from(s.found);
    const scatter = (cells: number[], n: number) => {
      const from = [...cells];
      while (n-- > 0) out[from.splice(Math.floor(rng() * from.length), 1)[0]] = 1;
    };
    let m = minesLeft;
    all.forEach((c, i) => {
      let r = rng() * rest[i][m];
      let at = [...c.counts.entries()].filter(([k]) => k <= m && rest[i + 1][m - k] > 0);
      const [k, { sample, weights }] = at.find(([k, { n }]) => (r -= n * rest[i + 1][m - k]) < 0) ?? at[at.length - 1];
      let w = rng() * weights.reduce((a, b) => a + b, 0);
      const values = sample.find((_, j) => (w -= weights[j]) < 0) ?? sample[0];
      c.blocks.forEach((b, j) => scatter(b, values[j]));
      m -= k;
    });
    scatter(inland, m);
    return out;
  };
  return { mine, draw };
}

/** The strongest claim any one number makes about each square. */
function guess({ seen, found }: State, minesLeft: number): Float64Array {
  const hidden = [...seen.keys()].filter((c) => seen[c] === HIDDEN && !found[c]);
  const out = new Float64Array(G.cells);
  for (const c of hidden) {
    let top = -1;
    for (const at of G.around[c]) {
      if (seen[at] <= 0) continue;
      const cells = G.around[at].filter((d) => seen[d] === HIDDEN && !found[d]);
      const p = (seen[at] - G.around[at].reduce((k, d) => k + found[d], 0)) / cells.length;
      if (p === 0 || p === 1) {
        top = p;
        break;
      }
      top = Math.max(top, p);
    }
    out[c] = top < 0 ? minesLeft / hidden.length : top;
  }
  return out;
}

// ---- the bot ----

export type Level = 'easy' | 'medium' | 'hard';

const SURE = 1 - 1e-9;
/** How many mines a player could now take in a row without guessing. */
function streak(mines: Uint8Array, s: State): number {
  const { seen } = s;
  const found = s.found.slice();
  const safe = new Uint8Array(G.cells);
  let n = 0;
  for (let any = true; any; ) {
    any = false;
    for (let c = 0; c < G.cells; c++) {
      if (seen[c] <= 0) continue;
      let hidden = 0;
      let need = seen[c];
      for (const d of G.around[c]) {
        if (found[d]) need--;
        else if (seen[d] === HIDDEN && !safe[d]) hidden++;
      }
      if (!hidden || (need && need !== hidden)) continue;
      any = true;
      for (const d of G.around[c]) {
        if (found[d] || safe[d] || seen[d] !== HIDDEN) continue;
        if (need) {
          found[d] = mines[d];
          n++;
        } else safe[d] = 1;
      }
    }
  }
  return n;
}

/** The square to pick. The bot sees what you see, and never `mines`. */
export function think(s: State, level: Level, rng: () => number = Math.random): number {
  const cells = [...s.seen.keys()].filter((c) => pickable(s, c));
  const best = (score: (c: number) => number) => {
    let top = -Infinity;
    let at = cells[0];
    for (const c of cells) {
      const v = score(c) + rng() * 1e-6;
      if (v > top) [top, at] = [v, c];
    }
    return at;
  };
  if (level === 'easy') {
    // Reads one number at a time, and overlooks things.
    const p = guess(s, G.mines - s.found.reduce((a, b) => a + b, 0));
    return best((c) => p[c] + rng() * 0.35);
  }
  const { mine, draw } = odds(s);
  const likely = best((c) => mine[c]);
  if (level === 'medium' || !draw || mine[likely] > SURE) return likely;
  // Hard: a miss shows the other side a number. Try the best few squares on boards
  // that fit, and count the mines each one would hand over.
  const tries = [...cells].sort((a, b) => mine[b] - mine[a]).slice(0, 10);
  const extra = cells.filter((c) => !tries.includes(c));
  for (let i = 0; i < 4 && extra.length; i++) tries.push(extra.splice(Math.floor(rng() * extra.length), 1)[0]);
  const boards = Array.from({ length: 40 }, () => draw(rng));
  let top = -Infinity;
  let at = likely;
  for (const c of tries) {
    let lost = 0;
    let won = 0;
    let misses = 0;
    for (const mines of boards) {
      const next = { seen: s.seen.slice(), found: s.found.slice() };
      if (pick(mines, next, c)) won += streak(mines, next);
      else {
        misses++;
        lost += streak(mines, next);
      }
    }
    const hits = boards.length - misses;
    const v = mine[c] * (1.3 + (hits ? won / hits : 0)) - (1 - mine[c]) * (misses ? lost / misses : 0);
    if (v > top) [top, at] = [v, c];
  }
  return at;
}

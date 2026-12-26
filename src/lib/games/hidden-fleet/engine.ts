// Rules and bot for "Hidden fleet". No imports, so the tests can load it in Node.
//
// The bot never sees your ships. `belief` takes only what its shots have shown
// and counts every way the ships still afloat could be lying.

export const N = 8;
export const CELLS = N * N;
export const FLEET = [4, 3, 3, 2];

/** What a shot has shown about a square. */
export const UNKNOWN = 0;
export const MISS = 1;
export const HIT = 2;
export const SUNK = 3;

export type Ship = number[];
export type Seen = Uint8Array;
export type Level = 'easy' | 'medium' | 'hard';

export const ship = (length: number, x: number, y: number, down: boolean): Ship | null =>
  x < 0 || y < 0 || (down ? y + length : y + 1) > N || (down ? x + 1 : x + length) > N ? null : Array.from({ length }, (_, i) => (down ? (y + i) * N + x : y * N + x + i));

/** Every way a ship of each length can lie on an empty board. */
const LIES: Record<number, Ship[]> = Object.fromEntries(
  [2, 3, 4].map((length) => {
    const all: Ship[] = [];
    for (let c = 0; c < CELLS; c++) for (const down of [false, true]) {
      const s = ship(length, c % N, Math.floor(c / N), down);
      if (s) all.push(s);
    }
    return [length, all];
  }),
);

export function randomFleet(rng: () => number = Math.random): Ship[] {
  const taken = new Set<number>();
  return FLEET.map((length) => {
    const free = LIES[length].filter((s) => s.every((c) => !taken.has(c)));
    const s = free[Math.floor(rng() * free.length)];
    s.forEach((c) => taken.add(c));
    return s;
  });
}

/** Fire at `cell`. Updates what the shooter has seen and returns the ship if it sank. */
export function fire(fleet: Ship[], seen: Seen, cell: number): { hit: boolean; sunk: Ship | null } {
  const target = fleet.find((s) => s.includes(cell));
  seen[cell] = target ? HIT : MISS;
  if (!target || !target.every((c) => seen[c] === HIT)) return { hit: !!target, sunk: null };
  target.forEach((c) => (seen[c] = SUNK));
  return { hit: true, sunk: target };
}

export interface Belief {
  /** Chance that each square holds a ship that is still afloat. */
  chance: Float64Array;
  /** How many whole layouts fit everything seen so far. */
  layouts: number;
}

/**
 * Counts every joint layout of the ships `afloat` that fits the shots: no ship on
 * a miss or a wreck, every open hit covered, and no ship hit all over (it would
 * have sunk). With four ships that is up to 20 million layouts, so squares are
 * bitmasks in two 32-bit halves and the last ship is a flat loop.
 */
export function belief(seen: Seen, afloat: number[]): Belief {
  let hitLo = 0;
  let hitHi = 0;
  for (let c = 0; c < CELLS; c++) if (seen[c] === HIT) c < 32 ? (hitLo |= 1 << c) : (hitHi |= 1 << (c - 32));
  const slots = afloat.map((length) => {
    const lies = LIES[length].filter((s) => s.every((c) => seen[c] === UNKNOWN || seen[c] === HIT) && s.some((c) => seen[c] === UNKNOWN));
    const lo = new Int32Array(lies.length);
    const hi = new Int32Array(lies.length);
    lies.forEach((s, i) => s.forEach((c) => (c < 32 ? (lo[i] |= 1 << c) : (hi[i] |= 1 << (c - 32)))));
    return { length, lies, lo, hi, count: new Float64Array(lies.length) };
  });
  const last = slots.length - 1;
  /** Layouts of slots `k` onward, given the squares already taken. */
  const walk = (k: number, takenLo: number, takenHi: number, from: number): number => {
    const { lo, hi, count } = slots[k];
    const total = lo.length;
    // Two ships of one length are interchangeable: count each pair once.
    const start = k > 0 && slots[k - 1].length === slots[k].length ? from : 0;
    let sum = 0;
    if (k === last) {
      const needLo = hitLo & ~takenLo;
      const needHi = hitHi & ~takenHi;
      for (let i = start; i < total; i++) {
        if ((lo[i] & takenLo) | (hi[i] & takenHi) | (needLo & ~lo[i]) | (needHi & ~hi[i])) continue;
        count[i]++;
        sum++;
      }
      return sum;
    }
    for (let i = start; i < total; i++) {
      if ((lo[i] & takenLo) | (hi[i] & takenHi)) continue;
      const n = walk(k + 1, takenLo | lo[i], takenHi | hi[i], i + 1);
      count[i] += n;
      sum += n;
    }
    return sum;
  };
  const layouts = slots.length ? walk(0, 0, 0, 0) : 0;
  const chance = new Float64Array(CELLS);
  if (layouts) for (const s of slots) s.lies.forEach((cells, i) => cells.forEach((c) => (chance[c] += s.count[i] / layouts)));
  return { chance, layouts };
}

const NEXT = Array.from({ length: CELLS }, (_, c) => [c % N ? c - 1 : -1, c % N < N - 1 ? c + 1 : -1, c - N, c + N].filter((d) => d >= 0 && d < CELLS));

/** Where to fire, from what has been seen and `b`, the belief that follows from it. */
export function aim(seen: Seen, b: Belief, level: Level, rng: () => number = Math.random): number {
  const open = [...seen.keys()].filter((c) => seen[c] === UNKNOWN);
  if (level !== 'hard') {
    // Beside a hit if there is one. Medium also keeps to the line of two hits and
    // hunts on a checkerboard, since no ship is shorter than two.
    const hits = [...seen.keys()].filter((c) => seen[c] === HIT);
    let near = open.filter((c) => NEXT[c].some((d) => seen[d] === HIT));
    if (level === 'medium' && hits.length > 1) {
      const inLine = near.filter((c) => NEXT[c].some((d) => seen[d] === HIT && seen[2 * d - c] === HIT && NEXT[d].includes(2 * d - c)));
      if (inLine.length) near = inLine;
    }
    const checker = open.filter((c) => (c + Math.floor(c / N)) % 2 === 0);
    const from = near.length ? near : level === 'medium' && checker.length ? checker : open;
    return from[Math.floor(rng() * from.length)];
  }
  let top = -1;
  for (const c of open) top = Math.max(top, b.chance[c]);
  const best = open.filter((c) => b.chance[c] > top - 1e-9);
  return best[Math.floor(rng() * best.length)];
}

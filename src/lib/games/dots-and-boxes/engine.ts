// Rules and bot for "Dots and boxes". No imports, so the tests can load it in Node.
//
// The game is decided by chains: runs of boxes with two sides drawn, which fall
// one after another once someone opens them. The bot plays the opening by
// sampling how the safe lines might run out, then solves the rest exactly.

export const N = 4;
export const BOXES = N * N;
const H = N * (N + 1);
export const EDGES = 2 * H;

/** Edges 0..H-1 are horizontal, row by row; the rest are vertical. */
export const horizontal = (e: number) => e < H;
export const edgeAt = (e: number) => (e < H ? { x: e % N, y: Math.floor(e / N) } : { x: (e - H) % (N + 1), y: Math.floor((e - H) / (N + 1)) });

/** The four edges of each box: top, right, bottom, left. */
export const SIDES = Array.from({ length: BOXES }, (_, b) => {
  const x = b % N;
  const y = Math.floor(b / N);
  return [y * N + x, H + y * (N + 1) + x + 1, (y + 1) * N + x, H + y * (N + 1) + x];
});
/** The one or two boxes each edge belongs to. */
export const TOUCHES = Array.from({ length: EDGES }, (_, e) => SIDES.flatMap((s, b) => (s.includes(e) ? [b] : [])));

export type Lines = Uint8Array;
export const empty = (): Lines => new Uint8Array(EDGES);
export const sides = (l: Lines, b: number) => SIDES[b].reduce((n, e) => n + l[e], 0);
export const legal = (l: Lines) => Array.from({ length: EDGES }, (_, e) => e).filter((e) => !l[e]);
/** Boxes that drawing `e` would finish. */
export const completes = (l: Lines, e: number) => TOUCHES[e].filter((b) => sides(l, b) === 3);
/** Safe lines give nothing away: no box they touch ends up with three sides. */
export const safe = (l: Lines) => legal(l).filter((e) => TOUCHES[e].every((b) => sides(l, b) < 2));

const across = (e: number, b: number) => TOUCHES[e].find((o) => o !== b);
const open = (l: Lines, b: number) => SIDES[b].filter((e) => !l[e]);

export interface Chain {
  boxes: number[];
  /** One line that opens it. For a pair, the one between, which leaves no way to decline. */
  opener: number;
  loop: boolean;
}

/** Runs of boxes with exactly two sides drawn. */
export function chains(l: Lines): Chain[] {
  const seen = new Set<number>();
  const out: Chain[] = [];
  for (let b = 0; b < BOXES; b++) {
    if (seen.has(b) || sides(l, b) !== 2) continue;
    seen.add(b);
    const boxes = [b];
    const inner: number[] = [];
    let loop = false;
    for (const first of open(l, b)) {
      let e = first;
      let at = b;
      for (;;) {
        const next = across(e, at);
        if (next === undefined || sides(l, next) !== 2) break;
        if (next === b) {
          loop = true;
          break;
        }
        if (seen.has(next)) break;
        seen.add(next);
        inner.push(e);
        boxes.push(next);
        at = next;
        e = open(l, at).find((x) => x !== e)!;
      }
    }
    out.push({ boxes, opener: boxes.length === 2 ? inner[0] : open(l, b)[0], loop });
  }
  return out;
}

/** What the player to move can take right now by greedily finishing boxes. */
export function takeable(l: Lines): number {
  const c = l.slice();
  let n = 0;
  for (;;) {
    const e = legal(c).find((x) => completes(c, x).length);
    if (e === undefined) return n;
    n += completes(c, e).length;
    c[e] = 1;
  }
}

/**
 * The moves worth considering. With a box on offer there are at most two: take
 * it, or hand back the last two (four in a loop) to make the other side open the
 * next chain. Otherwise every safe line, and one opener for each chain.
 */
export function candidates(l: Lines): number[] {
  const ready: number[] = [];
  for (let b = 0; b < BOXES; b++) if (sides(l, b) === 3) ready.push(b);
  if (!ready.length) return [...safe(l), ...chains(l).map((c) => c.opener)];
  let offer: number[] | null = null;
  let offerIsLoop = false;
  const done = new Set<number>();
  for (const b of ready) {
    if (done.has(b)) continue;
    const take = open(l, b)[0];
    let e = take;
    let at = b;
    let length = 1;
    const path = [e];
    let shut = false;
    for (;;) {
      const next = across(e, at);
      if (next === undefined || sides(l, next) < 2) break;
      length++;
      if (sides(l, next) === 3) {
        done.add(next);
        shut = true;
        break;
      }
      at = next;
      e = open(l, at).find((x) => x !== e)!;
      path.push(e);
    }
    const decline = !shut && length === 2 ? path[1] : shut && length === 4 ? path[1] : -1;
    // Nothing to gain by waiting.
    if (decline < 0) return [take];
    // Two offers: one is enough to hand back, so keep the cheaper pair and take from the other.
    if (offer) return [offerIsLoop ? offer[0] : take];
    offer = [take, decline];
    offerIsLoop = shut;
  }
  return offer!;
}

class Budget extends Error {}

/** Exact play: the best margin (mover minus other) still to come. */
export function solver(maxNodes = 400_000) {
  const memo = new Map<number, number>();
  let left = maxNodes;
  const key = (l: Lines) => {
    let k = 0;
    for (let e = 0; e < EDGES; e++) k = k * 2 + l[e];
    return k;
  };
  const value = (l: Lines): number => {
    const k = key(l);
    const known = memo.get(k);
    if (known !== undefined) return known;
    if (left-- <= 0) throw new Budget();
    let best = -Infinity;
    for (const e of candidates(l)) best = Math.max(best, after(l, e));
    if (best === -Infinity) best = 0;
    memo.set(k, best);
    return best;
  };
  const after = (l: Lines, e: number) => {
    const won = completes(l, e).length;
    l[e] = 1;
    try {
      return won ? won + value(l) : -value(l);
    } finally {
      l[e] = 0;
    }
  };
  return { value, after, refill: (n = maxNodes) => (left = n) };
}

export type Level = 'easy' | 'medium' | 'hard';
export interface Choice {
  edge: number;
  /** Margin still to come that it expects, from its own side. */
  margin: number;
  exact: boolean;
}

const pick = <T>(a: T[], rng: () => number) => a[Math.floor(rng() * a.length)];
/** The best margin; between equals, any of them. */
const best = (scored: { edge: number; margin: number }[], rng: () => number) => {
  const top = Math.max(...scored.map((s) => s.margin));
  return pick(scored.filter((s) => s.margin === top), rng);
};

export function choose(l: Lines, level: Level, { ms = 900, rng = Math.random, now = () => performance.now() } = {}): Choice {
  const moves = candidates(l);
  const quiet = safe(l);
  const taking = completes(l, moves[0]).length > 0;
  if (level !== 'hard' && (quiet.length || level === 'easy')) {
    // Takes what it can, avoids giving anything away, and doesn't plan.
    if (taking) return { edge: moves[0], margin: 0, exact: false };
    if (quiet.length) return { edge: pick(quiet, rng), margin: 0, exact: false };
    const all = chains(l);
    const least = Math.min(...all.map((c) => c.boxes.length));
    return { edge: pick(all.filter((c) => c.boxes.length === least), rng).opener, margin: 0, exact: false };
  }
  const s = solver();
  if (quiet.length <= 11) {
    try {
      return { ...best(moves.map((edge) => ({ edge, margin: s.after(l, edge) })), rng), exact: true };
    } catch (e) {
      if (!(e instanceof Budget)) throw e;
    }
  }
  // Too early to solve. Run the safe lines out at random and solve what's left.
  const pool = taking ? moves : quiet;
  const sum = new Float64Array(pool.length);
  let rounds = 0;
  const until = now() + ms;
  while (now() < until || rounds < 4) {
    s.refill();
    for (let i = 0; i < pool.length; i++) {
      const c = l.slice();
      let sign = 1;
      let margin = 0;
      const put = (e: number) => {
        const won = completes(c, e).length;
        margin += sign * won;
        c[e] = 1;
        if (!won) sign = -sign;
      };
      put(pool[i]);
      for (;;) {
        const m = candidates(c);
        if (m.length && completes(c, m[0]).length) {
          put(m[0]);
          continue;
        }
        const q = safe(c);
        if (!q.length) break;
        put(pick(q, rng));
      }
      sum[i] += margin + sign * s.value(c);
    }
    rounds++;
  }
  return { ...best(pool.map((edge, i) => ({ edge, margin: sum[i] / rounds })), rng), exact: false };
}

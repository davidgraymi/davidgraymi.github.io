// The maze, the chase and the pursuers' planning for "Cornered". Runs in Node too.
//
// The pursuers don't each run at you. `assign` gives one of them you as its goal
// and the others the junctions you could leave through, then the LaCAM solver from
// Route the robots finds routes that get them all there without blocking each other.
import { distanceField, neighbours, solve } from '../route-the-robots/solver.ts';

export const W = 17;
export const H = 17;
export const CELLS = W * H;
/** Up, right, down, left. */
export type Dir = 0 | 1 | 2 | 3;
export const STEP = [-W, 1, W, -1];
export type Walls = boolean[];

const grid = (walls: Walls) => ({ width: W, height: H, walls });
/** Chance that an inner wall is opened up. */
const OPEN = 0.3;
const at = (x: number, y: number) => y * W + x;

/**
 * A new maze each round: carved at random on the left, mirrored to the right, then
 * opened until nothing is a dead end, so there is always a second way out.
 */
export function maze(rng: () => number = Math.random): Walls {
  const walls: Walls = new Array(CELLS).fill(true);
  const mirror = (c: number) => at(W - 1 - (c % W), Math.floor(c / W));
  const dig = (c: number) => (walls[c] = walls[mirror(c)] = false);
  const half = (W - 1) / 2;
  const shuffled = () => {
    const d = [0, 1, 2, 3];
    for (let i = 3; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [d[i], d[j]] = [d[j], d[i]];
    }
    return d;
  };
  const inside = (x: number, y: number) => x > 0 && y > 0 && x < half && y < H - 1;
  const stack = [at(1, 1)];
  dig(stack[0]);
  while (stack.length) {
    const c = stack[stack.length - 1];
    const x = c % W;
    const y = Math.floor(c / W);
    const d = shuffled().find((q) => {
      const nx = x + [0, 2, 0, -2][q];
      const ny = y + [-2, 0, 2, 0][q];
      return inside(nx, ny) && walls[at(nx, ny)];
    });
    if (d === undefined) {
      stack.pop();
      continue;
    }
    dig(c + STEP[d]);
    dig(c + 2 * STEP[d]);
    stack.push(c + 2 * STEP[d]);
  }
  // Doors through the middle, spread from top to bottom.
  for (const y of [1, 5 + 2 * Math.floor(rng() * 3), H - 2]) dig(at(half, y));
  for (let y = 1; y < H; y += 2) for (let x = 1; x < half; x += 2) {
    const c = at(x, y);
    if (neighbours(grid(walls), c).length > 1) continue;
    const d = shuffled().find((q) => {
      const nx = x + [0, 2, 0, -2][q];
      return walls[c + STEP[q]] && (inside(nx, y + [-2, 0, 2, 0][q]) || (nx > half && q === 1));
    });
    if (d !== undefined) dig(c + STEP[d]);
  }
  // More ways through, or four pursuers could seal any corridor.
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < half; x++) {
    if ((x + y) % 2 && walls[at(x, y)] && rng() < OPEN) dig(at(x, y));
  }
  return walls;
}

export interface Order {
  /** One route per pursuer, cell by cell, starting where it stands. */
  plan: number[][];
  goals: number[];
}

/** Junctions you would reach first in each direction, then the ones just past them. */
export function exits(walls: Walls, from: number, limit: number): { cell: number; steps: number }[] {
  const g = grid(walls);
  const seen = new Set([from]);
  let ring = [{ cell: from, steps: 0 }];
  const out: { cell: number; steps: number }[] = [];
  while (ring.length && out.length < limit) {
    const found: typeof ring = [];
    for (let i = 0; i < ring.length; i++) {
      for (const n of neighbours(g, ring[i].cell)) {
        if (seen.has(n)) continue;
        seen.add(n);
        const next = { cell: n, steps: ring[i].steps + 1 };
        if (neighbours(g, n).length > 2) found.push(next);
        else ring.push(next); // still in the corridor
      }
    }
    found.sort((a, b) => a.steps - b.steps);
    out.push(...found);
    ring = found;
  }
  return out.slice(0, limit);
}

/** Who goes where: the cheapest way to put one on your tail and the rest on your exits, in time. */
export function assign(walls: Walls, hunters: number[], you: number, slower: number): number[] {
  const n = hunters.length;
  const spots = [{ cell: you, steps: 0 }, ...exits(walls, you, n + 2)];
  const far = spots.map((s) => distanceField({ ...grid(walls), starts: [], goals: [] }, s.cell));
  const cost = hunters.map((h) =>
    spots.map((s, k) => {
      const d = far[k][h];
      // Late to an exit is no use; nearer exits matter more than farther ones.
      return k === 0 ? d : 3 * Math.max(0, d * slower - s.steps) + 0.2 * d + k;
    }),
  );
  let best = Infinity;
  let pick: number[] = [];
  const chosen: number[] = [];
  const used = new Set<number>();
  const walk = (i: number, sum: number) => {
    if (sum >= best) return;
    if (i === n) {
      if (used.has(0)) {
        best = sum;
        pick = chosen.slice();
      }
      return;
    }
    for (let k = 0; k < spots.length; k++) {
      if (used.has(k)) continue;
      used.add(k);
      chosen[i] = k;
      walk(i + 1, sum + cost[i][k]);
      used.delete(k);
    }
  };
  walk(0, 0);
  return pick.map((k) => spots[k].cell);
}

export function plan(walls: Walls, hunters: number[], you: number, slower: number, timeMs = 12): Order | null {
  const goals = assign(walls, hunters, you, slower);
  const r = solve({ ...grid(walls), starts: hunters, goals }, { runs: 4, timeMs, nodes: 4000 });
  if (!r.ok) return null;
  return { goals, plan: hunters.map((_, i) => r.plan.map((c) => c[i])) };
}

export type Level = 'easy' | 'medium' | 'hard';
/** Cells a second. */
export const YOUR_SPEED = 6;
export const LEVELS: Record<Level, { hunters: number; speed: number }> = {
  easy: { hunters: 2, speed: 3.6 },
  medium: { hunters: 3, speed: 3.4 },
  hard: { hunters: 4, speed: 3.4 },
};

const HOME = at(7, H - 2);
const DENS = [at(1, 1), at(W - 2, 1), at(1, 7), at(W - 2, 7)];
export const LIVES = 3;

interface Mover {
  from: number;
  to: number;
}
export interface World {
  walls: Walls;
  dots: Uint8Array;
  left: number;
  total: number;
  you: Mover & { part: number; dir: Dir | null };
  hunters: Mover[];
  /** Pursuers step together, which is what keeps their routes from colliding. */
  part: number;
  speed: number;
  order: Order | null;
  /** How far along the order they are. */
  leg: number;
  /** Set when they start a step: plan from these cells before they arrive. */
  asked: number[] | null;
}

export function world(level: Level, rng: () => number = Math.random): World {
  const walls = maze(rng);
  const { hunters, speed } = LEVELS[level];
  const corners = DENS.slice(0, hunters);
  const me = HOME;
  const dots = new Uint8Array(CELLS);
  for (let y = 1; y < H; y += 2) for (let x = 1; x < W; x += 2) dots[at(x, y)] = 1;
  dots[me] = 0;
  const left = dots.reduce((a, b) => a + b, 0);
  return { walls, dots, left, total: left, you: { from: me, to: me, part: 0, dir: null }, hunters: corners.map((c) => ({ from: c, to: c })), part: 0, speed, order: null, leg: 0, asked: corners };
}

/** After a catch: everyone back to where they started, dots as they were. */
export function regroup(w: World) {
  const me = HOME;
  w.you = { from: me, to: me, part: 0, dir: null };
  const corners = DENS.slice(0, w.hunters.length);
  w.hunters = corners.map((c) => ({ from: c, to: c }));
  w.part = w.leg = 0;
  w.order = null;
  w.asked = corners;
}

/** Position in cells, between where a mover was and where it is going. */
export const place = (m: Mover, part: number) => {
  const x = (m.from % W) + ((m.to % W) - (m.from % W)) * part;
  const y = Math.floor(m.from / W) + (Math.floor(m.to / W) - Math.floor(m.from / W)) * part;
  return { x, y };
};

/** A new order, taken up only if it starts from where they are about to be. */
export function give(w: World, o: Order | null, from: number[]) {
  if (!o || !w.asked || from.some((c, i) => c !== w.asked![i])) return;
  w.order = o;
  w.leg = 0;
  w.asked = null;
}

/** Moves everyone on by `dt` seconds. `want` is the way you would like to turn. */
export function advance(w: World, dt: number, want: Dir | null): 'won' | 'caught' | null {
  const y = w.you;
  // Turning back is allowed anywhere, turning off only at a cell.
  if (want !== null && y.dir !== null && want === (y.dir + 2) % 4 && y.from !== y.to) {
    [y.from, y.to] = [y.to, y.from];
    y.part = 1 - y.part;
    y.dir = want;
  }
  if (y.from !== y.to) y.part += dt * YOUR_SPEED;
  if (y.from === y.to || y.part >= 1) {
    const spare = y.from === y.to ? 0 : y.part - 1;
    y.from = y.to;
    if (w.dots[y.to]) {
      w.dots[y.to] = 0;
      w.left--;
    }
    if (!w.left) return 'won';
    if (want !== null && !w.walls[y.to + STEP[want]]) y.dir = want;
    if (y.dir !== null && !w.walls[y.to + STEP[y.dir]]) y.to += STEP[y.dir];
    y.part = y.from === y.to ? 0 : spare;
  }
  w.part += dt * w.speed;
  if (w.part >= 1) {
    w.part -= 1;
    w.leg++;
    w.hunters.forEach((h, i) => {
      h.from = h.to;
      const route = w.order?.plan[i];
      h.to = route ? route[Math.min(w.leg, route.length - 1)] : h.to;
    });
    w.asked = w.hunters.map((h) => h.to);
  }
  const me = place(y, y.part);
  for (const h of w.hunters) {
    const p = place(h, w.part);
    if (Math.hypot(p.x - me.x, p.y - me.y) < 0.62) return 'caught';
  }
  return null;
}

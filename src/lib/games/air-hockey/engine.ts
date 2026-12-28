/**
 * Air hockey physics and the policy network that plays it. Shared by the browser
 * and the trainer (scripts/air-hockey/train.mjs), so the agent meets exactly the
 * table it learned on.
 *
 * The table is 1 wide and 1.6 tall. The agent defends the top, you the bottom.
 * Nothing can tunnel: in one 1/240 s tick the fastest puck and mallet close by
 * less than half a puck radius, and overlaps are resolved every tick.
 */
export const W = 1;
export const H = 1.6;
export const PUCK_R = 0.045;
export const MALLET_R = 0.07;
export const GOAL_W = 0.4;
export const DT = 1 / 240;
/** The network picks a direction every this many ticks (30 times a second). */
export const DECIDE_EVERY = 8;
export const MAX_PUCK = 2.6;
export const HUMAN_SPEED = 4;
/** The agent's top speed. Yours is higher, which is what makes it beatable. */
export const AGENT_SPEED = 1.4;
const FRICTION = 0.12; // speed lost per second, as a fraction
const WALL_BOUNCE = 0.92;
const HIT_BOUNCE = 0.85;

export type Side = 'agent' | 'human';
export interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
}
export interface Table {
  puck: Body;
  agent: Body;
  human: Body;
}

const body = (x: number, y: number): Body => ({ x, y, vx: 0, vy: 0 });

/** Puck at rest on one side, mallets home. */
export const faceOff = (toward: Side, dx = 0): Table => ({
  puck: body(W / 2 + dx, toward === 'agent' ? H * 0.36 : H * 0.64),
  agent: body(W / 2, 0.16),
  human: body(W / 2, H - 0.16),
});

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Keep a mallet on the table and on its own half. */
export function limit(side: Side, x: number, y: number): [number, number] {
  const lo = side === 'agent' ? MALLET_R : H / 2 + MALLET_R;
  const hi = side === 'agent' ? H / 2 - MALLET_R : H - MALLET_R;
  return [clamp(x, MALLET_R, W - MALLET_R), clamp(y, lo, hi)];
}

/** Move a mallet toward a point, no faster than `speed`. Sets its velocity for collisions. */
export function moveToward(t: Table, side: Side, x: number, y: number, speed: number) {
  const m = t[side];
  const [tx, ty] = limit(side, x, y);
  const d = Math.hypot(tx - m.x, ty - m.y);
  const k = d > speed * DT ? (speed * DT) / d : 1;
  const nx = m.x + (tx - m.x) * k;
  const ny = m.y + (ty - m.y) * k;
  m.vx = (nx - m.x) / DT;
  m.vy = (ny - m.y) / DT;
  m.x = nx;
  m.y = ny;
}

const inGoalMouth = (x: number) => Math.abs(x - W / 2) < GOAL_W / 2 - PUCK_R * 0.5;

/** Bounce the puck off the rails. Goal mouths are open. */
function rails(p: Body) {
  if (p.x < PUCK_R) {
    p.x = PUCK_R;
    p.vx = Math.abs(p.vx) * WALL_BOUNCE;
  } else if (p.x > W - PUCK_R) {
    p.x = W - PUCK_R;
    p.vx = -Math.abs(p.vx) * WALL_BOUNCE;
  }
  if (inGoalMouth(p.x)) return;
  if (p.y < PUCK_R) {
    p.y = PUCK_R;
    p.vy = Math.abs(p.vy) * WALL_BOUNCE;
  } else if (p.y > H - PUCK_R) {
    p.y = H - PUCK_R;
    p.vy = -Math.abs(p.vy) * WALL_BOUNCE;
  }
}

function hit(p: Body, m: Body): boolean {
  let dx = p.x - m.x;
  let dy = p.y - m.y;
  let d = Math.hypot(dx, dy);
  const min = PUCK_R + MALLET_R;
  if (d >= min) return false;
  if (d < 1e-6) {
    dx = 0;
    dy = p.y < H / 2 ? 1 : -1;
    d = 1;
  }
  const nx = dx / d;
  const ny = dy / d;
  p.x = m.x + nx * min;
  p.y = m.y + ny * min;
  // The mallet is held, so it acts as if it had infinite mass.
  const rel = (p.vx - m.vx) * nx + (p.vy - m.vy) * ny;
  if (rel < 0) {
    p.vx -= (1 + HIT_BOUNCE) * rel * nx;
    p.vy -= (1 + HIT_BOUNCE) * rel * ny;
  }
  return true;
}

/**
 * Advance the puck one tick, after both mallets have moved. Returns who scored, if anyone.
 * A puck faster than `limit` is slowed to it. Past the usual top speed the tick is split
 * up, so the puck still can't jump through a mallet.
 */
export function step(t: Table, limit = MAX_PUCK): { goal?: Side; hit?: Side } {
  const p = t.puck;
  const speed = Math.hypot(p.vx, p.vy);
  const k = (speed > limit ? limit / speed : 1) * (1 - FRICTION * DT);
  p.vx *= k;
  p.vy *= k;
  const parts = Math.max(1, Math.ceil(Math.min(speed, limit) / MAX_PUCK));
  let who: Side | undefined;
  for (let i = 0; i < parts; i++) {
    const e = glide(t, DT / parts);
    who = e.hit ?? who;
    if (e.goal) return { goal: e.goal, hit: who };
  }
  return { hit: who };
}

/** While the network plays itself, each hit sends the puck off at least this much faster than the one before. */
const HURRY = 0.12;
export const hurry = (t: Table, hits: number) => {
  const p = t.puck;
  const speed = Math.hypot(p.vx, p.vy);
  const k = speed > 1e-6 ? Math.max(1, (1 + hits * HURRY) / speed) : 1;
  p.vx *= k;
  p.vy *= k;
};

function glide(t: Table, dt: number): { goal?: Side; hit?: Side } {
  const p = t.puck;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  rails(p);
  let who: Side | undefined;
  for (const side of ['agent', 'human'] as const) {
    if (!hit(p, t[side])) continue;
    who = side;
    rails(p);
    // Pinned against a rail: the puck can't give, so the mallet does.
    const m = t[side];
    const d = Math.hypot(p.x - m.x, p.y - m.y) || 1e-6;
    const over = PUCK_R + MALLET_R - d;
    if (over > 0) {
      const [mx, my] = limit(side, m.x - ((p.x - m.x) / d) * over, m.y - ((p.y - m.y) / d) * over);
      m.x = mx;
      m.y = my;
    }
  }
  if (p.y < -PUCK_R) return { goal: 'human', hit: who };
  if (p.y > H + PUCK_R) return { goal: 'agent', hit: who };
  return { hit: who };
}

/**
 * Where the puck will cross the line the agent defends, rails included.
 * This is an input to the network, and what the overlay draws.
 */
export const GUARD_Y = 0.2;
export interface Forecast {
  x: number;
  /** Seconds until it gets there; Infinity if it isn't coming. */
  t: number;
  path: [number, number][];
}
export function forecast(puck: Body): Forecast {
  const p = { ...puck };
  const path: [number, number][] = [[p.x, p.y]];
  if (p.vy > -0.05) return { x: p.x, t: Infinity, path };
  const h = 1 / 60;
  for (let i = 1; i <= 120; i++) {
    const vx = p.vx;
    p.vx *= 1 - FRICTION * h;
    p.vy *= 1 - FRICTION * h;
    p.x += p.vx * h;
    p.y += p.vy * h;
    if (p.y <= GUARD_Y) {
      path.push([p.x, p.y]);
      return { x: clamp(p.x, 0, W), t: i * h, path };
    }
    rails(p);
    if (Math.sign(vx) !== Math.sign(p.vx)) path.push([p.x, p.y]);
  }
  path.push([p.x, p.y]);
  return { x: p.x, t: Infinity, path };
}

// ---- the policy network: 10 inputs, 16 tanh units, a direction ----
const IN = 10;
const HID = 16;
const OUT = 2;
export const PARAMS = HID * (IN + 1) + OUT * (HID + 1);

export function observe(t: Table, f: Forecast = forecast(t.puck)): number[] {
  const { puck: p, agent: a, human: h } = t;
  return [
    (p.x - a.x) * 2,
    (p.y - a.y) * 2,
    p.vx,
    p.vy,
    (a.x - W / 2) * 2,
    (a.y - 0.4) * 2.5,
    (h.x - W / 2) * 2,
    (f.x - a.x) * 2,
    f.t === Infinity ? 0 : 1 / (1 + 3 * f.t),
    p.y < H / 2 ? 1 : -1,
  ];
}

/** Velocity the network asks for, as a fraction of top speed on each axis. */
export function policy(w: ArrayLike<number>, input: number[]): [number, number] {
  const h = new Array<number>(HID);
  let k = 0;
  for (let j = 0; j < HID; j++) {
    let s = 0;
    for (let i = 0; i < IN; i++) s += w[k++] * input[i];
    h[j] = Math.tanh(s + w[k++]);
  }
  const out: [number, number] = [0, 0];
  for (let o = 0; o < OUT; o++) {
    let s = 0;
    for (let j = 0; j < HID; j++) s += w[k++] * h[j];
    out[o] = Math.tanh(s + w[k++]);
  }
  return out;
}

export function moveAgent(t: Table, [ux, uy]: [number, number], speed = AGENT_SPEED, side: Side = 'agent') {
  const n = Math.max(1, Math.hypot(ux, uy));
  // Aim a tick ahead in the chosen direction; moveToward applies the cap.
  const { x, y } = t[side];
  const s = speed * Math.min(1, Math.hypot(ux, uy));
  moveToward(t, side, x + (ux / n) * speed * DT, y + (uy / n) * speed * DT, s);
}

/** The table turned around, so the same network can play the bottom. Moves it asks for there are turned around too. */
export const flip = (t: Table): Table => {
  const f = (b: Body): Body => ({ x: W - b.x, y: H - b.y, vx: -b.vx, vy: -b.vy });
  return { puck: f(t.puck), agent: f(t.human), human: f(t.agent) };
};

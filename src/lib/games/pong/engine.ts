/**
 * Pong, and the network that plays it. Shared by the browser and the trainer
 * (scripts/pong/train.mjs), so the policy meets exactly the physics it learned.
 *
 * The court is 4 wide and 3 tall. You are on the left, the network on the right.
 */
export const W = 4;
export const H = 3;
export const PADDLE_H = 0.56;
export const PADDLE_W = 0.08;
/** Paddle faces sit this far in from each side. */
export const INSET = 0.16;
export const R = 0.055;
export const DT = 1 / 120;
/** The network picks an action every this many ticks (30 times a second). */
export const DECIDE_EVERY = 4;
/** Court heights per second, capped so a sharp angle can beat it. */
export const BOT_SPEED = 1.7;
export const SERVE_SPEED = 2;
const SPEED_UP = 1.06;
const MAX_SPEED = 4.4;
const MAX_ANGLE = 1.05;

export type Side = 'left' | 'right';
export type Rand = () => number;

export interface Court {
  x: number;
  y: number;
  vx: number;
  vy: number;
  left: number;
  right: number;
  rally: number;
}

export function serve(toward: Side, rand: Rand, left = H / 2, right = H / 2): Court {
  const a = (rand() - 0.5) * 1.3;
  const dir = toward === 'right' ? 1 : -1;
  return { x: W / 2, y: 0.5 + rand() * (H - 1), vx: dir * SERVE_SPEED * Math.cos(a), vy: SERVE_SPEED * Math.sin(a), left, right, rally: 0 };
}

export const clampPaddle = (y: number) => Math.min(H - PADDLE_H / 2, Math.max(PADDLE_H / 2, y));

export interface StepResult {
  hit?: Side;
  /** Who won the point. */
  point?: Side;
}

/**
 * Advance the ball one tick. Move the paddles before calling. Every hit speeds the
 * ball up, as far as `limit`. When the network plays itself there is none: it would
 * never miss at the usual top speed, and the rally would never end.
 */
export function step(c: Court, limit = MAX_SPEED): StepResult {
  const px = c.x;
  const py = c.y;
  c.x += c.vx * DT;
  c.y += c.vy * DT;
  if (c.y < R) {
    c.y = 2 * R - c.y;
    c.vy = Math.abs(c.vy);
  } else if (c.y > H - R) {
    c.y = 2 * (H - R) - c.y;
    c.vy = -Math.abs(c.vy);
  }
  const side: Side = c.vx > 0 ? 'right' : 'left';
  const face = side === 'right' ? W - INSET - R : INSET + R;
  // Swept test: did the ball's leading edge cross the paddle's face this tick?
  if ((side === 'right' && px <= face && c.x > face) || (side === 'left' && px >= face && c.x < face)) {
    const t = (face - px) / (c.x - px);
    const y = py + (c.y - py) * t;
    const off = (y - c[side]) / (PADDLE_H / 2 + R);
    if (Math.abs(off) <= 1) {
      const speed = Math.min(limit, Math.hypot(c.vx, c.vy) * SPEED_UP);
      const a = off * MAX_ANGLE;
      c.x = face;
      c.y = y;
      c.vx = (side === 'right' ? -1 : 1) * speed * Math.cos(a);
      c.vy = speed * Math.sin(a);
      c.rally++;
      return { hit: side };
    }
  }
  if (c.x < -R * 2) return { point: 'right' };
  if (c.x > W + R * 2) return { point: 'left' };
  return {};
}

// ---- the policy network: 6 inputs, 12 tanh units, 3 actions ----
export const INPUTS = ['Ball across', 'Ball height', 'Ball speed across', 'Ball speed up or down', 'Its paddle', 'Your paddle'] as const;
export const ACTIONS = ['Up', 'Hold', 'Down'] as const;
const IN = INPUTS.length;
const HID = 12;
const OUT = ACTIONS.length;
export const PARAMS = HID * (IN + 1) + OUT * (HID + 1);

/** What the network sees, each scaled to roughly -1..1. */
export const observe = (c: Court): number[] => [
  (c.x / W) * 2 - 1,
  (c.y / H) * 2 - 1,
  c.vx / 3,
  c.vy / 3,
  (c.right / H) * 2 - 1,
  (c.left / H) * 2 - 1,
];

/** The court seen from the other end, so the same network can play the left paddle. */
export const mirror = (c: Court): Court => ({ ...c, x: W - c.x, vx: -c.vx, left: c.right, right: c.left });

/** Raw score for each action. Weights are flat: hidden rows, then output rows, bias last in each. */
export function forward(w: ArrayLike<number>, input: number[]): number[] {
  const h = new Array<number>(HID);
  let k = 0;
  for (let j = 0; j < HID; j++) {
    let s = 0;
    for (let i = 0; i < IN; i++) s += w[k++] * input[i];
    h[j] = Math.tanh(s + w[k++]);
  }
  const out = new Array<number>(OUT);
  for (let o = 0; o < OUT; o++) {
    let s = 0;
    for (let j = 0; j < HID; j++) s += w[k++] * h[j];
    out[o] = s + w[k++];
  }
  return out;
}

export const argmax = (v: number[]) => v.indexOf(Math.max(...v));

export function moveBot(c: Court, action: number, side: Side = 'right') {
  c[side] = clampPaddle(c[side] + (action - 1) * BOT_SPEED * DT);
}

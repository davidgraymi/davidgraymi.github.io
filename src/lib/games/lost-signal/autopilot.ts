// The AI that steers when you watch "Lost signal". It plays the next second and a half
// forward for every place it could go, and picks the one where it lasts longest.

export const W = 360;
export const H = 200;
export const CELL = 8;
/** Width of the receiver. */
export const PW = 24;
/** Units a second it moves toward a target: the same as following your finger. */
export const STEER = 260;

export interface Packet {
  x: number;
  y: number;
  v: number;
}

/** Whether a packet touches the receiver: its base, or the antenna on top. */
export const touches = (p: Packet, px: number) => {
  const top = H - CELL * 2;
  return (p.y + CELL > top + CELL && p.x < px + PW / 2 && p.x + CELL > px - PW / 2) || (p.y + CELL > top && p.y < top + CELL && p.x < px + CELL / 2 && p.x + CELL > px - CELL / 2);
};

/** Moves `px` toward `target`, no faster than it can go. */
export const steer = (px: number, target: number, dt: number) => Math.max(PW / 2, Math.min(W - PW / 2, px + Math.sign(target - px) * Math.min(Math.abs(target - px), STEER * dt)));

const LOOK = 1.5;
const DT = 1 / 40;
/** Keep this much air on either side where there is a choice. */
const AIR = 4;

/** Where to go. `pace` is how many times faster than `v` the packets fall right now. */
export function dodge(packets: readonly Packet[], px: number, pace: number): number {
  const near = packets.filter((p) => p.y + p.v * pace * LOOK > H - CELL * 3);
  let best = px;
  let top = -Infinity;
  const spots = [px];
  for (let x = PW / 2; x <= W - PW / 2; x += 6) spots.push(x);
  for (const spot of spots) {
    let x = px;
    let t = 0;
    /** When it first comes too close for comfort. */
    let close = LOOK;
    for (; t < LOOK; t += DT) {
      x = steer(x, spot, DT);
      // Test both ends of the step: a packet on its way out can still be hit.
      const now = near.map((p) => ({ ...p, y: p.y + p.v * pace * t })).filter((p) => p.y < H);
      if (now.some((p) => touches(p, x) || touches({ ...p, y: p.y + p.v * pace * DT }, x))) break;
      // A little above and to each side, so nothing slips through between two steps.
      if (close === LOOK && now.some((p) => [-AIR, AIR].some((d) => touches(p, x + d) || touches({ ...p, y: p.y + AIR }, x + d)))) close = t;
    }
    // Then: some air, not far to go, and near the middle, where there are two ways out.
    const score = Math.min(t, LOOK) * 1000 + close * 500 - Math.abs(spot - px) * 0.1 - Math.abs(spot - W / 2) * 0.15;
    if (score > top) {
      top = score;
      best = spot;
    }
  }
  return best;
}

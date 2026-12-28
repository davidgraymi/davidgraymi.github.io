// The AI that runs from the pursuers when you watch "Cornered" instead of playing it.
//
// It never sees the pursuers' plan, only where they are. A cell counts as safe if it can
// get there well before any of them could, and it goes for the nearest dot it can reach
// through safe cells, as long as that way still has somewhere to run afterwards.
import { distanceField, neighbours } from '../route-the-robots/solver.ts';
import { CELLS, H, STEP, W, YOUR_SPEED, type Dir, type World } from './engine.ts';

/** Seconds it wants in hand over the nearest pursuer. */
const MARGIN = 0.3;
/** With fewer safe cells than this ahead, room matters more than dots. */
const ROOM = 14;

/**
 * The way to go from the cell it is about to reach. `waited` is how many seconds ago it
 * last took a dot: the longer, the more it risks, or it could circle in safety forever.
 */
export function flee(w: World, waited = 0): Dir | null {
  const margin = Math.max(-1, MARGIN - Math.max(0, waited - 3) * 0.08);
  const enough = Math.max(2, ROOM - Math.max(0, waited - 3));
  const at = w.you.to;
  const grid = { width: W, height: H, walls: w.walls };
  /** When the first pursuer could stand on each cell. Whether they mean to is beside the point. */
  const theirs = new Array<number>(CELLS).fill(Infinity);
  for (const h of w.hunters) {
    // Between two cells it could still be coming from either.
    for (const [cell, part] of [[h.to, 1 - w.part], [h.from, w.part]] as const) {
      distanceField({ ...grid, starts: [], goals: [] }, cell).forEach((d, c) => (theirs[c] = Math.min(theirs[c], (d + part) / w.speed)));
    }
  }
  const late = w.you.from === w.you.to ? 0 : 1 - w.you.part;
  let best: Dir | null = null;
  let top = -Infinity;
  for (const d of [0, 1, 2, 3] as Dir[]) {
    const first = at + STEP[d];
    if (w.walls[first]) continue;
    // Flood outward from the first step, only through cells it gets to in time.
    const steps = new Map([[first, 1]]);
    const ring = [first];
    let room = 0;
    let dot = Infinity;
    for (let i = 0; i < ring.length; i++) {
      const c = ring[i];
      const n = steps.get(c)!;
      if ((n + late) / YOUR_SPEED + margin > theirs[c]) continue;
      room++;
      if (w.dots[c]) dot = Math.min(dot, n);
      for (const next of neighbours(grid, c)) {
        if (next === at || steps.has(next)) continue;
        steps.set(next, n + 1);
        ring.push(next);
      }
    }
    const back = w.you.dir !== null && d === (w.you.dir + 2) % 4;
    const score = Math.min(room, enough) * 100 + (room < enough ? 0 : 1000) + 50 / (dot === Infinity ? 60 : dot) + theirs[first] * 0.01 - (back ? 0.4 : 0);
    if (score > top) {
      top = score;
      best = d;
    }
  }
  return best;
}

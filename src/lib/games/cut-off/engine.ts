// Rules and bot for "Cut off". No imports, so the tests can load it in Node.
//
// Two lines grow one square a tick, at the same moment. The bot judges a position
// by who would reach each open square first, and looks ahead with alpha-beta.

export const N = 25;
export const CELLS = N * N;
export type Dir = 0 | 1 | 2 | 3;
/** Up, right, down, left. */
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

/** Index 0 is you, 1 is the bot. */
export interface State {
  /** 0 open, 1 your line, 2 the bot's. */
  wall: Uint8Array;
  head: [number, number];
  dir: [Dir, Dir];
}

const NEXT = Int16Array.from({ length: CELLS * 4 }, (_, i) => {
  const c = i >> 2;
  const x = (c % N) + DX[i & 3];
  const y = Math.floor(c / N) + DY[i & 3];
  return x < 0 || y < 0 || x >= N || y >= N ? -1 : y * N + x;
});
/** The square one step away, or -1 off the board. */
export const ahead = (c: number, d: Dir) => NEXT[c * 4 + d];
const free = (wall: Uint8Array, c: number) => c >= 0 && !wall[c];

/** You start on `row` and the bot on `theirs`, which mirrors yours unless you say otherwise. */
export function start(row = N >> 1, theirs = N - 1 - row): State {
  const head: [number, number] = [row * N + 4, theirs * N + N - 5];
  const wall = new Uint8Array(CELLS);
  wall[head[0]] = 1;
  wall[head[1]] = 2;
  return { wall, head, dir: [1, 3] };
}

/** The same board with the sides swapped, so the bot can play yours. */
export const swap = (s: State): State => ({ wall: s.wall.map((v) => (v ? 3 - v : 0)), head: [s.head[1], s.head[0]], dir: [s.dir[1], s.dir[0]] });

/** Moves both at once. Returns who crashed; meeting in one square crashes both. */
export function tick(s: State, you: Dir, bot: Dir): [boolean, boolean] {
  const a = ahead(s.head[0], you);
  const b = ahead(s.head[1], bot);
  const out: [boolean, boolean] = [!free(s.wall, a) || a === b, !free(s.wall, b) || a === b];
  s.dir = [you, bot];
  if (!out[0]) {
    s.wall[a] = 1;
    s.head[0] = a;
  }
  if (!out[1]) {
    s.wall[b] = 2;
    s.head[1] = b;
  }
  return out;
}

// Reused by every flood, since the bot runs thousands a tick.
const owner = new Int8Array(CELLS);
const queue = new Int16Array(CELLS * 2);
const when = new Int16Array(CELLS);

/** Who gets to each open square first: 1 you, 2 the bot, 3 a tie. `met` is false once the two are walled apart. */
function split(wall: Uint8Array, a: number, b: number): { you: number; bot: number; met: boolean } {
  owner.fill(0);
  let tail = 0;
  queue[tail++] = a;
  queue[tail++] = b;
  owner[a] = 1;
  owner[b] = 2;
  when[a] = when[b] = 0;
  let you = 0;
  let bot = 0;
  let met = false;
  for (let i = 0; i < tail; i++) {
    const c = queue[i];
    const who = owner[c];
    if (who === 3) continue;
    for (let d = c * 4; d < c * 4 + 4; d++) {
      const n = NEXT[d];
      if (n < 0 || wall[n]) continue;
      if (!owner[n]) {
        owner[n] = who;
        when[n] = when[c] + 1;
        queue[tail++] = n;
        if (who === 1) you++;
        else bot++;
      } else if (owner[n] !== who) {
        met = true;
        if (owner[n] !== 3 && when[n] === when[c] + 1) {
          if (owner[n] === 1) you--;
          else bot--;
          owner[n] = 3;
        }
      }
    }
  }
  return { you, bot, met };
}

/** For the overlay: a copy of the split, with walls left at 0. */
export function territory(s: State): { owner: Int8Array; you: number; bot: number } {
  const { you, bot } = split(s.wall, s.head[0], s.head[1]);
  const o = owner.slice();
  o[s.head[0]] = o[s.head[1]] = 0;
  return { owner: o, you, bot };
}

const WIN = 10000;
class OutOfTime extends Error {}

export type Level = 'easy' | 'medium' | 'hard';
export interface Limits {
  /** Rounds to look ahead, and a time limit. */
  depth: number;
  ms: number;
}
export const LEVELS: Record<Level, Limits> = { easy: { depth: 0, ms: 5 }, medium: { depth: 1, ms: 15 }, hard: { depth: 8, ms: 35 } };

/** The bot's next direction. It reads the board as it stands and nothing about your keys. */
export function choose(s: State, { depth, ms }: Limits, now: () => number = () => performance.now(), rng: () => number = Math.random): Dir {
  const wall = s.wall.slice();
  const [you, bot] = s.head;
  const until = now() + ms;
  let nodes = 0;
  const tock = () => {
    if ((++nodes & 31) === 0 && now() > until) throw new OutOfTime();
  };
  const options = ([0, 1, 2, 3] as Dir[]).filter((d) => free(wall, ahead(bot, d)));
  if (options.length < 2) return options[0] ?? s.dir[1];
  // Straight on first: it breaks ties and makes for calmer lines.
  options.sort((a, b) => Number(b === s.dir[1]) - Number(a === s.dir[1]));

  if (!split(wall, you, bot).met) return fill(options);

  if (depth === 0) {
    // Easy keeps to the roomiest side, turns now and then, and never plans.
    const room = options.map((d) => {
      const n = ahead(bot, d);
      wall[n] = 2;
      const r = split(wall, you, n);
      wall[n] = 0;
      return r.bot + (rng() < 0.12 ? 60 : 0);
    });
    const straight = options[0] === s.dir[1] && room[0] > 40 && rng() < 0.75;
    return straight ? options[0] : options[room.indexOf(Math.max(...room))];
  }

  const value = (a: number, b: number) => {
    const r = split(wall, a, b);
    // Walled apart, space is survival. Until then it can still change hands.
    return (r.bot - r.you) * (r.met ? 1 : 12);
  };
  /** Bot's best from here, `left` rounds deep. You are assumed to see its move and answer. */
  const search = (a: number, b: number, left: number, alpha: number, beta: number): number => {
    tock();
    if (left === 0) return value(a, b);
    let best = -WIN - left;
    for (let d = b * 4; d < b * 4 + 4; d++) {
      const nb = NEXT[d];
      if (nb < 0 || wall[nb]) continue;
      best = Math.max(best, reply(a, nb, left, Math.max(alpha, best), beta));
      if (best >= beta) break;
    }
    return best;
  };
  const reply = (a: number, nb: number, left: number, alpha: number, beta: number): number => {
    let worst = WIN + left;
    for (let d = a * 4; d < a * 4 + 4; d++) {
      const na = NEXT[d];
      if (na < 0 || wall[na]) continue;
      if (na === nb) {
        worst = Math.min(worst, -50); // both crash: replay the round
        continue;
      }
      wall[nb] = 2;
      wall[na] = 1;
      try {
        worst = Math.min(worst, search(na, nb, left - 1, alpha, Math.min(beta, worst)));
      } finally {
        wall[nb] = wall[na] = 0;
      }
      if (worst <= alpha) break;
    }
    return worst;
  };
  let pick = options[0];
  try {
    for (let d = 1; d <= depth; d++) {
      let best = -Infinity;
      let top = options[0];
      for (const o of options) {
        const v = reply(you, ahead(bot, o), d, best, Infinity);
        if (v > best) {
          best = v;
          top = o;
        }
      }
      pick = top;
      options.sort((a, b) => Number(b === top) - Number(a === top));
      if (Math.abs(best) >= WIN) break;
    }
  } catch (e) {
    if (!(e instanceof OutOfTime)) throw e;
  }
  return pick;

  /** Alone in a room: last as long as possible by keeping it whole and hugging the walls. */
  function fill(from: Dir[]): Dir {
    const roomFrom = (c: number) => {
      let tail = 0;
      queue[tail++] = c;
      owner.fill(0);
      owner[c] = 1;
      let even = 0;
      for (let i = 0; i < tail; i++) {
        const q = queue[i];
        if (((q % N) + Math.floor(q / N)) & 1) even++;
        for (let d = q * 4; d < q * 4 + 4; d++) {
          const n = NEXT[d];
          if (n < 0 || wall[n] || owner[n]) continue;
          owner[n] = 1;
          queue[tail++] = n;
        }
      }
      // A line alternates colors like a chessboard, so the rarer color limits it.
      return 2 * Math.min(even, tail - even) + 1;
    };
    const hug = (c: number) => [0, 1, 2, 3].filter((d) => !free(wall, ahead(c, d as Dir))).length;
    const run = (c: number, left: number): number => {
      tock();
      if (left === 0) return roomFrom(c) + hug(c) * 0.1;
      wall[c] = 2;
      let best = 0;
      for (let d = 0; d < 4; d++) {
        const n = ahead(c, d as Dir);
        if (free(wall, n)) best = Math.max(best, 1 + run(n, left - 1));
      }
      wall[c] = 0;
      return best + hug(c) * 0.02;
    };
    let choice = from[0];
    const clean = wall.slice();
    try {
      for (let deep = 1; deep <= (depth < 2 ? 1 : 7); deep++) {
        const v = from.map((d) => run(ahead(bot, d), deep));
        choice = from[v.indexOf(Math.max(...v))];
      }
    } catch (e) {
      wall.set(clean);
      if (!(e instanceof OutOfTime)) throw e;
    }
    return choice;
  }
}

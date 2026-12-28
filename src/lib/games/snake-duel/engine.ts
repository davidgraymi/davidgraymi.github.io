/**
 * Snake duel: two snakes, one board, one piece of food. Both move at the same
 * time. Shared by the browser and the trainer (scripts/snake-duel/train.mjs).
 *
 * Cells are flat indices (y * N + x). A snake is a list of cells, head first.
 */
export const N = 17;
export const CELLS = N * N;
export const START_LENGTH = 4;
/** Eat this many and you win outright, so hiding from the food is never a plan. */
export const TARGET = 12;
/** Right, down, left, up. */
export const DIRS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;
export type Dir = 0 | 1 | 2 | 3;
export type Rand = () => number;

export interface Snake {
  body: number[];
  dir: Dir;
  alive: boolean;
  eaten: number;
  /** How often its head has been on each cell since either snake last ate. */
  seen: Uint8Array;
  /** Why it died, for the status line. */
  cause?: 'wall' | 'self' | 'other' | 'head-on';
}

export interface Duel {
  /** [you, agent] */
  snakes: [Snake, Snake];
  food: number;
  ticks: number;
}

export const next = (cell: number, d: Dir): number => {
  const x = (cell % N) + DIRS[d][0];
  const y = Math.floor(cell / N) + DIRS[d][1];
  return x < 0 || y < 0 || x >= N || y >= N ? -1 : y * N + x;
};
export const opposite = (d: Dir) => ((d + 2) % 4) as Dir;

const STEPS: number[][] = Array.from({ length: CELLS }, (_, c) => ([0, 1, 2, 3] as Dir[]).map((d) => next(c, d)).filter((n) => n >= 0));

export function spawnFood(g: Duel, rand: Rand) {
  const taken = new Set([...g.snakes[0].body, ...g.snakes[1].body]);
  const free: number[] = [];
  for (let c = 0; c < CELLS; c++) if (!taken.has(c)) free.push(c);
  g.food = free.length ? free[Math.floor(rand() * free.length)] : -1;
}

/** A first piece of food somewhere the two heads are equally far from. */
export function fairFood(g: Duel, rand: Rand) {
  const away = (c: number, s: Snake) => Math.abs((c % N) - (s.body[0] % N)) + Math.abs(Math.floor(c / N) - Math.floor(s.body[0] / N));
  const taken = new Set(g.snakes.flatMap((s) => s.body));
  const fair = Array.from({ length: CELLS }, (_, c) => c).filter((c) => !taken.has(c) && away(c, g.snakes[0]) === away(c, g.snakes[1]));
  g.food = fair[Math.floor(rand() * fair.length)];
}

export function newDuel(): Duel {
  const row = Math.floor(N / 2);
  const line = (x: number, y: number, back: number) => Array.from({ length: START_LENGTH }, (_, i) => y * N + x + back * i);
  return {
    snakes: [
      { body: line(4, row + 2, -1), dir: 0, alive: true, eaten: 0, seen: new Uint8Array(CELLS) },
      { body: line(N - 5, row - 2, 1), dir: 2, alive: true, eaten: 0, seen: new Uint8Array(CELLS) },
    ],
    food: row * N + row, // halfway between you; the game moves it with fairFood
    ticks: 0,
  };
}

/** Move both snakes at once. A turn straight back on itself is ignored. */
export function step(g: Duel, turns: [Dir, Dir], rand: Rand | null) {
  g.ticks++;
  const heads = g.snakes.map((s, i) => {
    if (turns[i] !== opposite(s.dir)) s.dir = turns[i];
    return next(s.body[0], s.dir);
  });
  const ate = heads.map((h) => h === g.food);
  // Tails move out of the way first, unless their snake is growing.
  g.snakes.forEach((s, i) => {
    if (!ate[i]) s.body.pop();
  });
  g.snakes.forEach((s, i) => {
    const h = heads[i];
    const other = g.snakes[1 - i];
    if (h < 0) s.cause = 'wall';
    else if (s.body.includes(h)) s.cause = 'self';
    else if (other.body.includes(h)) s.cause = 'other';
    else if (h === heads[1 - i]) s.cause = 'head-on';
  });
  g.snakes.forEach((s, i) => {
    if (s.cause) s.alive = false;
    else s.body.unshift(heads[i]);
    if (ate[i] && !s.cause) s.eaten++;
    if (ate.some(Boolean)) s.seen.fill(0);
    else if (!s.cause && s.seen[heads[i]] < 255) s.seen[heads[i]]++;
  });
  // No `rand` means the move is only being imagined, and nobody knows where food lands.
  if (ate.some(Boolean)) {
    if (rand) spawnFood(g, rand);
    else g.food = -1;
  }
}

/** null while the round is on; otherwise who won. Both dead: the longer snake takes it. */
export function winner(g: Duel): 0 | 1 | 'draw' | null {
  const [a, b] = g.snakes;
  if (a.alive && b.alive) return a.eaten >= TARGET ? 0 : b.eaten >= TARGET ? 1 : null;
  if (a.alive !== b.alive) return a.alive ? 0 : 1;
  return a.eaten === b.eaten ? 'draw' : a.eaten > b.eaten ? 0 : 1;
}

// ---- what the agent sees ----
export const FEATURES = [
  'room to move',
  'escape routes',
  'board share',
  'food distance',
  'food race',
  'length lead',
  'eats now',
  'head-on risk',
  'tail in reach',
  'rival room',
  'going in circles',
] as const;

const INF = 9999;
const queue = new Int32Array(CELLS);

function flood(from: number, blocked: Uint8Array, dist: Int32Array): number {
  dist.fill(INF);
  dist[from] = 0;
  queue[0] = from;
  let count = 1;
  for (let i = 0; i < count; i++) {
    const c = queue[i];
    for (const n of STEPS[c]) {
      if (blocked[n] || dist[n] !== INF) continue;
      dist[n] = dist[c] + 1;
      queue[count++] = n;
    }
  }
  return count - 1;
}

const blocked = new Uint8Array(CELLS);
const mine = new Int32Array(CELLS);
const theirs = new Int32Array(CELLS);

/** Describe the board if snake `me` moves in direction `d`, or null if that move is certain death. */
export function features(g: Duel, me: 0 | 1, d: Dir): number[] | null {
  const a = g.snakes[me];
  const b = g.snakes[1 - me];
  const head = next(a.body[0], d);
  if (head < 0 || d === opposite(a.dir)) return null;
  const eats = head === g.food;
  blocked.fill(0);
  a.body.forEach((c, i) => {
    if (eats || i < a.body.length - 1) blocked[c] = 1;
  });
  b.body.forEach((c, i) => {
    if (i < b.body.length - 1) blocked[c] = 1;
  });
  if (blocked[head]) return null;
  blocked[head] = 1;
  const rival = b.body[0];
  const room = flood(head, blocked, mine);
  const rivalRoom = flood(rival, blocked, theirs);
  let share = 0;
  let free = 0;
  for (let c = 0; c < CELLS; c++) {
    if (blocked[c]) continue;
    free++;
    if (mine[c] < theirs[c]) share++;
    else if (mine[c] > theirs[c]) share--;
  }
  const len = a.body.length + (eats ? 1 : 0);
  const tail = a.body[a.body.length - (eats ? 1 : 2)] ?? head;
  const risk = STEPS[rival].includes(head) ? (len > b.body.length ? 0.5 : 1) : 0;
  const foodMine = eats ? 0 : g.food < 0 ? INF : mine[g.food];
  const foodTheirs = g.food < 0 ? INF : theirs[g.food];
  const far = 2 * N;
  return [
    Math.min(1, room / (len * 2)),
    STEPS[head].filter((n) => !blocked[n]).length / 3,
    share / Math.max(1, free),
    1 - Math.min(foodMine, far) / far,
    eats ? 1 : Math.max(-1, Math.min(1, (Math.min(foodTheirs, far) - Math.min(foodMine, far)) / 8)),
    Math.max(-1, Math.min(1, (len - b.body.length) / 8)),
    eats ? 1 : 0,
    risk,
    STEPS[tail].some((n) => n === head || mine[n] < INF) ? 1 : 0,
    Math.min(1, rivalRoom / (b.body.length * 2)),
    Math.log2(1 + a.seen[head]) / 3, // keeps growing, so no loop is ever worth staying in
  ];
}

// ---- the value network: 11 inputs, 16 tanh units, one tanh output ----
export const HID = 16;
export const IN = FEATURES.length;
export const PARAMS = HID * (IN + 1) + HID + 1;

/** Expected result for the mover, from -1 (loses) to 1 (wins). `h` receives the hidden layer. */
export function value(w: ArrayLike<number>, x: number[], h: number[] = new Array(HID)): number {
  let k = 0;
  let out = w[PARAMS - 1];
  const base = HID * (IN + 1);
  for (let j = 0; j < HID; j++) {
    let s = 0;
    for (let i = 0; i < IN; i++) s += w[k++] * x[i];
    h[j] = Math.tanh(s + w[k++]);
    out += w[base + j] * h[j];
  }
  return Math.tanh(out);
}

/** What stepping onto a cell it has already been to costs, in training and when it looks ahead. */
export const REPEAT = 0.2;
const CIRCLES = FEATURES.indexOf('going in circles');
export const toll = (x: number[]) => REPEAT * x[CIRCLES];

export interface Choice {
  dir: Dir;
  /** Value of each direction; null for moves that crash. */
  values: (number | null)[];
}

const ALL: Dir[] = [0, 1, 2, 3];
const copy = (g: Duel): Duel => ({ ...g, snakes: g.snakes.map((s) => ({ ...s, body: s.body.slice(), seen: s.seen.slice() })) as [Snake, Snake] });

/** The network's own opinion of each move. Training uses this one. */
export function glance(w: ArrayLike<number>, g: Duel, me: 0 | 1): (number | null)[] {
  return ALL.map((d) => {
    const f = features(g, me, d);
    return f && value(w, f);
  });
}

/**
 * The network, one exchange deeper: play each move against each reply the other
 * snake could make at the same moment, and score where that leaves it.
 */
export function choose(w: ArrayLike<number>, g: Duel, me: 0 | 1): Choice {
  const foe = (1 - me) as 0 | 1;
  const replies = ALL.filter((d) => features(g, foe, d));
  if (!replies.length) replies.push(g.snakes[foe].dir);
  const values = ALL.map((d) => {
    const f = features(g, me, d);
    if (!f) return null;
    let worst = Infinity;
    let sum = 0;
    for (const r of replies) {
      const n = copy(g);
      step(n, me === 0 ? [d, r] : [r, d], null);
      const won = winner(n);
      const v = won === null ? Math.max(-1, ...glance(w, n, me).map((x) => x ?? -1)) : won === 'draw' ? -0.6 : won === me ? 1 : -1;
      worst = Math.min(worst, v);
      sum += v;
    }
    return 0.5 * worst + (0.5 * sum) / replies.length - toll(f);
  });
  return pick(g, me, values);
}

/** The network on its own: no looking ahead, so it walks into trouble sooner. */
export const impulse = (w: ArrayLike<number>, g: Duel, me: 0 | 1): Choice => pick(g, me, glance(w, g, me));

/** The best-valued direction, or straight on if every move crashes. */
function pick(g: Duel, me: 0 | 1, values: (number | null)[]): Choice {
  let dir = g.snakes[me].dir;
  let best = -Infinity;
  values.forEach((v, d) => {
    if (v !== null && v > best) {
      best = v;
      dir = d as Dir;
    }
  });
  return { dir, values };
}

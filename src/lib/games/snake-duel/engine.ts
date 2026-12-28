/**
 * Snake duel: two snakes, one board, one piece of food. Both move at the same
 * time. Shared by the browser and the trainer (scripts/snake-duel/train.mjs).
 *
 * Cells are flat indices (y * N + x). A snake is a list of cells, head first.
 */
export const N = 17;
export const CELLS = N * N;
export const START_LENGTH = 4;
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
  /** The tick food was last eaten. */
  fed: number;
}

export const next = (cell: number, d: Dir): number => {
  const x = (cell % N) + DIRS[d][0];
  const y = Math.floor(cell / N) + DIRS[d][1];
  return x < 0 || y < 0 || x >= N || y >= N ? -1 : y * N + x;
};
export const opposite = (d: Dir) => ((d + 2) % 4) as Dir;

/** The four cells beside each cell, flat. CELLS stands for the wall. */
const NEAR = new Int16Array(CELLS * 4);
for (let c = 0; c < CELLS; c++) for (const d of [0, 1, 2, 3] as Dir[]) NEAR[c * 4 + d] = next(c, d) < 0 ? CELLS : next(c, d);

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
    fed: 0,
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
    g.fed = g.ticks;
    if (rand) spawnFood(g, rand);
    else g.food = -1;
  }
}

/** null until a snake crashes; then who won. Both dead: the longer snake takes it. */
export function winner(g: Duel): 0 | 1 | 'draw' | null {
  const [a, b] = g.snakes;
  if (a.alive && b.alive) return null;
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
    const t = dist[c] + 1;
    for (let e = c * 4, end = e + 4; e < end; e++) {
      const n = NEAR[e];
      if (n === CELLS || blocked[n] || dist[n] !== INF) continue;
      dist[n] = t;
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

// ---- Hard: several moves ahead ----
// This runs hundreds of times per move, on phones too, so the search plays moves
// on one flat copy of the board and takes them back, and allocates nothing.
const DEPTH = 12;
/** Each snake's cells run from `from` (head) to `to` (tail). Moving steps both back by one. */
const cells = [new Int16Array(CELLS + DEPTH + 1), new Int16Array(CELLS + DEPTH + 1)];
const from = [0, 0];
const to = [0, 0];
const facing = [0, 0];
const eaten = [0, 0];
let meal = -1;
/** Cells with a snake on them. The extra cell is the wall. */
const taken = new Uint8Array(CELLS + 1);

function load(g: Duel) {
  taken.fill(0);
  taken[CELLS] = 1;
  g.snakes.forEach((s, i) => {
    cells[i].set(s.body, DEPTH);
    from[i] = DEPTH;
    to[i] = DEPTH + s.body.length - 1;
    facing[i] = s.dir;
    eaten[i] = s.eaten;
    for (const c of s.body) taken[c] = 1;
  });
  meal = g.food;
}

/** One bit per direction that doesn't crash into something already there, or straight on if they all do. */
function open(i: number): number {
  const at = cells[i][from[i]] * 4;
  const tail0 = cells[0][to[0]];
  const tail1 = cells[1][to[1]];
  const back = (facing[i] + 2) % 4;
  let ok = 0;
  for (let d = 0; d < 4; d++) {
    const c = NEAR[at + d];
    if (d !== back && (!taken[c] || c === tail0 || c === tail1)) ok |= 1 << d;
  }
  return ok || 1 << facing[i];
}

// The board as one number per row, one bit per cell, so a whole row spreads at once.
const FULL = (1 << N) - 1;
const COL = Int8Array.from({ length: CELLS }, (_, c) => c % N);
const ROW = Int8Array.from({ length: CELLS }, (_, c) => Math.floor(c / N));
/** Cells nobody has claimed and no body covers. */
const spare = new Int32Array(N);
/** Each snake's newest cells, with an empty row either side of the board. */
const front = [new Int32Array(N + 2), new Int32Array(N + 2)];

const claimed = [0, 0];

function bits(n: number): number {
  n -= (n >> 1) & 0x55555555;
  n = (n & 0x33333333) + ((n >> 2) & 0x33333333);
  return (((n + (n >> 4)) & 0x0f0f0f0f) * 0x01010101) >> 24;
}

/** Spread one snake a cell in every direction. Returns how many cells it claimed. */
function spread(f: Int32Array): number {
  let count = 0;
  let above = 0;
  let row = f[1];
  for (let y = 0; y < N; y++) {
    const below = f[y + 2];
    const near = (row << 1) | (row >> 1) | above | below;
    const fresh = near & spare[y];
    if (fresh) {
      spare[y] ^= fresh;
      count += bits(fresh);
    }
    f[y + 1] = fresh;
    above = row;
    row = below;
  }
  return count;
}

/**
 * Score the position for `me`, from -1 to 1, by racing both heads outward at once.
 * Unlike the network, it knows a body cell opens up once the tail has passed.
 */
function judge(me: 0 | 1): number {
  const foe = 1 - me;
  const long = to[me] - from[me] + 1;
  const foeLong = to[foe] - from[foe] + 1;
  spare.fill(FULL);
  for (let i = 0; i < 2; i++) {
    const body = cells[i];
    for (let k = from[i]; k <= to[i]; k++) spare[ROW[body[k]]] &= ~(1 << COL[body[k]]);
    const head = body[from[i]];
    front[i].fill(0);
    front[i][ROW[head] + 1] = 1 << COL[head];
  }
  // The longer snake wins a head-on, so it gets the cells both reach together.
  const lead = long > foeLong ? me : foe;
  claimed[0] = claimed[1] = 0;
  const mealRow = meal < 0 ? 0 : ROW[meal] + 1;
  const mealBit = meal < 0 ? 0 : 1 << COL[meal];
  /** Moves until I reach the food, if I'm the one who gets there first. */
  let fed = 0;
  for (let t = 1; ; t++) {
    // Both tails move up one.
    for (let i = 0; i < 2; i++) {
      const k = to[i] - t + 1;
      if (k > from[i]) spare[ROW[cells[i][k]]] |= 1 << COL[cells[i][k]];
    }
    const a = spread(front[lead]);
    const b = spread(front[1 - lead]);
    if (!a && !b) break;
    claimed[lead] += a;
    claimed[1 - lead] += b;
    if (front[me][mealRow] & mealBit) fed = t;
  }
  const mine = claimed[me];
  const theirs = claimed[foe];
  let v = (0.15 * (mine - theirs)) / (mine + theirs + 1) + 0.6 * Math.tanh((long - foeLong) / 12);
  // Less space than body is a trap closing.
  if (mine < long) v -= 0.5 * (1 - mine / long);
  if (theirs < foeLong) v += 0.4 * (1 - theirs / foeLong);
  if (meal >= 0) {
    const head = cells[me][from[me]];
    const apart = Math.abs(COL[meal] - COL[head]) + Math.abs(ROW[meal] - ROW[head]);
    v -= 0.3 * Math.min(1, (fed || apart + 6) / (2 * N));
  }
  return Math.max(-0.95, Math.min(0.95, v));
}

/** Positions Hard may judge per move: about two milliseconds on a laptop. */
const LOOKS = 300;
/** With no food eaten for this many ticks, the snakes are circling each other. */
const STALE = 100;

/**
 * Hard: search as many moves ahead as LOOKS allows (usually three or four),
 * assuming the other snake always finds its best reply. The network says which
 * moves to try first, and settles it when every move looks lost.
 */
export function plan(w: ArrayLike<number>, g: Duel, me: 0 | 1, rand: Rand): Choice {
  const foe = (1 - me) as 0 | 1;
  let looks = LOOKS;
  let spent = false;
  load(g);

  /** My best move's value, `depth` more exchanges deep. */
  const search = (depth: number, low: number, high: number, ply: number): number => {
    if (!depth) {
      if (--looks < 0) spent = true;
      return spent ? 0 : judge(me);
    }
    const moves = open(me);
    let best = -Infinity;
    for (let d = 0; d < 4; d++) {
      if (!(moves & (1 << d))) continue;
      best = Math.max(best, answer(d, depth, Math.max(low, best), high, ply));
      if (best >= high || spent) break;
    }
    return best;
  };
  /** The value of move `d` against the reply that hurts most. */
  const answer = (d: number, depth: number, low: number, high: number, ply: number): number => {
    const replies = open(foe);
    let worst = Infinity;
    for (let r = 0; r < 4; r++) {
      if (!(replies & (1 << r))) continue;
      worst = Math.min(worst, exchange(d, r, depth, low, Math.min(high, worst), ply + 1));
      if (worst <= low || spent) break;
    }
    return worst;
  };
  /** Play both moves by the rules in `step`, value the result, and take them back. */
  const exchange = (d: number, r: number, depth: number, low: number, high: number, ply: number): number => {
    const a = NEAR[cells[me][from[me]] * 4 + d];
    const b = NEAR[cells[foe][from[foe]] * 4 + r];
    const food = meal;
    const ateA = a === food;
    const ateB = b === food;
    const tailA = cells[me][to[me]];
    const tailB = cells[foe][to[foe]];
    if (!ateA) taken[tailA] = 0;
    if (!ateB) taken[tailB] = 0;
    const deadA = taken[a] === 1 || a === b;
    const deadB = taken[b] === 1 || a === b;
    let v: number;
    if (deadA || deadB) {
      const lead = deadA && deadB ? eaten[me] - eaten[foe] : deadA ? -1 : 1;
      // Win soon, lose late.
      v = !lead ? -0.7 : lead > 0 ? 1 - ply * 0.002 : -1 + ply * 0.002;
    } else {
      const wasA = facing[me];
      const wasB = facing[foe];
      facing[me] = d;
      facing[foe] = r;
      cells[me][--from[me]] = a;
      cells[foe][--from[foe]] = b;
      taken[a] = taken[b] = 1;
      if (ateA) eaten[me]++;
      else to[me]--;
      if (ateB) eaten[foe]++;
      else to[foe]--;
      // Nobody knows where the next food lands.
      if (ateA || ateB) meal = -1;
      v = search(depth - 1, low, high, ply);
      meal = food;
      if (ateA) eaten[me]--;
      else to[me]++;
      if (ateB) eaten[foe]--;
      else to[foe]++;
      taken[a] = taken[b] = 0;
      from[me]++;
      from[foe]++;
      facing[me] = wasA;
      facing[foe] = wasB;
    }
    taken[tailA] = taken[tailB] = 1;
    return v;
  };

  const first = choose(w, g, me);
  const can = open(me);
  const moves = ALL.filter((d) => can & (1 << d)).sort((a, b) => (first.values[b] ?? -2) - (first.values[a] ?? -2));
  let values: (number | null)[] = first.values;
  for (let depth = 1; depth <= DEPTH; depth++) {
    const now: (number | null)[] = [null, null, null, null];
    for (const d of moves) now[d] = answer(d, depth, -Infinity, Infinity, 0);
    if (spent) break;
    const top = Math.max(...moves.map((d) => now[d]!));
    // Lost against perfect play: keep the last plan, since the other snake may slip.
    if (top < -0.9 && depth > 1) break;
    values = now;
    if (top > 0.9) break;
    moves.sort((a, b) => now[b]! - now[a]!);
  }
  const choice = pick(g, me, values);
  // Break a standoff with another move, as long as it isn't a bad one.
  if (g.ticks - g.fed > STALE && rand() < 0.15) {
    const others = moves.filter((d) => d !== choice.dir && (values[d] ?? -1) > -0.5);
    if (others.length) choice.dir = others[Math.floor(rand() * others.length)];
  }
  return choice;
}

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

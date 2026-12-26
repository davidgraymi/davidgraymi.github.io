// How to get each game on /play to a moment worth a picture: one scene per slug,
// played through the page's own controls. scripts/game-thumbnails.mjs runs the
// scene, stops the clock and takes the screenshots.
//
// Time inside the page is fake and only moves in `run(ms)`, so nothing happens
// between two reads and the picture is never a frame late. The boards drawn on a
// canvas are read back from their own draw calls (`drawn()`, see `spy`).

/** Runs in the page before its scripts: a seeded Math.random and a log of canvas draw calls. */
export function spy(seed) {
  let a = seed >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const proto = CanvasRenderingContext2D.prototype;
  const logs = new WeakMap();
  const log = (ctx) => logs.get(ctx.canvas) ?? logs.set(ctx.canvas, { ops: [], path: [] }).get(ctx.canvas);
  const wrap = (name, before) => {
    const real = proto[name];
    proto[name] = function (...args) {
      before(log(this), args, this);
      return real.apply(this, args);
    };
  };
  const fresh = (l) => {
    l.ops = [];
    l.path = [];
  };
  // Every frame starts with one of these, so a log only ever holds the last frame.
  wrap('setTransform', fresh);
  wrap('clearRect', fresh);
  wrap('fillRect', (l, [x, y, w, h], ctx) => {
    if (x === 0 && y === 0) fresh(l);
    l.ops.push({ op: 'rect', x, y, w, h, alpha: ctx.globalAlpha });
  });
  wrap('beginPath', (l) => (l.path = []));
  wrap('moveTo', (l, [x, y]) => l.path.push([x, y]));
  wrap('lineTo', (l, [x, y]) => l.path.push([x, y]));
  wrap('arc', (l, [x, y, r]) => l.ops.push({ op: 'arc', x, y, r }));
  wrap('roundRect', (l, [x, y, w, h]) => l.ops.push({ op: 'round', x, y, w, h }));
  wrap('stroke', (l, _args, ctx) => l.ops.push({ op: 'line', width: ctx.lineWidth, pts: l.path }));
  window.__drawn = (sel) => log(document.querySelector(sel).getContext('2d')).ops;
}

const near = (a, b) => Math.abs(a - b) < 1e-6;
const ARROWS = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'];
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

/** The tools a scene plays with. */
export function kit(page) {
  const k = {
    page,
    $: (sel) => page.locator(sel).first(),
    /** Let `ms` pass in the game. The short real pause lets a bot's worker answer. */
    async run(ms, real = 0) {
      await page.clock.runFor(ms);
      if (real) await new Promise((r) => setTimeout(r, real));
    },
    drawn: (sel) => page.evaluate((s) => window.__drawn(s), sel),
    text: (sel) => page.evaluate((s) => document.querySelector(s).textContent.trim(), sel),
    num: async (sel) => Number((await k.text(sel)).replace(/[^\d.-]/g, '')),
    /** Click through the DOM: no scrolling, no waiting on an animation the clock has stopped. */
    click: (sel, i = 0) => page.evaluate(([s, n]) => document.querySelectorAll(s)[n].click(), [sel, i]),
    press: (key) => page.keyboard.press(key),
    /** Run the clock until `done` says so. Throws when it never does, so a broken scene is loud. */
    async until(done, what, { step = 100, real = 15, max = 600 } = {}) {
      for (let i = 0; i < max; i++) {
        if (await done()) return;
        await k.run(step, real);
      }
      throw new Error(`gave up waiting for ${what}`);
    },
    status: (sel, re) => k.until(async () => re.test(await k.text(sel)), `${sel} to say ${re}`),
    /** Point the mouse at a spot on an element, given as fractions of its size. */
    async point(sel, fx, fy) {
      const b = await page.locator(sel).first().boundingBox();
      await page.mouse.move(b.x + b.width * fx, b.y + b.height * fy);
    },
  };
  return k;
}

/** Steps from `from` to every cell of a w-wide grid, or -1 where it can't get. */
function distances(w, h, from, blocked) {
  const d = new Array(w * h).fill(-1);
  d[from] = 0;
  const queue = [from];
  for (const c of queue)
    for (const n of neighbors(w, h, c)) {
      if (n < 0 || d[n] >= 0 || blocked(n)) continue;
      d[n] = d[c] + 1;
      queue.push(n);
    }
  return d;
}
/** Up, right, down, left of a cell; -1 off the board. */
const neighbors = (w, h, c) =>
  DX.map((dx, i) => {
    const x = (c % w) + dx;
    const y = Math.floor(c / w) + DY[i];
    return x < 0 || y < 0 || x >= w || y >= h ? -1 : y * w + x;
  });
/** Which way a line's last (or first) moving point is going, and the cell it will reach. */
function heading(w, prev, tip) {
  const dx = tip[0] - prev[0];
  const dy = tip[1] - prev[1];
  if (Math.abs(dx) + Math.abs(dy) < 1e-3) return null;
  const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0;
  return { dir, cell: (Math.floor(prev[1]) + DY[dir]) * w + Math.floor(prev[0]) + DX[dir] };
}

// Pen strokes for each digit on a 0–1 square.
const curve = (cx, cy, rx, ry, a0, a1) =>
  Array.from({ length: 25 }, (_, i) => {
    const a = ((a0 + ((a1 - a0) * i) / 24) * Math.PI) / 180;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  });
const STROKES = [
  [curve(0.5, 0.5, 0.19, 0.29, -90, 270)],
  [[[0.53, 0.2], [0.48, 0.8]]],
  [[...curve(0.49, 0.36, 0.17, 0.15, 190, 380), [0.33, 0.77], [0.7, 0.77]]],
  [[...curve(0.47, 0.35, 0.17, 0.14, 205, 440), ...curve(0.47, 0.64, 0.19, 0.16, -80, 150)]],
  [[[0.36, 0.22], [0.32, 0.52], [0.68, 0.5]], [[0.66, 0.24], [0.61, 0.8]]],
  [[[0.67, 0.22], [0.39, 0.23], [0.37, 0.46], ...curve(0.48, 0.61, 0.18, 0.17, -100, 140)]],
  [[[0.6, 0.2], [0.42, 0.4], ...curve(0.5, 0.63, 0.16, 0.15, 190, 550)]],
  [[[0.32, 0.24], [0.68, 0.24], [0.47, 0.8]]],
  [[...curve(0.5, 0.35, 0.14, 0.14, 90, 450), ...curve(0.5, 0.65, 0.17, 0.16, -90, 270)]],
  [[...curve(0.49, 0.37, 0.15, 0.15, 0, 360), [0.61, 0.8]]],
];

/** The slide that leaves the best board two moves on, big tiles in the bottom left corner. */
function slide2048(board) {
  const lines = [
    (i, j) => j * 4 + i,
    (i, j) => i * 4 + 3 - j,
    (i, j) => (3 - j) * 4 + i,
    (i, j) => i * 4 + j,
  ];
  const slide = (b, dir) => {
    const out = Array(16).fill(0);
    for (let i = 0; i < 4; i++) {
      const row = [0, 1, 2, 3].map((j) => b[lines[dir](i, j)]).filter(Boolean);
      for (let j = 0; j < row.length; j++) if (row[j] === row[j + 1]) row.splice(j, 2, row[j] * 2);
      row.forEach((v, j) => (out[lines[dir](i, j)] = v));
    }
    return out.some((v, c) => v !== b[c]) ? out : null;
  };
  // A snake from the corner: along the bottom row, then back along the one above.
  const WEIGHT = [1, 2, 3, 4, 8, 7, 6, 5, 9, 10, 11, 12, 16, 15, 14, 13].map((w) => 1.6 ** w);
  const value = (b) => b.reduce((s, v, c) => s + v * WEIGHT[c], 0) * (1 + 0.08 * b.filter((v) => !v).length);
  const look = (b, depth) => {
    let best = { value: -1, dir: -1 };
    for (let dir = 0; dir < 4; dir++) {
      const after = slide(b, dir);
      if (!after) continue;
      let v = value(after);
      if (depth) {
        const open = after.flatMap((t, c) => (t ? [] : [c]));
        v = open.reduce((s, c) => s + Math.max(0, look(after.with(c, 2), depth - 1).value), 0) / open.length;
      }
      if (v > best.value) best = { value: v, dir };
    }
    return best;
  };
  return ARROWS[look(board, 2).dir];
}

export const scenes = {
  async 'four-in-a-row'(k) {
    const read = () =>
      k.page.evaluate(() => {
        const g = Array.from({ length: 6 }, () => Array(7).fill(''));
        document.querySelectorAll('[data-cell]').forEach((el) => {
          const [r, c] = el.dataset.cell.split('-').map(Number);
          g[r][c] = el.dataset.who ?? '';
        });
        return g;
      });
    // Would `who` have four in a row after playing column c?
    const wins = (g, c, who) => {
      const r = g.findIndex((row) => !row[c]);
      if (r < 0) return false;
      return [[0, 1], [1, 0], [1, 1], [1, -1]].some(([dr, dc]) => {
        let n = 1;
        for (const s of [1, -1]) for (let i = 1; g[r + dr * i * s]?.[c + dc * i * s] === who; i++) n++;
        return n >= 4;
      });
    };
    const yours = /Your move/;
    await k.status('[data-c4-status]', yours);
    for (const plan of [3, 3, 2, 4, 3, 2, 4]) {
      const g = await read();
      const open = [3, 2, 4, 1, 5, 0, 6].filter((c) => !g[5][c]);
      // Take a win only if there is nothing else to do: the picture is of a game still on.
      const lets = (c) => {
        const after = g.map((row) => [...row]);
        after[after.findIndex((row) => !row[c])][c] = 'human';
        return open.some((o) => wins(after, o, 'model'));
      };
      const block = open.find((c) => wins(g, c, 'model'));
      const quiet = [plan, ...open].filter((c) => open.includes(c) && !wins(g, c, 'human') && !lets(c));
      await k.press(String((block ?? quiet[0] ?? open[0]) + 1));
      await k.status('[data-c4-status]', yours);
    }
  },

  async reversi(k) {
    const best = () => k.page.evaluate(() => !!document.querySelector('[data-rv-cell][data-best]'));
    for (let i = 0; i < 10; i++) {
      await k.until(best, 'its ratings');
      await k.click('[data-rv-cell][data-best]');
    }
    await k.until(best, 'its ratings');
  },

  async 'rock-paper-scissors'(k) {
    // A habit it can learn, with a few throws that break it.
    for (const t of 'rprsrprprsrpsrrprspr') {
      await k.press(t);
      await k.run(100);
    }
  },

  async 'minesweeper-race'(k) {
    const left = () => k.num('[data-ms-left="you"]');
    const start = await left();
    // The hint marks what can be proved, so follow it, at a person's pace.
    while ((await left()) > start * 0.42) {
      await k.click('[data-ms-hint]');
      const { safe, mine } = await k.page.evaluate(() => {
        const at = (h) => [...document.querySelectorAll('[data-ms-cell]')].flatMap((el, i) => (el.dataset.hint === h && el.dataset.state === 'hidden' ? [i] : []));
        return { safe: at('safe'), mine: at('mine') };
      });
      for (const c of mine) await k.page.locator('[data-ms-cell]').nth(c).dispatchEvent('contextmenu');
      for (const c of safe) {
        await k.click('[data-ms-cell]', c);
        await k.run(1500);
      }
    }
  },

  async 'beat-the-bot'(k) {
    const canvas = '[data-tvb-canvas="human"]';
    await k.click('[data-tvb-start]');
    await k.run(3200);
    // Full-strength cells are the falling piece, fainter ones the stack.
    const look = async () => {
      const size = await k.page.evaluate((s) => document.querySelector(s).width / 10, canvas);
      const cells = (await k.drawn(canvas)).filter((o) => o.op === 'rect' && o.w > size * 0.7 && o.w < size);
      const at = (o) => [Math.round(o.x / size - 0.06), Math.round(o.y / size - 0.06)];
      return { piece: cells.filter((o) => o.alpha === 1).map(at), stack: new Set(cells.filter((o) => o.alpha < 1).map((o) => at(o).join())) };
    };
    const judge = (piece, stack) => {
      let drop = 0;
      const lands = (d) => piece.some(([x, y]) => y + d >= 20 || stack.has(`${x},${y + d}`));
      while (!lands(drop + 1)) drop++;
      const full = new Set(stack);
      piece.forEach(([x, y]) => full.add(`${x},${y + drop}`));
      let lines = 0;
      for (let y = 0; y < 20; y++) lines += Array.from({ length: 10 }, (_, x) => full.has(`${x},${y}`)).every(Boolean);
      let holes = 0;
      let bumps = 0;
      let height = 0;
      let prev = null;
      for (let x = 0; x < 10; x++) {
        let top = 0;
        while (top < 20 && !full.has(`${x},${top}`)) top++;
        for (let y = top; y < 20; y++) holes += !full.has(`${x},${y}`);
        height += 20 - top;
        if (prev !== null) bumps += Math.abs(top - prev);
        prev = top;
      }
      return 0.76 * lines - 0.51 * height - 0.36 * holes * 2 - 0.18 * bumps;
    };
    const play = async () => {
      let best = { value: -Infinity };
      for (let rot = 0; rot < 4; rot++) {
        const { piece, stack } = await look();
        const xs = piece.map(([x]) => x);
        for (let dx = -Math.min(...xs); dx <= 9 - Math.max(...xs); dx++) {
          const value = judge(piece.map(([x, y]) => [x + dx, y]), stack);
          if (value > best.value) best = { value, rot, dx };
        }
        await k.press('ArrowUp');
      }
      for (let i = 0; i < best.rot; i++) await k.press('ArrowUp');
      for (let i = 0; i < Math.abs(best.dx); i++) await k.press(best.dx < 0 ? 'ArrowLeft' : 'ArrowRight');
    };
    for (let i = 0; i < 33; i++) {
      await k.run(350);
      await play();
      await k.run(850);
      await k.press(' ');
    }
    // The last piece is on its way down, already over its spot.
    await k.run(350);
    await play();
    await k.run(3000);
  },

  async 'air-hockey'(k) {
    const canvas = '[data-ah-canvas]';
    const score = async () => [await k.num('[data-ah-score="human"]'), await k.num('[data-ah-score="agent"]')];
    await k.click('[data-ah-start]');
    let last = null;
    await k.until(
      async () => {
        const arcs = (await k.drawn(canvas)).filter((o) => o.op === 'arc');
        const puck = arcs.filter((o) => near(o.r, 0.045)).at(-1);
        const you = arcs.filter((o) => near(o.r, 0.07)).at(-1);
        const vy = last ? puck.y - last.y : 0;
        const vx = last ? puck.x - last.x : 0;
        last = puck;
        const [a, b] = await score();
        const forecast = (await k.drawn(canvas)).some((o) => o.op === 'line' && near(o.width, 0.007) && o.pts.length > 2);
        if (a + b >= 3 && a && forecast && vy < -0.02 && Math.abs(vx) > 0.01 && puck.y > 0.75 && puck.y < 1.05) return true;
        // Hit it when it's on your side and you're behind it; otherwise mind the goal.
        const reach = puck.y > 0.88 && you.y > puck.y + 0.04;
        const to = reach ? [puck.x + (puck.x - 0.5) * 0.12, puck.y] : [0.5 + (puck.x - 0.5) * 0.45, puck.y > 0.88 ? 1.5 : 1.36];
        await k.point(canvas, Math.min(0.92, Math.max(0.08, to[0])), to[1] / 1.6);
        return false;
      },
      'a rally at 3 goals or more',
      { step: 33, real: 0, max: 6000 },
    );
  },

  async 'draw-a-digit'(k) {
    const pad = '[data-knn-pad]';
    await k.until(async () => /\d/.test(await k.text('[data-knn-ask]')), 'a digit to draw');
    const draw = async (digit) => {
      const box = await k.page.locator(pad).boundingBox();
      const go = (p) => [box.x + p[0] * box.width, box.y + p[1] * box.height];
      for (const stroke of STROKES[digit]) {
        await k.page.mouse.move(...go(stroke[0]));
        await k.page.mouse.down();
        for (const p of stroke.slice(1)) await k.page.mouse.move(...go(p), { steps: 4 });
        await k.page.mouse.up();
      }
      await k.run(900);
    };
    const read = () => k.num('[data-knn-score="read"]');
    for (let i = 0; i < 40; i++) {
      const digit = await k.num('[data-knn-ask]');
      const before = await read();
      await draw(digit);
      // Stop on one with some shape to it; a 1 or a 7 makes a dull picture.
      if ((await read()) >= 3 && (await read()) > before && [2, 3, 5, 6, 8, 9].includes(digit)) return;
      if ((await read()) === before) await k.click('[data-knn-clear]');
    }
    throw new Error('the classifier never read three digits');
  },

  async checkers(k) {
    const yours = /^(Your move|You must)/;
    const count = (sel) => k.page.locator(sel).count();
    for (let i = 0; i < 9; i++) {
      await k.status('[data-ck-status]', yours);
      await k.click('[data-ck-square][data-movable]', i % (await count('[data-ck-square][data-movable]')));
      while (await count('[data-ck-square][data-target]')) await k.click('[data-ck-square][data-target]');
    }
    await k.status('[data-ck-status]', yours);
    // Pick a piece up, so its moves show.
    await k.click('[data-ck-square][data-movable]');
  },

  async 'is-it-poisonous'(k) {
    await k.until(() => k.page.evaluate(() => !document.querySelector('[data-iip-choice]').disabled), 'a specimen');
    for (let i = 0; i < 40; i++) {
      // Smell first: it settles nearly all of them.
      const odor = await k.page.evaluate(() =>
        [...document.querySelectorAll('[data-attr]')].find((el) => el.querySelector('dt').textContent.trim() === 'odor').querySelector('dd').textContent.trim(),
      );
      await k.press(['none', 'almond', 'anise'].includes(odor) ? 'e' : 'p');
      await k.run(400);
      const right = /^Correct/.test(await k.text('[data-iip-result]'));
      const steps = await k.page.locator('[data-iip-path] li').count();
      if (i >= 5 && right && steps >= 4) return;
      await k.press('n');
      await k.run(100);
    }
    throw new Error('no specimen with a path worth showing');
  },

  async 'dots-and-boxes'(k) {
    const N = 4;
    // Lines sit N across for each of N + 1 rows, then N + 1 down for each of N rows.
    const sides = Array.from({ length: N * N }, (_, b) => {
      const x = b % N;
      const y = Math.floor(b / N);
      const v = N * (N + 1) + y * (N + 1) + x;
      return [b, b + N, v, v + 1];
    });
    for (let i = 0; i < 200; i++) {
      await k.status('[data-db-status]', /^(Your move|You took|You win|The bot wins|A draw)/);
      if (/win|draw/.test(await k.text('[data-db-status]'))) {
        await k.click('[data-game-new]');
        continue;
      }
      const lines = await k.page.evaluate(() => [...document.querySelectorAll('[data-db-line]')].map((el) => !!el.dataset.by));
      const [you, bot] = [await k.num('[data-db-count="you"]'), await k.num('[data-db-count="bot"]')];
      if (you && bot && you + bot >= 5 && lines.filter((l) => !l).length >= 5) return;
      const filled = (e) => Math.max(...sides.filter((s) => s.includes(e)).map((s) => s.filter((l) => lines[l]).length));
      const open = lines.flatMap((l, e) => (l ? [] : [e]));
      // Take a box, else a line that gives none away, else whatever is left.
      const rank = (e) => [2, 2, 0, 3][filled(e)];
      const top = Math.max(...open.map(rank));
      const picks = open.filter((e) => rank(e) === top);
      await k.click('[data-db-line]', picks[(i * 7) % picks.length]);
    }
    throw new Error('never a close enough game');
  },

  async 'route-the-robots'(k) {
    const at = () => k.page.evaluate(() => [...document.querySelectorAll('.rtr-robot')].map((el) => el.parentNode.getAttribute('transform').match(/[\d.]+/g).map(Number)));
    await k.until(async () => !(await k.page.locator('[data-ui]').first().isHidden()), 'the puzzle');
    // Look at the solver's plan, then play the first half of it by hand.
    await k.click('[data-panel="play"] [data-action="solve"]');
    const plan = [];
    for (let t = 0; t <= 6; t++) {
      await k.page.evaluate((v) => {
        const s = document.querySelector('[data-scrub]');
        s.value = String(v);
        s.dispatchEvent(new Event('input', { bubbles: true }));
      }, t);
      plan.push(await at());
    }
    await k.click('[data-panel="watch"] [data-action="play"]');
    const give = async (t) => {
      for (let r = 0; r < plan[t].length; r++) {
        const dir = [0, 1, 2, 3].find((d) => near(plan[t][r][0] + DX[d], plan[t + 1][r][0]) && near(plan[t][r][1] + DY[d], plan[t + 1][r][1]));
        await k.click(`[data-panel="play"] [data-robot="${r}"]`);
        await k.click(`[data-move="${dir === undefined ? 'wait' : ARROWS[dir]}"]`);
      }
    };
    for (let t = 0; t < 5; t++) {
      await give(t);
      await k.click('[data-action="step"]');
      await k.run(1000);
    }
    await give(5); // and the next moves lined up
  },

  async 'hidden-fleet'(k) {
    const N = await k.page.evaluate(() => Math.sqrt(document.querySelectorAll('[data-hf-target]').length));
    await k.click('[data-hf-start]');
    const read = () => k.page.evaluate(() => [...document.querySelectorAll('[data-hf-target]')].map((el) => el.dataset.seen));
    for (let i = 0; i < 40; i++) {
      await k.status('[data-hf-status]', /^Your shot/);
      const seen = await read();
      const sunk = await k.page.evaluate(() => ['you', 'bot'].map((s) => document.querySelectorAll(`[data-hf-pip="${s}"][data-sunk]`).length));
      if (i >= 14 && sunk[0] && sunk[1]) return;
      const open = seen.flatMap((s, c) => (s ? [] : [c]));
      // Follow up a hit, along its line if there is one; otherwise search in a pattern.
      const worth = (c) => {
        const next = neighbors(N, N, c);
        const line = next.some((n, d) => seen[n] === 'hit' && seen[neighbors(N, N, n)[d]] === 'hit');
        return line ? 4 : next.some((n) => seen[n] === 'hit') ? 3 : ((c % N) + Math.floor(c / N)) % 2 ? 1 : 0;
      };
      const top = Math.max(...open.map(worth));
      const picks = open.filter((c) => worth(c) === top);
      await k.click('[data-hf-target]', picks[(i * 11 + 5) % picks.length]);
    }
    throw new Error('nobody sank a ship');
  },

  // The date in game-thumbnails.mjs picks the word, one that has already had its day.
  async wordlet(k) {
    for (const word of ['STONE', 'LEARN', 'BRAID']) {
      for (const letter of word) await k.press(letter);
      await k.press('Enter');
      await k.run(1500);
    }
    for (const letter of 'BRE') await k.press(letter);
  },

  async 'race-2048'(k) {
    const left = () => k.num('[data-tr-left]');
    const start = await left();
    while ((await left()) > start - 130) {
      const board = await k.page.evaluate(() => {
        const b = Array(16).fill(0);
        document.querySelectorAll('[data-tr-tiles="you"] .tr-tile').forEach((el) => (b[el.style.getPropertyValue('--y') * 4 + +el.style.getPropertyValue('--x')] = Number(el.textContent)));
        return b;
      });
      const key = slide2048(board);
      if (!key) throw new Error('out of moves');
      await k.press(key);
      await k.run(150, 15);
    }
    await k.run(300, 200);
    await k.run(300);
  },

  async reaction(k) {
    const pad = '[data-panel]';
    const state = () => k.page.evaluate((s) => document.querySelector(s).dataset.state, pad);
    const press = () => k.press(' ');
    const lit = () => k.until(async () => (await state()) === 'lit', 'amber', { step: 10, real: 0, max: 2000 });
    for (const ms of [271, 248, 263, 236]) {
      await press();
      await lit();
      await k.run(ms);
      await press();
    }
    await press();
    await lit();
  },

  async 'snake-duel'(k) {
    const N = 17;
    const canvas = '[data-sd-canvas]';
    const OPEN = '[data-sd-veil]:not([hidden])';
    let asked = '';
    await k.click('[data-sd-start]');
    await k.until(
      async () => {
        if (await k.page.locator(OPEN).count()) {
          await k.click('[data-sd-start]');
          return false;
        }
        const ops = await k.drawn(canvas);
        const food = ops.find((o) => o.op === 'arc' && near(o.r, 0.32));
        const [me, bot] = ops.filter((o) => o.op === 'line' && near(o.width, 0.66)).map((o) => o.pts);
        const h = heading(N, me[1], me[0]);
        if (!h || !food) return false;
        const eaten = [await k.num('[data-sd-stat="you"]'), await k.num('[data-sd-stat="bot"]')];
        const gap = Math.min(...[...me, ...bot].map(([x, y]) => Math.hypot(x - food.x, y - food.y)));
        if (Math.min(...eaten) >= 3 && eaten[0] + eaten[1] >= 8 && gap > 2 && Math.hypot(me[0][0] - bot[0][0], me[0][1] - bot[0][1]) > 4) return true;
        if (asked === `${h.cell}`) return false;
        asked = `${h.cell}`;
        const taken = new Set([...me, ...bot].map(([x, y]) => Math.floor(y) * N + Math.floor(x)));
        const danger = new Set(bot[1] ? neighbors(N, N, heading(N, bot[1], bot[0])?.cell ?? 0) : []);
        const goal = Math.floor(food.y) * N + Math.floor(food.x);
        const from = distances(N, N, goal, (c) => taken.has(c));
        const room = (c) => distances(N, N, c, (q) => taken.has(q)).filter((d) => d >= 0).length;
        const options = neighbors(N, N, h.cell)
          .map((c, dir) => ({ c, dir }))
          .filter(({ c, dir }) => c >= 0 && !taken.has(c) && (dir + 2) % 4 !== h.dir)
          .map((o) => ({ ...o, cost: (danger.has(o.c) ? 40 : 0) + (from[o.c] < 0 ? 100 : from[o.c]) + (room(o.c) < me.length * 2 ? 200 : 0) }))
          .sort((a, b) => a.cost - b.cost);
        if (options.length && options[0].dir !== h.dir) await k.press(ARROWS[options[0].dir]);
        return false;
      },
      'a round with eight pieces eaten',
      { step: 33, real: 0, max: 8000 },
    );
  },

  async 'lost-signal'(k) {
    const canvas = '[data-lost-signal] [data-canvas]';
    await k.click('[data-lost-signal] [data-start]');
    await k.until(
      async () => {
        if (await k.page.locator('[data-lost-signal] [data-overlay]:not([hidden])').count()) {
          await k.click('[data-lost-signal] [data-start]');
          return false;
        }
        const ops = (await k.drawn(canvas)).filter((o) => o.op === 'rect');
        const packets = ops.filter((o) => o.w === 8 && o.h === 8).slice(0, -1);
        const me = ops.find((o) => o.w === 24);
        const low = packets.filter((p) => p.y > me.y - 90);
        if ((await k.num('[data-score]')) >= 180 && packets.length >= 9 && low.length) return true;
        // Head for the nearest gap, weighing packets by how soon they land.
        const risk = (x) => low.reduce((s, p) => s + (Math.abs(p.x + 4 - x) < 24 ? 200 - (me.y - p.y) : 0), 0) + Math.abs(x - me.x - 12) * 0.25 + Math.abs(x - 180) * 0.04;
        const spots = Array.from({ length: 57 }, (_, i) => 12 + i * 6);
        await k.point(canvas, spots.reduce((a, b) => (risk(b) < risk(a) ? b : a)) / 360, 0.5);
        return false;
      },
      'a crowded sky',
      { step: 33, real: 0, max: 6000 },
    );
  },

  async 'cut-off'(k) {
    const N = 25;
    const canvas = '[data-co-canvas]';
    let asked = -1;
    await k.click('[data-co-start]');
    await k.until(
      async () => {
        if (await k.page.locator('[data-co-veil]:not([hidden])').count()) {
          await k.click('[data-co-start]');
          return false;
        }
        const [me, bot] = (await k.drawn(canvas)).filter((o) => o.op === 'line' && near(o.width, 0.52)).map((o) => o.pts);
        if (me.length < 3 || bot.length < 3 || !/^Round/.test(await k.text('[data-co-status]'))) return false;
        const h = heading(N, me.at(-2), me.at(-1));
        const b = heading(N, bot.at(-2), bot.at(-1));
        if (!h || !b || asked === h.cell) return false;
        if (me.length >= 48) return true;
        asked = h.cell;
        const wall = new Set([...me.slice(0, -1), ...bot.slice(0, -1)].map(([x, y]) => Math.floor(y) * N + Math.floor(x)));
        wall.add(h.cell).add(b.cell);
        const its = distances(N, N, b.cell, (c) => wall.has(c));
        const options = neighbors(N, N, h.cell).flatMap((c, dir) => {
          if (c < 0 || wall.has(c)) return [];
          const mine = distances(N, N, c, (q) => wall.has(q));
          const land = mine.reduce((s, d, q) => s + (d >= 0 && (its[q] < 0 || d < its[q]) ? 1 : 0), 0);
          return [{ dir, land: land + (dir === h.dir ? 0.5 : 0) }];
        });
        options.sort((x, y) => y.land - x.land);
        if (options.length && options[0].dir !== h.dir) await k.press(ARROWS[options[0].dir]);
        return false;
      },
      'a long round',
      { step: 30, real: 4, max: 8000 },
    );
  },

  async pong(k) {
    const canvas = '[data-pong-canvas]';
    let last = null;
    await k.click('[data-pong-start]');
    const { w, h } = await k.page.evaluate((s) => {
      const c = document.querySelector(s);
      const paddles = window.__drawn(s).filter((o) => o.op === 'round');
      const units = paddles[1].x + paddles[1].w + paddles[0].x;
      return { w: units, h: (units * c.clientHeight) / c.clientWidth };
    }, canvas);
    await k.until(
      async () => {
        if (await k.page.locator('[data-pong-veil]:not([hidden])').count()) {
          await k.click('[data-pong-start]');
          return false;
        }
        const ops = await k.drawn(canvas);
        const ball = ops.filter((o) => o.op === 'arc').at(-1);
        if (!ball) return false;
        const paddle = ops.find((o) => o.op === 'round').h;
        const [a, b] = [await k.num('[data-pong-score="left"]'), await k.num('[data-pong-score="right"]')];
        const vx = last ? ball.x - last.x : 0;
        const vy = last ? ball.y - last.y : 0;
        last = ball;
        if (a >= 2 && b >= 1 && Math.abs(vy) > 0.012 && vx > 0 && ball.x > w * 0.55 && ball.x < w * 0.7) return true;
        // Meet it off-center for a steep return. Give the first point away, so there's a score.
        const off = b ? paddle * 0.36 * (ball.y > h / 2 ? 1 : -1) : paddle * 1.5 * (ball.y > h / 2 ? -1 : 1);
        await k.point(canvas, 0.3, Math.min(0.99, Math.max(0.01, (ball.y + off) / h)));
        return false;
      },
      'a rally at 2–1 or later',
      { step: 33, real: 0, max: 9000 },
    );
  },

  async cornered(k) {
    const W = 17;
    const canvas = '[data-cn-canvas]';
    await k.click('[data-cn-start]');
    await k.run(100, 200);
    const cellOf = (x, y) => Math.floor(y) * W + Math.floor(x);
    const total = await k.num('[data-cn-left]');
    await k.until(
      async () => {
        if (await k.page.locator('[data-cn-veil]:not([hidden])').count()) {
          await k.click('[data-cn-start]');
          return false;
        }
        const ops = await k.drawn(canvas);
        const walls = new Set(ops.find((o) => o.op === 'line' && near(o.width, 0.42)).pts.map(([x, y]) => cellOf(x, y)));
        const dots = ops.filter((o) => o.op === 'arc' && near(o.r, 0.17)).map((o) => cellOf(o.x, o.y));
        const hunters = ops.filter((o) => o.op === 'round').map((o) => cellOf(o.x + 0.37, o.y + 0.37));
        const me = ops.find((o) => o.op === 'arc' && near(o.r, 0.41));
        const here = cellOf(me.x, me.y);
        const chased = hunters.map((q) => distances(W, W, q, (c) => walls.has(c)));
        const safe = (c, d) => chased.every((f) => f[c] > d + 1);
        const close = Math.min(...chased.map((f) => f[here]));
        if (dots.length <= total * 0.5 && close >= 3 && /Collect|Ready|wait/.test(await k.text('[data-cn-status]'))) return true;
        // Nearest dot you can reach before any of them, or else the most room.
        const reach = distances(W, W, here, (c) => walls.has(c) || chased.some((f) => f[c] <= 1));
        const goal = dots.filter((c) => reach[c] >= 0 && safe(c, reach[c])).sort((a, b) => reach[a] - reach[b])[0];
        const back = goal === undefined ? null : distances(W, W, goal, (c) => walls.has(c) || chased.some((f) => f[c] <= 1));
        const options = neighbors(W, W, here)
          .map((c, dir) => ({ c, dir }))
          .filter(({ c }) => c >= 0 && !walls.has(c))
          .map((o) => ({ ...o, cost: back && back[o.c] >= 0 ? back[o.c] : 100 - Math.min(...chased.map((f) => f[o.c])) }))
          .sort((a, b) => a.cost - b.cost);
        await k.press(ARROWS[options[0].dir]);
        return false;
      },
      'half the dots',
      { step: 50, real: 6, max: 4000 },
    );
  },
};

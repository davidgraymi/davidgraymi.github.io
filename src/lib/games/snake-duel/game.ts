// DOM wiring for "Snake duel" (src/components/games/SnakeDuel.astro). Rules and
// the agent live in ./engine.ts. Both snakes commit to a turn, then move at the
// same moment; the agent never sees which key you are holding.
import { loop, pageKeys, reducedMotion, say, stage } from '../stage';
import { N, TARGET, choose, newDuel, opposite, step, winner, type Choice, type Dir } from './engine';
import weights from './weights.json';

const PACE: Record<string, number> = { relaxed: 190, even: 135, quick: 90 };
const BAR_MAX_REM = 2.6;
const DEATHS = { wall: 'hit the wall', self: 'ran into itself', other: 'ran into the other snake', 'head-on': 'met head-on' } as const;
type Phase = 'idle' | 'ready' | 'running' | 'paused' | 'over';

export function mount(root: HTMLElement) {
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const $$ = <T extends Element = HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];
  const canvas = $<HTMLCanvasElement>('[data-sd-canvas]');
  const veil = $('[data-sd-veil]');
  const message = $('[data-sd-message]');
  const startBtn = $<HTMLButtonElement>('[data-sd-start]');
  const pauseBtn = $<HTMLButtonElement>('[data-sd-pause]');
  const status = $('[data-sd-status]');
  const bars = $$('[data-sd-bar]');
  const pcts = $$('[data-sd-pct]');
  const paceBtns = $$<HTMLButtonElement>('[data-sd-pace]');
  const stat = (n: string) => $(`[data-sd-stat="${n}"]`);

  let phase: Phase = 'idle';
  let game = newDuel();
  let prev = game.snakes.map((s) => s.body.slice());
  let choice: Choice = { dir: 2, values: [null, null, null, null] };
  let turns: Dir[] = [];
  let pace = 'even';
  let acc = 0;
  let wait = 0;
  const wins = { you: 0, bot: 0 };

  const view = stage(canvas, N, (ctx, c) => {
    ctx.fillStyle = c.line;
    ctx.globalAlpha = 0.7;
    for (let y = 1; y < N; y++) for (let x = 1; x < N; x++) ctx.fillRect(x - 0.035, y - 0.035, 0.07, 0.07);
    ctx.globalAlpha = 1;
    const xy = (cell: number) => [(cell % N) + 0.5, Math.floor(cell / N) + 0.5];

    if (game.food >= 0) {
      const [x, y] = xy(game.food);
      ctx.fillStyle = c.good;
      ctx.beginPath();
      ctx.arc(x, y, 0.32, 0, 7);
      ctx.fill();
    }
    // Slide between cells, so it moves smoothly at any speed.
    const t = phase === 'running' && !reducedMotion() ? Math.min(1, acc / PACE[pace]) : 1;
    game.snakes.forEach((s, i) => {
      const pts = s.body.map(xy);
      const old = prev[i].map(xy);
      if (t < 1 && s.alive) {
        const [hx, hy] = old[0];
        const tail = old[old.length - 1];
        const end = pts[pts.length - 1];
        pts[0] = [hx + (pts[0][0] - hx) * t, hy + (pts[0][1] - hy) * t];
        if (prev[i].length === s.body.length) pts.push([tail[0] + (end[0] - tail[0]) * t, tail[1] + (end[1] - tail[1]) * t]);
      }
      ctx.strokeStyle = i ? c.bot : c.you;
      ctx.globalAlpha = s.alive ? 1 : 0.35;
      ctx.lineWidth = 0.66;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      // Eyes, so you can tell which way it is going.
      const [hx, hy] = pts[0];
      const [dx, dy] = [[1, 0], [0, 1], [-1, 0], [0, -1]][s.dir];
      ctx.fillStyle = c.bg;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(hx + dx * 0.1 - dy * 0.14 * side, hy + dy * 0.1 + dx * 0.14 * side, 0.065, 0, 7);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    });
  });

  function readout() {
    choice.values.forEach((v, d) => {
      const p = v === null ? 0 : (v + 1) / 2;
      const top = v !== null && d === choice.dir;
      bars[d].style.height = `max(3px, ${(p * BAR_MAX_REM).toFixed(2)}rem)`;
      bars[d].toggleAttribute('data-top', top);
      pcts[d].textContent = v === null ? '–' : `${Math.round(p * 100)}`;
      pcts[d].toggleAttribute('data-top', top);
    });
  }
  function scores() {
    stat('you').textContent = `${game.snakes[0].eaten}`;
    stat('bot').textContent = `${game.snakes[1].eaten}`;
    stat('rounds').textContent = `${wins.you}–${wins.bot}`;
  }

  function tick() {
    // One queued turn per step, so a quick up-left isn't lost.
    let you = game.snakes[0].dir;
    while (turns.length) {
      const t = turns.shift()!;
      if (t !== you && t !== opposite(you)) {
        you = t;
        break;
      }
    }
    prev = game.snakes.map((s) => s.body.slice());
    const before = game.snakes.map((s) => s.eaten);
    step(game, [you, choice.dir], Math.random);
    if (game.snakes.some((s, i) => s.eaten !== before[i])) scores();
    const won = winner(game);
    if (won !== null) return finish(won);
    choice = choose(weights.w, game, 1);
    readout();
  }

  function finish(won: 0 | 1 | 'draw') {
    phase = 'over';
    run.stop();
    if (won === 0) wins.you++;
    else if (won === 1) wins.bot++;
    scores();
    const [a, b] = game.snakes;
    const line = won === 'draw' ? 'A draw.' : won === 0 ? 'You win.' : 'The agent wins.';
    let why: string;
    if (a.cause === 'head-on') why = won === 'draw' ? 'Head-on, and the same length.' : 'Head-on, and the longer snake takes it.';
    else if (a.cause && b.cause) why = 'You both crashed; more food takes it.';
    else if (a.cause) why = `You ${DEATHS[a.cause].replace('itself', 'yourself')}.`;
    else if (b.cause) why = `It ${DEATHS[b.cause]}.`;
    else why = `First to ${TARGET}.`;
    say(status, line, why);
    show(line, 'Next round');
    pauseBtn.disabled = true;
    view.redraw();
  }

  const run = loop((dt) => {
    if (phase === 'ready') {
      wait -= dt;
      if (wait <= 0) phase = 'running';
    } else if (phase === 'running') {
      acc += dt;
      while (acc >= PACE[pace] && phase === 'running') {
        acc -= PACE[pace];
        tick();
      }
    }
    view.redraw();
  });

  function show(text: string, button: string) {
    veil.hidden = false;
    message.textContent = text;
    startBtn.textContent = button;
  }
  function deal() {
    game = newDuel();
    prev = game.snakes.map((s) => s.body.slice());
    turns = [];
    acc = 0;
    choice = choose(weights.w, game, 1);
    readout();
    scores();
  }
  function begin() {
    if (phase !== 'paused') {
      deal();
      say(status, 'You are heading right.', `Eat ${TARGET}, or outlive it.`);
    }
    phase = 'ready';
    wait = 600;
    veil.hidden = true;
    pauseBtn.disabled = false;
    pauseBtn.textContent = 'Pause';
    run.start();
  }
  function pause() {
    if (phase !== 'running' && phase !== 'ready') return;
    phase = 'paused';
    run.stop();
    show('Paused', 'Resume');
    pauseBtn.textContent = 'Resume';
  }
  function reset() {
    run.stop();
    phase = 'idle';
    wins.you = wins.bot = 0;
    deal();
    show('Same food. Same board.', 'Start round');
    pauseBtn.disabled = true;
    pauseBtn.textContent = 'Pause';
    say(status, 'You are the plain one.', 'The amber one learned by playing.');
    view.redraw();
  }

  // ---- input ----
  const KEYS: Record<string, Dir> = { arrowright: 0, d: 0, arrowdown: 1, s: 1, arrowleft: 2, a: 2, arrowup: 3, w: 3 };
  const turn = (d: Dir) => {
    if ((phase === 'running' || phase === 'ready') && turns.length < 3) turns.push(d);
  };
  pageKeys(root, (e) => {
    const k = e.key.toLowerCase();
    if (k in KEYS) {
      if (!e.repeat) turn(KEYS[k]);
      return true;
    }
    if (e.repeat) return;
    if (k === 'p' || (k === 'escape' && phase === 'running')) {
      if (phase === 'paused') begin();
      else pause();
      return true;
    }
    if ((k === ' ' || k === 'enter') && !veil.hidden) {
      begin();
      return true;
    }
  });
  // Swipe anywhere on the board. Turns register mid-swipe, so one drag can steer twice.
  let from: [number, number] | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    from = [e.clientX, e.clientY];
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!from) return;
    const dx = e.clientX - from[0];
    const dy = e.clientY - from[1];
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return;
    turn(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 0 : 2) : dy > 0 ? 1 : 3);
    from = [e.clientX, e.clientY];
  });
  const lift = () => (from = null);
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => document.hidden && pause());
  startBtn.addEventListener('click', begin);
  pauseBtn.addEventListener('click', () => (phase === 'paused' ? begin() : pause()));
  $('[data-sd-new]').addEventListener('click', reset);
  paceBtns.forEach((b) =>
    b.addEventListener('click', () => {
      paceBtns.forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
      pace = b.dataset.sdPace!;
    }),
  );
  startBtn.disabled = false;
  reset();
}

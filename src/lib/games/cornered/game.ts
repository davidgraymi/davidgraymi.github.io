// DOM wiring for "Cornered" (src/components/games/Cornered.astro). The chase is in
// ./engine.ts. ./worker.ts plans each pursuer step while they walk the last one.
import { gameBar } from '../bar';
import { flowKey, pageKeys, whenAway } from '../keys';
import { loop, say, stage } from '../stage';
import { CELLS, LIVES, W, YOUR_SPEED, advance, give, place, regroup, world, type Dir, type Level } from './engine';
import { flee } from './runner';

const CAUGHT_MS = 1300;
/** While you watch: a look at the maze before the runner sets off. */
const WATCH_READY_MS = 900;
/** `ready` waits for your first move, so you can read the maze. */
type Phase = 'idle' | 'ready' | 'running' | 'caught' | 'paused' | 'over';

export function mount(root: HTMLElement) {
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const $$ = <T extends Element = HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];
  const canvas = $<HTMLCanvasElement>('[data-cn-canvas]');
  const veil = $('[data-cn-veil]');
  const message = $('[data-cn-message]');
  const startBtn = $<HTMLButtonElement>('[data-cn-start]');
  const pauseBtn = $<HTMLButtonElement>('[data-cn-pause]');
  const status = $('[data-cn-status]');
  const routes = $<HTMLInputElement>('[data-cn-routes]');
  const pips = $$('[data-cn-pip]');
  const livesEl = $('[data-cn-lives]');
  const leftEl = $('[data-cn-left]');
  const bar = $('[data-cn-bar]');

  let level: Level = 'medium';
  let w = world(level);
  let phase: Phase = 'idle';
  let resumeTo: Phase = 'running';
  let lives = LIVES;
  let want: Dir | null = null;
  let wait = 0;
  let request = 0;
  let sent: number[] | null = null;
  let shown = -1;
  let watching = false;
  /** Seconds since the runner last took a dot. */
  let waited = 0;

  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    if (e.data.id !== request) return;
    give(w, e.data.order, e.data.from);
    if (phase === 'ready') view.redraw();
  };
  function ask() {
    if (!w.asked || w.asked === sent) return;
    sent = w.asked;
    worker.postMessage({ id: ++request, walls: w.walls, from: w.asked, you: w.you.to, slower: YOUR_SPEED / w.speed });
  }

  const view = stage(canvas, W, (ctx, c) => {
    const mid = (q: number): [number, number] => [(q % W) + 0.5, Math.floor(q / W) + 0.5];
    // Walls: one rounded stroke through every pair of neighboring wall cells.
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 0.42;
    ctx.beginPath();
    for (let q = 0; q < CELLS; q++) {
      if (!w.walls[q]) continue;
      const [x, y] = mid(q);
      ctx.moveTo(x, y);
      ctx.lineTo(x, y);
      if ((q + 1) % W && w.walls[q + 1]) ctx.lineTo(x + 1, y);
      ctx.moveTo(x, y);
      if (q + W < CELLS && w.walls[q + W]) ctx.lineTo(x, y + 1);
    }
    ctx.stroke();
    // Dots
    ctx.fillStyle = c.good;
    w.dots.forEach((d, q) => {
      if (!d) return;
      const [x, y] = mid(q);
      ctx.beginPath();
      ctx.arc(x, y, 0.17, 0, 7);
      ctx.fill();
    });
    const hunters = w.hunters.map((h) => place(h, w.part));
    // Routes: offset a little per pursuer, so shared stretches stay readable.
    if (routes.checked && phase !== 'idle' && w.order) {
      ctx.strokeStyle = ctx.fillStyle = c.bot;
      ctx.lineWidth = 0.09;
      w.order.plan.forEach((route, i) => {
        const off = (i - (hunters.length - 1) / 2) * 0.13;
        ctx.globalAlpha = 0.8;
        ctx.setLineDash([0.22, 0.2]);
        ctx.beginPath();
        ctx.moveTo(hunters[i].x + 0.5 + off, hunters[i].y + 0.5 + off);
        for (const q of route.slice(w.leg)) {
          const [x, y] = mid(q);
          ctx.lineTo(x + off, y + off);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        const [gx, gy] = mid(w.order!.goals[i]);
        ctx.beginPath();
        ctx.arc(gx, gy, 0.4, 0, 7);
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
    }
    // Pursuers: rounded squares with an eye turned the way they are heading.
    w.hunters.forEach((h, i) => {
      const { x, y } = hunters[i];
      ctx.fillStyle = c.bot;
      ctx.beginPath();
      ctx.roundRect(x + 0.13, y + 0.13, 0.74, 0.74, 0.22);
      ctx.fill();
      const dx = (h.to % W) - (h.from % W);
      const dy = Math.floor(h.to / W) - Math.floor(h.from / W);
      ctx.fillStyle = c.bg;
      ctx.beginPath();
      ctx.arc(x + 0.5 + dx * 0.16, y + 0.5 + dy * 0.16, 0.13, 0, 7);
      ctx.fill();
    });
    // You
    const me = place(w.you, w.you.part);
    ctx.globalAlpha = phase === 'caught' ? 0.35 : 1;
    ctx.fillStyle = c.you;
    ctx.beginPath();
    ctx.arc(me.x + 0.5, me.y + 0.5, 0.41, 0, 7);
    ctx.fill();
    ctx.globalAlpha = 1;
  });

  function show() {
    if (shown === w.left * 10 + lives) return;
    shown = w.left * 10 + lives;
    leftEl.textContent = String(w.left);
    livesEl.textContent = String(lives);
    pips.forEach((p, i) => p.toggleAttribute('data-on', i < lives));
    bar.style.width = `${100 * (1 - w.left / w.total)}%`;
    canvas.setAttribute('aria-label', `The maze. ${w.left} dots left, ${lives} ${lives === 1 ? 'life' : 'lives'}, ${w.hunters.length} pursuers.`);
  }

  /** Wait for the first move: yours, or the runner's after a moment. */
  function hold() {
    phase = 'ready';
    wait = WATCH_READY_MS;
    waited = 0;
  }

  const clock = loop((dt) => {
    if (phase === 'caught') {
      wait -= dt;
      if (wait <= 0) {
        regroup(w);
        want = null;
        ask();
        hold();
        say(status, lives === 1 ? 'Last life.' : `${lives} lives left.`, watching ? '' : 'They wait for your first move.');
      }
    } else if (phase === 'ready' && watching) {
      wait -= dt;
      if (wait <= 0) phase = 'running';
    } else if (phase === 'running') {
      // Small steps, so nobody passes through anybody after a slow frame.
      for (let left = dt / 1000; left > 0 && phase === 'running'; left -= 1 / 120) {
        const step = Math.min(left, 1 / 120);
        const before = w.left;
        if (watching) want = flee(w, waited);
        const r = advance(w, step, want);
        waited = w.left < before ? 0 : waited + step;
        ask();
        if (r === 'won') finish(true);
        else if (r === 'caught') caught();
      }
    }
    show();
    if (phase !== 'over') view.redraw();
  });

  function caught() {
    lives--;
    if (!lives) return finish(false);
    phase = 'caught';
    wait = CAUGHT_MS;
    say(status, 'Caught.', watching ? 'Its dots stay collected.' : 'Your dots stay collected.');
  }
  function finish(won: boolean) {
    phase = 'over';
    request++;
    clock.stop();
    show();
    view.redraw();
    message.textContent = won ? (watching ? 'It got away' : 'You got away') : 'Cornered';
    startBtn.textContent = 'Play again';
    veil.hidden = false;
    pauseBtn.disabled = true;
    if (won) say(status, watching ? 'The runner wins.' : 'You win.', `Every dot, with ${lives} ${lives === 1 ? 'life' : 'lives'} left.`);
    else say(status, watching ? 'The pursuers win.' : 'They win.', `${w.left} of ${w.total} dots left.`);
  }

  function begin() {
    w = world(level);
    lives = LIVES;
    want = null;
    sent = null;
    shown = -1;
    hold();
    veil.hidden = true;
    pauseBtn.disabled = false;
    pauseBtn.textContent = 'Pause';
    ask();
    show();
    if (watching) say(status, 'One AI runs, another hunts.', 'The runner wants every dot.');
    else say(status, 'Collect every dot.', 'They wait for your first move.');
    clock.start();
    canvas.scrollIntoView({ block: 'nearest' });
  }
  function reset() {
    clock.stop();
    request++;
    phase = 'idle';
    w = world(level);
    lives = LIVES;
    show();
    view.redraw();
    message.textContent = 'Collect every dot';
    startBtn.textContent = 'Start';
    veil.hidden = false;
    pauseBtn.disabled = true;
    pauseBtn.textContent = 'Pause';
    say(status, 'Swipe, or use the arrow keys.');
    if (watching) begin();
  }
  function pause() {
    if (phase !== 'running' && phase !== 'ready' && phase !== 'caught') return;
    resumeTo = phase === 'running' ? 'ready' : phase;
    phase = 'paused';
    clock.stop();
    message.textContent = 'Paused';
    startBtn.textContent = 'Resume';
    veil.hidden = false;
    pauseBtn.textContent = 'Resume';
  }
  function resume() {
    phase = resumeTo;
    veil.hidden = true;
    pauseBtn.textContent = 'Pause';
    if (phase === 'ready' && !watching) say(status, 'Ready.', 'They wait for your next move.');
    clock.start();
  }
  const go = () => (phase === 'paused' ? resume() : phase === 'idle' || phase === 'over' ? begin() : undefined);

  function steer(d: Dir) {
    if (watching || (phase !== 'running' && phase !== 'ready')) return;
    want = d;
    phase = 'running';
  }

  const KEYS: Record<string, Dir> = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3, w: 0, d: 1, s: 2, a: 3 };
  pageKeys(root, (e) => {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (flowKey(e, phase === 'running' || phase === 'ready' || phase === 'caught', go, pause)) return true;
    const d = KEYS[key];
    if (d === undefined || phase === 'idle' || phase === 'over') return false;
    steer(d);
    return true;
  });
  // Swipe without lifting: every 16 pixels in a new direction is a turn.
  let from: [number, number] | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    from = [e.clientX, e.clientY];
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!from) return;
    const dx = e.clientX - from[0];
    const dy = e.clientY - from[1];
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 16) return;
    from = [e.clientX, e.clientY];
    steer(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0);
  });
  for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, () => (from = null));

  startBtn.addEventListener('click', go);
  pauseBtn.addEventListener('click', () => (phase === 'paused' ? resume() : pause()));
  whenAway(pause);
  new IntersectionObserver((es) => es.some((e) => !e.isIntersecting) && pause()).observe(canvas);
  routes.addEventListener('change', () => view.redraw());
  gameBar(root, {
    onLevel: (l) => (level = l),
    onNew: reset,
    onWatch: (on) => (watching = on),
  });

  startBtn.disabled = false;
  reset();
}

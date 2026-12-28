// DOM wiring for "Pong" (src/components/games/Pong.astro). Physics and the
// network live in ./engine.ts; this file runs them at a fixed 120 Hz, draws the
// court and mirrors what the network sees and does into the readout.
import { gameBar, type Level } from '../bar';
import { flowKey, pageKeys, whenAway } from '../keys';
import { loop, reducedMotion, say, stage } from '../stage';
import { DECIDE_EVERY, DT, H, INSET, PADDLE_H, PADDLE_W, R, W, ACTIONS, argmax, clampPaddle, forward, mirror, moveBot, observe, serve, step, type Side } from './engine';
import weights from './weights.json';

const TARGET = 7;
const KEY_SPEED = 2.8;
const DRAG_SPEED = 9;
const NAMES: Record<Side, string> = { left: 'AI 1', right: 'AI 2' };
/** One network at three points in a single training run. */
const CHECKPOINT = { easy: 'early', medium: 'later', hard: 'trained' } as const satisfies Record<Level, keyof typeof weights>;
type Phase = 'idle' | 'serving' | 'running' | 'paused' | 'over';

export function mount(root: HTMLElement) {
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const $$ = <T extends Element = HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];
  const canvas = $<HTMLCanvasElement>('[data-pong-canvas]');
  const veil = $('[data-pong-veil]');
  const message = $('[data-pong-message]');
  const startBtn = $<HTMLButtonElement>('[data-pong-start]');
  const pauseBtn = $<HTMLButtonElement>('[data-pong-pause]');
  const status = $('[data-pong-status]');
  const scoreEls = { left: $('[data-pong-score="left"]'), right: $('[data-pong-score="right"]') };
  const inputEls = $$('[data-pong-input]');
  const actionEls = $$('[data-pong-action]');

  let level: Level = 'medium';
  let watching = false;
  let phase: Phase = 'idle';
  let score = { left: 0, right: 0 };
  let court = serve('left', Math.random);
  let action = 1;
  /** What the network does with the left paddle, when it has both. */
  let leftAction = 1;
  let ticks = 0;
  let acc = 0;
  let wait = 0;
  let keyDir = 0;
  let target: number | null = null;
  let trail: [number, number][] = [];
  let longest = 0;

  const view = stage(canvas, W, (ctx, c) => {
    ctx.fillStyle = c.line;
    for (let y = 0.1; y < H; y += 0.2) ctx.fillRect(W / 2 - 0.008, y, 0.016, 0.1);
    const paddle = (x: number, y: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(x, y - PADDLE_H / 2, PADDLE_W, PADDLE_H, PADDLE_W / 2);
      ctx.fill();
    };
    paddle(INSET - PADDLE_W, court.left, c.you);
    paddle(W - INSET, court.right, c.bot);
    ctx.fillStyle = c.you;
    trail.forEach(([x, y], i) => {
      ctx.globalAlpha = (i / trail.length) * 0.22;
      ctx.beginPath();
      ctx.arc(x, y, R * (0.4 + (0.6 * i) / trail.length), 0, 7);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    if (phase === 'idle') return;
    ctx.beginPath();
    ctx.arc(court.x, court.y, R, 0, 7);
    ctx.fill();
  });

  function readout() {
    const x = observe(court);
    inputEls.forEach((el, i) => {
      const v = Math.max(-1, Math.min(1, x[i]));
      el.style.left = `${50 + Math.min(0, v) * 50}%`;
      el.style.width = `${Math.abs(v) * 50}%`;
    });
    actionEls.forEach((el, i) => el.toggleAttribute('data-on', i === action));
  }

  function tick() {
    const { w } = weights[CHECKPOINT[level]];
    if (ticks++ % DECIDE_EVERY === 0) {
      action = argmax(forward(w, observe(court)));
      if (watching) leftAction = argmax(forward(w, observe(mirror(court))));
    }
    if (watching) moveBot(court, leftAction, 'left');
    else if (keyDir) {
      court.left = clampPaddle(court.left + keyDir * KEY_SPEED * DT);
      target = null;
    } else if (target !== null) {
      const d = target - court.left;
      court.left = clampPaddle(court.left + Math.sign(d) * Math.min(Math.abs(d), DRAG_SPEED * DT));
    }
    moveBot(court, action);
    const e = step(court, watching ? Infinity : undefined);
    if (e.hit) longest = Math.max(longest, court.rally);
    if (e.point) point(e.point);
  }

  function point(who: Side) {
    score[who]++;
    scoreEls[who].textContent = String(score[who]);
    const toward: Side = who === 'left' ? 'right' : 'left';
    if (score[who] === TARGET) return finish(who);
    say(status, watching ? `Point to ${NAMES[who]}.` : who === 'left' ? 'Your point.' : 'Its point.', court.rally > 1 ? `${court.rally} hits in that rally.` : '');
    court = serve(toward, Math.random, court.left, court.right);
    trail = [];
    wait = 700;
    phase = 'serving';
  }

  function finish(who: Side) {
    phase = 'over';
    run.stop();
    const line = watching ? `${NAMES[who]} wins, ${Math.max(score.left, score.right)}–${Math.min(score.left, score.right)}.` : who === 'left' ? `You win, ${score.left}–${score.right}.` : `The network wins, ${score.right}–${score.left}.`;
    show(line, 'Rematch');
    say(status, line, `Longest rally: ${longest} hits.`);
    pauseBtn.disabled = true;
  }

  const run = loop((dt) => {
    if (phase === 'serving') {
      wait -= dt;
      if (wait <= 0) phase = 'running';
      // You can line up while the ball waits.
      if (watching) leftAction = 1;
      else if (keyDir) court.left = clampPaddle(court.left + (keyDir * KEY_SPEED * dt) / 1000);
      else if (target !== null) court.left = clampPaddle(target);
    } else if (phase === 'running') {
      acc += dt / 1000;
      while (acc >= DT && phase === 'running') {
        acc -= DT;
        tick();
      }
      if (!reducedMotion() && phase === 'running') trail = [...trail, [court.x, court.y] as [number, number]].slice(-10);
    }
    readout();
    view.redraw();
  });

  function show(text: string, button: string) {
    veil.hidden = false;
    message.textContent = text;
    startBtn.textContent = button;
  }
  function newMatch() {
    score = { left: 0, right: 0 };
    scoreEls.left.textContent = scoreEls.right.textContent = '0';
    court = serve('left', Math.random);
    trail = [];
    longest = 0;
    acc = 0;
    target = null;
  }
  function begin() {
    if (phase !== 'paused') {
      newMatch();
      say(status, watching ? 'The network plays itself.' : 'Your serve to return.', `First to ${TARGET}.`);
    }
    phase = 'serving';
    wait = 700;
    veil.hidden = true;
    pauseBtn.disabled = false;
    pauseBtn.textContent = 'Pause';
    run.start();
  }
  function pause() {
    if (phase !== 'running' && phase !== 'serving') return;
    phase = 'paused';
    run.stop();
    show('Paused', 'Resume');
    pauseBtn.textContent = 'Resume';
  }
  function reset() {
    run.stop();
    phase = 'idle';
    newMatch();
    action = leftAction = 1;
    show('First to seven.', 'Start match');
    pauseBtn.disabled = true;
    pauseBtn.textContent = 'Pause';
    describe();
    readout();
    view.redraw();
    if (watching) begin();
  }
  function describe() {
    const { generation, returned } = weights[CHECKPOINT[level]];
    const pct = `returns ${Math.round(returned * 100)}% of balls`;
    say(status, `${generation} generations of training.`, `In testing it ${pct}.`);
  }

  // ---- input ----
  const point2y = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return ((e.clientY - r.top) / r.height) * H;
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    target = point2y(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    // A mouse steers by hovering; a finger has to drag.
    if (e.pointerType === 'mouse' || canvas.hasPointerCapture(e.pointerId)) target = point2y(e);
  });
  const held = new Set<string>();
  const DIR: Record<string, number> = { arrowup: -1, w: -1, arrowdown: 1, s: 1 };
  const steer = () => (keyDir = Math.sign([...held].reduce((s, k) => s + DIR[k], 0)));
  pageKeys(
    root,
    (e) => {
      const k = e.key.toLowerCase();
      if (k in DIR) {
        held.add(k);
        steer();
        return true;
      }
      return flowKey(e, phase === 'running' || phase === 'serving', begin, pause);
    },
    (e) => {
      held.delete(e.key.toLowerCase());
      steer();
    },
  );
  whenAway(() => {
    held.clear();
    steer();
    pause();
  });
  startBtn.addEventListener('click', begin);
  pauseBtn.addEventListener('click', () => (phase === 'paused' ? begin() : pause()));
  gameBar(root, {
    onLevel: (l) => (level = l),
    onNew: reset,
    onWatch: (on) => (watching = on),
  });
  if (actionEls.length !== ACTIONS.length) throw new Error('readout and network disagree');
  startBtn.disabled = false;
  reset();
}

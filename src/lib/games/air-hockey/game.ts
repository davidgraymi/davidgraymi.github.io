// DOM wiring for "Air hockey" (src/components/games/AirHockey.astro). The physics
// and the network live in ./engine.ts and run at a fixed 240 Hz; this file reads
// the controls, draws the table and keeps score.
import { gameBar, type Level } from '../bar';
import { flowKey, pageKeys, whenAway } from '../keys';
import { loop, reducedMotion, say, stage } from '../stage';
import { AGENT_SPEED, DECIDE_EVERY, DT, GOAL_W, GUARD_Y, H, HUMAN_SPEED, MALLET_R, PUCK_R, W, faceOff, flip, forecast, hurry, moveAgent, moveToward, observe, policy, step, type Side } from './engine';
import weights from './weights.json';

const TARGET = 7;
/** Same network at every level. What changes is how fast its mallet can move; yours tops out at 4. */
const SPEED: Record<Level, number> = { easy: 0.8, medium: AGENT_SPEED, hard: 2 };
const KEY_SPEED = 1.7;
/** A puck left on one side this long goes to the other player. */
const STALL_S = 7;
const NAMES: Record<Side, string> = { human: 'AI 1', agent: 'AI 2' };
type Phase = 'idle' | 'ready' | 'running' | 'paused' | 'over';

export function mount(root: HTMLElement) {
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const canvas = $<HTMLCanvasElement>('[data-ah-canvas]');
  const veil = $('[data-ah-veil]');
  const message = $('[data-ah-message]');
  const startBtn = $<HTMLButtonElement>('[data-ah-start]');
  const pauseBtn = $<HTMLButtonElement>('[data-ah-pause]');
  const status = $('[data-ah-status]');
  const hint = $<HTMLInputElement>('[data-ah-hint]');
  const scoreEls = { human: $('[data-ah-score="human"]'), agent: $('[data-ah-score="agent"]') };

  let level: Level = 'medium';
  let watching = false;
  let phase: Phase = 'idle';
  let table = faceOff('human');
  let score = { human: 0, agent: 0 };
  let act: [number, number] = [0, 0];
  /** What the network does with your mallet, when it has both. */
  let yourAct: [number, number] = [0, 0];
  /** Hits since the last goal, and who made the latest. Watching, each one speeds the puck up. */
  let hits = 0;
  let hitter: Side | undefined;
  let ahead = forecast(table.puck);
  let ticks = 0;
  let acc = 0;
  let wait = 0;
  let stall = 0;
  let stallSide: Side = 'human';
  let target: [number, number] | null = null;
  let grab: { x: number; y: number; mx: number; my: number } | null = null;
  let trail: [number, number][] = [];
  const held = new Set<string>();

  const view = stage(canvas, W, (ctx, c) => {
    const disc = (x: number, y: number, r: number) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 7);
    };
    // Markings
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 0.006;
    ctx.beginPath();
    ctx.moveTo(0, H / 2);
    ctx.lineTo(W, H / 2);
    ctx.stroke();
    disc(W / 2, H / 2, 0.13);
    ctx.stroke();
    for (const y of [0, H]) {
      disc(W / 2, y, GOAL_W / 2);
      ctx.stroke();
    }
    ctx.lineWidth = 0.022;
    ctx.lineCap = 'round';
    for (const [y, color] of [[0, c.bot], [H, c.you]] as const) {
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo((W - GOAL_W) / 2, y);
      ctx.lineTo((W + GOAL_W) / 2, y);
      ctx.stroke();
    }
    // Where it expects the puck
    if (hint.checked && phase !== 'idle' && ahead.t !== Infinity) {
      ctx.strokeStyle = c.bot;
      ctx.lineWidth = 0.007;
      ctx.globalAlpha = 0.75;
      ctx.setLineDash([0.02, 0.022]);
      ctx.beginPath();
      ahead.path.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      ctx.setLineDash([]);
      disc(ahead.x, GUARD_Y, PUCK_R);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // Puck
    ctx.fillStyle = c.dim;
    trail.forEach(([x, y], i) => {
      ctx.globalAlpha = (i / trail.length) * 0.16;
      disc(x, y, PUCK_R * (0.5 + (0.5 * i) / trail.length));
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    disc(table.puck.x, table.puck.y, PUCK_R);
    ctx.fill();
    ctx.strokeStyle = c.bg;
    ctx.lineWidth = 0.007;
    disc(table.puck.x, table.puck.y, PUCK_R * 0.62);
    ctx.stroke();
    // Mallets: a rim and a raised knob
    for (const [m, color] of [[table.agent, c.bot], [table.human, c.you]] as const) {
      ctx.fillStyle = color;
      disc(m.x, m.y, MALLET_R);
      ctx.fill();
      ctx.strokeStyle = c.bg;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 0.009;
      disc(m.x, m.y, MALLET_R * 0.55);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  });

  function moveHuman() {
    const m = table.human;
    const dx = Number(held.has('right')) - Number(held.has('left'));
    const dy = Number(held.has('down')) - Number(held.has('up'));
    if (dx || dy) {
      target = null;
      moveToward(table, 'human', m.x + dx, m.y + dy, KEY_SPEED);
    } else if (target) moveToward(table, 'human', target[0], target[1], HUMAN_SPEED);
    else m.vx = m.vy = 0;
  }

  function tick() {
    if (ticks++ % DECIDE_EVERY === 0) {
      ahead = forecast(table.puck);
      act = policy(weights.w, observe(table, ahead));
      if (watching) {
        const [x, y] = policy(weights.w, observe(flip(table)));
        yourAct = [-x, -y];
      }
    }
    moveAgent(table, act, SPEED[level]);
    if (watching) moveAgent(table, yourAct, SPEED[level], 'human');
    else moveHuman();
    const e = step(table, watching ? Infinity : undefined);
    if (watching && e.hit && e.hit !== hitter) {
      hitter = e.hit;
      hurry(table, ++hits);
    }
    if (e.goal) return goal(e.goal);
    const side: Side = table.puck.y < H / 2 ? 'agent' : 'human';
    stall = side === stallSide ? stall + DT : 0;
    stallSide = side;
    if (stall > STALL_S) {
      say(status, 'Seven seconds on one side.', watching ? `The puck goes to ${NAMES[side === 'human' ? 'agent' : 'human']}.` : side === 'human' ? 'The puck goes to the agent.' : 'The puck is yours.');
      place(side === 'human' ? 'agent' : 'human');
    }
  }

  function place(toward: Side) {
    const { human } = table;
    table = faceOff(toward, (Math.random() - 0.5) * 0.4);
    if (phase !== 'idle') {
      table.human.x = human.x;
      table.human.y = human.y;
      // Never drop the puck on top of your mallet.
      if (Math.hypot(human.x - table.puck.x, human.y - table.puck.y) < PUCK_R + MALLET_R + 0.02) table.human.y = H - 0.16;
    }
    ahead = forecast(table.puck);
    trail = [];
    stall = 0;
    stallSide = toward;
    wait = 600;
    if (phase === 'running') phase = 'ready';
  }

  function goal(who: Side) {
    hits = 0;
    hitter = undefined;
    score[who]++;
    scoreEls[who].textContent = String(score[who]);
    if (score[who] === TARGET) {
      phase = 'over';
      run.stop();
      pauseBtn.disabled = true;
      const line = watching ? `${NAMES[who]} wins, ${Math.max(score.human, score.agent)}–${Math.min(score.human, score.agent)}.` : who === 'human' ? `You win, ${score.human}–${score.agent}.` : `The agent wins, ${score.agent}–${score.human}.`;
      say(status, line);
      show(line, 'Rematch');
      return;
    }
    if (watching) say(status, `${NAMES[who]} scores.`, `${NAMES[who === 'human' ? 'agent' : 'human']} serves.`);
    else say(status, who === 'human' ? 'You score.' : 'It scores.', who === 'human' ? 'It serves.' : 'Your puck.');
    place(who === 'human' ? 'agent' : 'human');
  }

  const run = loop((dt) => {
    if (phase === 'ready') {
      wait -= dt;
      if (wait <= 0) phase = 'running';
    } else if (phase === 'running') {
      acc += dt / 1000;
      while (acc >= DT && phase === 'running') {
        acc -= DT;
        tick();
      }
      if (!reducedMotion()) trail = [...trail, [table.puck.x, table.puck.y] as [number, number]].slice(-9);
    }
    view.redraw();
  });

  function show(text: string, button: string) {
    veil.hidden = false;
    message.textContent = text;
    startBtn.textContent = button;
  }
  function reset() {
    run.stop();
    phase = 'idle';
    score = { human: 0, agent: 0 };
    scoreEls.human.textContent = scoreEls.agent.textContent = '0';
    acc = 0;
    target = null;
    place('human');
    show('First to seven.', 'Start match');
    pauseBtn.disabled = true;
    pauseBtn.textContent = 'Pause';
    hits = 0;
    hitter = undefined;
    if (watching) say(status, 'The agent plays itself.', 'AI 1 has the bottom.');
    else say(status, 'You defend the bottom.', 'You hit first.');
    view.redraw();
    if (watching) begin();
  }
  function begin() {
    if (phase === 'over') reset();
    phase = 'ready';
    wait = 500;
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

  // ---- input ----
  const at = (e: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    canvas.setPointerCapture(e.pointerId);
    // Drags are relative, so your finger never has to cover the mallet.
    const [x, y] = at(e);
    grab = { x, y, mx: table.human.x, my: table.human.y };
  });
  canvas.addEventListener('pointermove', (e) => {
    const [x, y] = at(e);
    if (e.pointerType === 'mouse') target = [x, y];
    else if (grab) target = [grab.mx + x - grab.x, grab.my + y - grab.y];
  });
  const drop = () => (grab = null);
  canvas.addEventListener('pointerup', drop);
  canvas.addEventListener('pointercancel', drop);

  const DIR: Record<string, string> = { arrowup: 'up', w: 'up', arrowdown: 'down', s: 'down', arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right' };
  pageKeys(
    root,
    (e) => {
      const k = e.key.toLowerCase();
      if (DIR[k]) {
        held.add(DIR[k]);
        return true;
      }
      return flowKey(e, phase === 'running' || phase === 'ready', begin, pause);
    },
    (e) => held.delete(DIR[e.key.toLowerCase()]),
  );
  whenAway(() => {
    held.clear();
    pause();
  });
  hint.addEventListener('change', view.redraw);
  startBtn.addEventListener('click', begin);
  pauseBtn.addEventListener('click', () => (phase === 'paused' ? begin() : pause()));
  gameBar(root, { onLevel: (l) => (level = l), onNew: reset, onWatch: (on) => (watching = on) });

  startBtn.disabled = false;
  reset();
}

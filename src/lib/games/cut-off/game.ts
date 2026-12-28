// DOM wiring for "Cut off" (src/components/games/CutOff.astro). The rules and the
// search are in ./engine.ts; the bot decides in ./worker.ts between two ticks.
import { gameBar } from '../bar';
import { flowKey, pageKeys, whenAway } from '../keys';
import { loop, reducedMotion, say, stage } from '../stage';
import { LEVELS, N, choose, start, swap, territory, tick, type Dir, type Level } from './engine';

const TICK_MS = 120;
const TARGET = 3;
const NEXT_ROUND_MS = 1700;
type Phase = 'idle' | 'running' | 'between' | 'paused' | 'over';

export function mount(root: HTMLElement) {
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const $$ = <T extends Element = HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];
  const canvas = $<HTMLCanvasElement>('[data-co-canvas]');
  const veil = $('[data-co-veil]');
  const message = $('[data-co-message]');
  const startBtn = $<HTMLButtonElement>('[data-co-start]');
  const pauseBtn = $<HTMLButtonElement>('[data-co-pause]');
  const status = $('[data-co-status]');
  const overlay = $<HTMLInputElement>('[data-co-overlay]');
  const pips = { you: $$('[data-co-pip="you"]'), bot: $$('[data-co-pip="bot"]') };
  const scoreEls = { you: $('[data-co-score="you"]'), bot: $('[data-co-score="bot"]') };
  const bar = $('[data-co-bar]');

  let phase: Phase = 'idle';
  let resumeTo: Phase = 'running';
  let level: Level = 'medium';
  let state = start();
  let land = territory(state);
  let trails: [number[], number[]] = [[state.head[0]], [state.head[1]]];
  let crashed: [boolean, boolean] = [false, false];
  let score = { you: 0, bot: 0 };
  let round = 0;
  let turns: Dir[] = [];
  let acc = 0;
  let wait = 0;
  let request = 0;
  let decided: Dir | null = null;
  let watching = false;
  /** The bot's choice for your line, when it has both. */
  let yours: Dir | null = null;

  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    if (e.data.id !== request) return;
    decided = e.data.dir;
    yours = e.data.yours;
  };
  function ask() {
    decided = yours = null;
    worker.postMessage({ id: ++request, state, limits: LEVELS[level], both: watching });
  }

  const view = stage(canvas, N, (ctx, c) => {
    // A faint dot per square, so distances are easy to judge.
    ctx.fillStyle = c.line;
    ctx.globalAlpha = 0.5;
    for (let y = 2; y < N; y += 4) for (let x = 2; x < N; x += 4) {
      ctx.beginPath();
      ctx.arc(x + 0.5, y + 0.5, 0.09, 0, 7);
      ctx.fill();
    }
    if (overlay.checked && phase !== 'idle') {
      for (const [who, color, alpha] of [[1, c.you, 0.13], [2, c.bot, 0.22]] as const) {
        ctx.fillStyle = color;
        ctx.globalAlpha = alpha;
        land.owner.forEach((o, i) => {
          if (o !== who) return;
          ctx.beginPath();
          ctx.roundRect((i % N) + 0.08, Math.floor(i / N) + 0.08, 0.84, 0.84, 0.22);
          ctx.fill();
        });
      }
    }
    ctx.lineCap = ctx.lineJoin = 'round';
    const part = phase === 'running' && !reducedMotion() ? Math.min(1, acc / TICK_MS) : 1;
    trails.forEach((t, i) => {
      const color = i ? c.bot : c.you;
      const at = (q: number): [number, number] => [(q % N) + 0.5, Math.floor(q / N) + 0.5];
      ctx.globalAlpha = crashed[i] ? 0.45 : 1;
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.lineWidth = 0.52;
      ctx.beginPath();
      ctx.moveTo(...at(t[0]));
      t.slice(0, -1).forEach((q) => ctx.lineTo(...at(q)));
      // The last step is drawn as it happens.
      let [x, y] = at(t[t.length - 1]);
      if (t.length > 1) {
        const [px, py] = at(t[t.length - 2]);
        x = px + (x - px) * part;
        y = py + (y - py) * part;
      }
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 0.52, 0, 7);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = c.bg;
      ctx.beginPath();
      if (crashed[i]) {
        ctx.strokeStyle = c.bg;
        ctx.lineWidth = 0.16;
        ctx.moveTo(x - 0.2, y - 0.2);
        ctx.lineTo(x + 0.2, y + 0.2);
        ctx.moveTo(x + 0.2, y - 0.2);
        ctx.lineTo(x - 0.2, y + 0.2);
        ctx.stroke();
      } else {
        ctx.arc(x, y, 0.19, 0, 7);
        ctx.fill();
      }
    });
  });

  function show() {
    for (const s of ['you', 'bot'] as const) {
      scoreEls[s].textContent = String(score[s]);
      pips[s].forEach((p, i) => p.toggleAttribute('data-on', i < score[s]));
    }
    bar.style.width = `${(100 * land.you) / Math.max(1, land.you + land.bot)}%`;
    canvas.setAttribute('aria-label', `The board. ${watching ? 'AI 1' : 'You'} can reach ${land.you} squares first, ${watching ? 'AI 2' : 'the bot'} ${land.bot}.`);
  }

  function setRound() {
    // Mirrored starts, on a random row each round. Two bots would mirror each other
    // into the same square, so they each get a row of their own.
    const row = () => 5 + Math.floor(Math.random() * (N - 10));
    state = watching ? start(row(), row()) : start(row());
    trails = [[state.head[0]], [state.head[1]]];
    crashed = [false, false];
    turns = [];
    acc = 0;
    land = territory(state);
    ask();
    show();
  }

  function step() {
    const queued = turns.shift();
    const quick = { depth: 1, ms: 3 };
    // Reversing would be a crash into yourself, so it is ignored.
    const you = watching ? (yours ?? choose(swap(state), quick)) : queued !== undefined && (queued + 2) % 4 !== state.dir[0] ? queued : state.dir[0];
    // If the worker is late, take a quick look here instead.
    const bot = decided ?? choose(state, quick);
    crashed = tick(state, you, bot);
    if (!crashed[0]) trails[0].push(state.head[0]);
    if (!crashed[1]) trails[1].push(state.head[1]);
    land = territory(state);
    show();
    if (crashed[0] || crashed[1]) return endRound();
    ask();
  }

  function endRound() {
    request++;
    round++;
    const [you, bot] = crashed;
    if (you && !bot) score.bot++;
    if (bot && !you) score.you++;
    show();
    if (score.you === TARGET || score.bot === TARGET) {
      phase = 'over';
      clock.stop();
      view.redraw();
      const won = score.you > score.bot;
      const who = watching ? (won ? 'AI 1 wins' : 'AI 2 wins') : won ? 'You win' : 'The bot wins';
      message.textContent = `${who} the match`;
      startBtn.textContent = 'Play again';
      veil.hidden = false;
      pauseBtn.disabled = true;
      say(status, `${who}.`, `${Math.max(score.you, score.bot)}–${Math.min(score.you, score.bot)} in ${round} rounds.`);
      return;
    }
    phase = 'between';
    wait = NEXT_ROUND_MS;
    if (you && bot) say(status, 'Both crashed.', 'Nobody scores.');
    else if (watching) say(status, `AI ${you ? 1 : 2} crashed.`, `AI ${you ? 2 : 1} takes the round.`);
    else say(status, you ? 'You crashed.' : 'The bot crashed.', you ? 'The bot takes the round.' : 'You take the round.');
  }

  const clock = loop((dt) => {
    if (phase === 'between') {
      wait -= dt;
      if (wait <= 0) {
        setRound();
        phase = 'running';
        say(status, `Round ${round + 1}.`, 'First to 3.');
      }
    } else if (phase === 'running') {
      acc += dt;
      while (acc >= TICK_MS && phase === 'running') {
        acc -= TICK_MS;
        step();
      }
    }
    if (phase !== 'over') view.redraw();
  });

  function begin() {
    score = { you: 0, bot: 0 };
    round = 0;
    setRound();
    // A beat to find your line before it moves.
    phase = 'running';
    acc = -500;
    veil.hidden = true;
    pauseBtn.disabled = false;
    pauseBtn.textContent = 'Pause';
    say(status, 'Round 1.', watching ? 'AI 1 starts on the left.' : 'You start on the left.');
    clock.start();
    canvas.scrollIntoView({ block: 'nearest' });
  }
  function reset() {
    clock.stop();
    phase = 'idle';
    score = { you: 0, bot: 0 };
    round = 0;
    setRound();
    view.redraw();
    message.textContent = 'Outlast the bot';
    startBtn.textContent = 'Start match';
    veil.hidden = false;
    pauseBtn.disabled = true;
    pauseBtn.textContent = 'Pause';
    say(status, 'Swipe, or use the arrow keys.');
    if (watching) begin();
  }
  function pause() {
    if (phase !== 'running' && phase !== 'between') return;
    resumeTo = phase;
    phase = 'paused';
    clock.stop();
    message.textContent = 'Paused';
    startBtn.textContent = 'Resume';
    veil.hidden = false;
    pauseBtn.textContent = 'Resume';
  }
  function resume() {
    phase = resumeTo;
    acc = Math.min(acc, -400);
    veil.hidden = true;
    pauseBtn.textContent = 'Pause';
    clock.start();
  }
  const go = () => (phase === 'paused' ? resume() : phase === 'idle' || phase === 'over' ? begin() : undefined);

  function steer(d: Dir) {
    if (watching || phase !== 'running') return;
    const last = turns.length ? turns[turns.length - 1] : state.dir[0];
    if (d === last || (d + 2) % 4 === last || turns.length > 1) return;
    turns.push(d);
  }

  const KEYS: Record<string, Dir> = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3, w: 0, d: 1, s: 2, a: 3 };
  pageKeys(root, (e) => {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (flowKey(e, phase === 'running' || phase === 'between', go, pause)) return true;
    const d = KEYS[key];
    if (d === undefined || phase === 'idle' || phase === 'over') return false;
    steer(d);
    return true;
  });
  // Swipe: every 18 pixels in a new direction is a turn, without lifting.
  let from: [number, number] | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    from = [e.clientX, e.clientY];
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!from) return;
    const dx = e.clientX - from[0];
    const dy = e.clientY - from[1];
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) return;
    from = [e.clientX, e.clientY];
    steer(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0);
  });
  for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, () => (from = null));

  startBtn.addEventListener('click', go);
  pauseBtn.addEventListener('click', () => (phase === 'paused' ? resume() : pause()));
  whenAway(pause);
  new IntersectionObserver((es) => es.some((e) => !e.isIntersecting) && pause()).observe(canvas);
  overlay.addEventListener('change', () => view.redraw());
  gameBar(root, { onLevel: (l) => (level = l), onNew: reset, onWatch: (on) => (watching = on) });

  startBtn.disabled = false;
  reset();
}

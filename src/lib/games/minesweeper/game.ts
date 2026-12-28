// DOM wiring for Minesweeper (src/components/games/Minesweeper.astro). You play
// alone against the clock, or turn on the race and a bot plays its own copy of the
// board. deduce() is handed only the squares it has opened. Its board stays off
// the page, since it would give yours away.
import { gameBar, startLevel, type Level } from '../bar';
import { arrowsEnter } from '../keys';
import { load, save } from '../saved';
import { reducedMotion, say } from '../stage';
import { HIDDEN, blank, deal, deduce, grid, left, name, open, type Deal, type Step } from './engine';

/** Milliseconds the bot takes for each square it opens. */
const PACE: Record<Level, number> = { easy: 4000, medium: 2500, hard: 1300 };
/** The same while you watch, quick enough to see a whole race. */
const WATCH_PACE: Record<Level, number> = { easy: 1200, medium: 700, hard: 400 };
/** Comparing two numbers, or trying every layout, takes it longer. */
const HARDER = [0, 1, 1.4, 2];
const THINKS = ['', 'reading one number', 'comparing two numbers', 'trying every layout'];
const HOLD_MS = 380;
const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const bestKey = (level: Level) => `minesweeper-best-${level}`;
const squares = (n: number) => `${n} ${n === 1 ? 'square' : 'squares'}`;

export function mount(root: HTMLElement) {
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const $$ = <T extends Element = HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];
  const frame = $('[data-ms-frame]');
  const scroller = $('[data-ms-scroll]');
  const boardEl = $('[data-ms-board]');
  let cells = $$<HTMLButtonElement>('[data-ms-cell]');
  const status = $('[data-ms-status]');
  const flagMode = $<HTMLInputElement>('[data-ms-flag]');
  const hintBtn = $<HTMLButtonElement>('[data-ms-hint]');
  const minesEl = $('[data-ms-mines]');
  const timeEl = $('[data-ms-time]');
  const raceMode = $<HTMLInputElement>('[data-ms-race]');
  const bestEl = $('[data-ms-best]');
  const barsEl = $('[data-ms-bars]');
  const leftEls = { you: $('[data-ms-left="you"]'), bot: $('[data-ms-left="bot"]') };
  const bars = { you: $('[data-ms-bar="you"]'), bot: $('[data-ms-bar="bot"]') };

  let level = startLevel(root);
  let g = grid(level);
  /** Dealt around your first square, so there is none until you open it. */
  let board: Deal | null = null;
  let seen = blank(g);
  let flags = new Uint8Array(g.cells);
  let its = { seen: blank(g), known: new Uint8Array(g.cells), queue: [] as number[], step: null as Step | null };
  let total = left(g, seen);
  let racing = false;
  /** A second bot plays your board. It gets no more help than the first. */
  let watching = false;
  let auto = { queue: [] as number[], step: null as Step | null };
  let autoTimer = 0;
  let phase: 'ready' | 'running' | 'over' = 'ready';
  let cursor = 0;
  let began = 0;
  /** How long the bot took, or 0 while it is still working. */
  let botMs = 0;
  /** Your best time at this size in milliseconds, or 0. */
  let best = 0;
  let boomAt = -1;
  let botTimer = 0;
  let clockTimer = 0;

  function render() {
    cells.forEach((el, c) => {
      const v = seen[c];
      const mine = phase === 'over' && !!board?.mines[c];
      el.dataset.state = v !== HIDDEN ? 'open' : mine ? 'mine' : flags[c] ? 'flag' : 'hidden';
      el.dataset.n = String(Math.max(0, v));
      el.textContent = v > 0 ? String(v) : '';
      el.toggleAttribute('data-boom', c === boomAt);
      el.toggleAttribute('data-wrong', phase === 'over' && !!flags[c] && !mine && v === HIDDEN);
      el.tabIndex = c === cursor ? 0 : -1;
      el.setAttribute('aria-label', `${name(g, c)}, ${v === 0 ? 'clear' : v > 0 ? v : mine ? 'mine' : flags[c] ? 'flagged' : 'hidden'}`);
    });
    minesEl.textContent = String(g.mines - flags.reduce((a, b) => a + b, 0));
    progress();
  }
  function progress() {
    for (const [who, s] of [['you', seen], ['bot', its.seen]] as const) {
      leftEls[who].textContent = String(left(g, s));
      bars[who].style.width = `${100 * (1 - left(g, s) / total)}%`;
    }
    timeEl.textContent = clock(phase === 'running' ? performance.now() - began : 0);
  }
  const showBest = () => (bestEl.textContent = best ? clock(best) : '–');
  const clearHint = () => cells.forEach((el) => el.removeAttribute('data-hint'));

  /** The first square: deal the board around it and start the clock. */
  function begin(first: number) {
    board = deal(g, first);
    flags.fill(0);
    open(g, board.mines, seen, first);
    total = left(g, seen);
    phase = 'running';
    hintBtn.disabled = false;
    began = performance.now();
    clockTimer = window.setInterval(() => {
      timeEl.textContent = clock(performance.now() - began);
    }, 250);
    render();
    if (!racing) return say(status, `${squares(total)} to go.`, 'It can all be solved without guessing.');
    its = { seen: seen.slice(), known: new Uint8Array(g.cells), queue: [], step: null };
    progress();
    if (watching) {
      say(status, 'The race is on.', 'AI 1 has this board. AI 2 has a copy you can\'t see.');
      autoTurn();
    } else say(status, 'The race is on.', 'The bot starts from the same opening.');
    botTurn();
  }

  const paceOf = (s: Step) => (watching ? WATCH_PACE : PACE)[level] * HARDER[s.tier] * (0.75 + Math.random() * 0.5);

  /** The bot on your board: ring the numbers it is reading, flag what it proves, open the rest. */
  function autoTurn() {
    while (!auto.queue.length) {
      const s = deduce(g, seen, flags)!;
      s.mines.forEach((c) => (flags[c] = 1));
      auto = { queue: s.safe.filter((c) => seen[c] === HIDDEN), step: s };
    }
    clearHint();
    render();
    auto.step!.from.forEach((c) => (cells[c].dataset.hint = 'from'));
    const c = auto.queue.shift()!;
    // Follow it on a board larger than its window, without moving the page.
    const { offsetLeft: x, offsetTop: y, offsetWidth: w } = cells[c];
    if (scroller.scrollWidth > scroller.clientWidth || scroller.scrollHeight > scroller.clientHeight)
      scroller.scrollTo({ left: x + w / 2 - scroller.clientWidth / 2, top: y + w / 2 - scroller.clientHeight / 2, behavior: reducedMotion() ? 'auto' : 'smooth' });
    autoTimer = window.setTimeout(() => {
      open(g, board!.mines, seen, c).forEach((o) => (flags[o] = 0));
      auto.queue = auto.queue.filter((q) => seen[q] === HIDDEN);
      if (left(g, seen) === 0) return finish();
      autoTurn();
    }, paceOf(auto.step!));
  }

  function botTurn() {
    while (!its.queue.length) {
      const s = deduce(g, its.seen, its.known)!;
      s.mines.forEach((c) => (its.known[c] = 1));
      its.queue = s.safe.filter((c) => its.seen[c] === HIDDEN);
      its.step = s;
    }
    botTimer = window.setTimeout(() => {
      open(g, board!.mines, its.seen, its.queue.shift()!);
      its.queue = its.queue.filter((c) => its.seen[c] === HIDDEN);
      progress();
      if (left(g, its.seen) === 0) return botDone();
      botTurn();
    }, paceOf(its.step!));
  }

  /** The bot wins the race, but your board stays open until you finish it. */
  function botDone() {
    botMs = performance.now() - began;
    if (watching) return finish();
    say(status, `The bot wins in ${clock(botMs)}.`, `You have ${squares(left(g, seen))} left. Keep going and finish your board.`);
  }

  /** Your board is done: cleared, or you opened a mine. */
  function finish(boom = false) {
    const ms = performance.now() - began;
    clearTimeout(botTimer);
    clearTimeout(autoTimer);
    clearInterval(clockTimer);
    phase = 'over';
    clearHint();
    render();
    timeEl.textContent = clock(ms);
    hintBtn.disabled = true;
    if (watching) return say(status, `AI ${botMs ? 2 : 1} wins in ${clock(ms)}.`, `AI ${botMs ? 1 : 2} had ${squares(left(g, botMs ? seen : its.seen))} left.`);
    if (boom && !racing) say(status, 'That was a mine.', `You had ${squares(left(g, seen))} left.`);
    else if (boom) say(status, 'That was a mine.', botMs ? `The bot had already won in ${clock(botMs)}.` : 'The bot wins. It never opens a square it can\'t prove.');
    else if (botMs) say(status, `You cleared it in ${clock(ms)}.`, `The bot won in ${clock(botMs)}.`);
    else if (racing) say(status, `You win in ${clock(ms)}.`, `The bot had ${squares(left(g, its.seen))} left. It was ${THINKS[its.step!.tier]}.`);
    else say(status, `Cleared in ${clock(ms)}.`, !best ? 'That is the time to beat.' : ms < best ? `Your best yet, by ${((best - ms) / 1000).toFixed(1)} s.` : `Your best is ${clock(best)}.`);
    if (!boom && (!best || ms < best)) save(bestKey(level), (best = Math.round(ms)));
    showBest();
  }

  function dig(c: number) {
    if (phase === 'over' || watching) return;
    if (phase === 'ready') return begin(c);
    // On a number with all its flags placed, open the rest around it.
    const around = g.around[c].filter((d) => seen[d] === HIDDEN && !flags[d]);
    const targets = seen[c] > 0 ? (g.around[c].reduce((n, d) => n + flags[d], 0) === seen[c] ? around : []) : flags[c] || seen[c] === 0 ? [] : [c];
    if (!targets.length) return;
    clearHint();
    const boom = targets.find((t) => board!.mines[t]);
    if (boom !== undefined) {
      boomAt = boom;
      return finish(true);
    }
    targets.forEach((t) => open(g, board!.mines, seen, t).forEach((o) => (flags[o] = 0)));
    if (left(g, seen) === 0) return finish();
    render();
  }
  function flag(c: number) {
    if (phase === 'over' || watching || seen[c] !== HIDDEN) return;
    if (phase === 'ready') return say(status, 'Open a square first.', 'The first one is never a mine.');
    clearHint();
    flags[c] ^= 1;
    render();
  }

  /** Bring a square into view when the board is larger than its window. */
  const reveal = (c: number) => cells[c].scrollIntoView({ block: 'nearest', inline: 'nearest' });

  function hint() {
    if (phase !== 'running') return;
    clearHint();
    const { mines } = board!;
    // Trust only flags that are right, so one mistake can't mislead the solver.
    const known = flags.map((f, c) => f & mines[c]);
    const wrong = [...flags.keys()].find((c) => flags[c] && !mines[c]);
    if (wrong !== undefined) {
      cells[wrong].dataset.hint = 'from';
      reveal(wrong);
      return say(status, `Look at your flag on ${name(g, wrong)} again.`, 'The numbers rule it out.');
    }
    const s = deduce(g, seen, known);
    if (!s) {
      // Too many layouts to list in the time a hint should take.
      const c = [...seen.keys()].find((c) => seen[c] === HIDDEN && !mines[c])!;
      cells[c].dataset.hint = 'safe';
      reveal(c);
      return say(status, 'Safe to open.', 'The solver gave up on a proof, so this one is just the answer.');
    }
    s.from.forEach((c) => (cells[c].dataset.hint = 'from'));
    s.safe.forEach((c) => (cells[c].dataset.hint = 'safe'));
    s.mines.forEach((c) => (cells[c].dataset.hint = 'mine'));
    reveal(s.safe[0] ?? s.mines[0]);
    say(status, s.safe.length ? 'Safe to open.' : 'Mark it.', s.why);
  }

  /** Put the right number of squares on the page. A wide board stands up on an upright screen. */
  function layOut() {
    g = grid(level, innerWidth < innerHeight);
    frame.style.setProperty('--g-ratio', String(g.w / g.h));
    frame.dataset.size = level;
    boardEl.style.setProperty('--w', String(g.w));
    boardEl.style.setProperty('--h', String(g.h));
    if (cells.length > g.cells) cells.slice(g.cells).forEach((el) => el.remove());
    else boardEl.append(...Array.from({ length: g.cells - cells.length }, () => cells[0].cloneNode() as HTMLElement));
    cells = $$<HTMLButtonElement>('[data-ms-cell]');
  }

  function newGame() {
    clearTimeout(botTimer);
    clearTimeout(autoTimer);
    clearInterval(clockTimer);
    layOut();
    board = null;
    seen = blank(g);
    flags = new Uint8Array(g.cells);
    its = { seen: blank(g), known: new Uint8Array(g.cells), queue: [], step: null };
    auto = { queue: [], step: null };
    total = left(g, seen);
    phase = 'ready';
    boomAt = -1;
    botMs = 0;
    racing = watching || raceMode.checked;
    barsEl.hidden = !racing;
    $('[data-ms-solo]').hidden = racing;
    $('[data-ms-duel]').hidden = !racing;
    best = Number(load(bestKey(level))) || 0;
    showBest();
    cursor = Math.floor(g.h / 2) * g.w + Math.floor(g.w / 2);
    hintBtn.disabled = true;
    clearHint();
    render();
    scroller.scrollTo((scroller.scrollWidth - scroller.clientWidth) / 2, (scroller.scrollHeight - scroller.clientHeight) / 2);
    if (watching) return begin(cursor);
    say(status, 'Open any square.', racing ? 'The first is never a mine, and the bot starts when you do.' : 'The first one is never a mine.');
  }

  /** The square an event landed on, or -1. */
  const at = (e: Event) => cells.indexOf((e.target as HTMLElement).closest<HTMLButtonElement>('[data-ms-cell]')!);
  let hold = 0;
  let held = false;
  let down = [0, 0];
  boardEl.addEventListener('pointerdown', (e) => {
    clearTimeout(hold);
    held = false;
    down = [e.clientX, e.clientY];
    const c = at(e);
    if (e.pointerType === 'mouse' || c < 0) return;
    hold = window.setTimeout(() => {
      held = true;
      flag(c);
      navigator.vibrate?.(12);
    }, HOLD_MS);
  });
  boardEl.addEventListener('pointermove', (e) => {
    if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 10) clearTimeout(hold);
  });
  // Dragging a large board around cancels the pointer, and the hold with it.
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) boardEl.addEventListener(t, () => clearTimeout(hold));
  boardEl.addEventListener('click', (e) => {
    const c = at(e);
    if (c < 0) return;
    cursor = c;
    if (held) held = false;
    else if (e.ctrlKey || e.metaKey) flag(c);
    // Nothing can be flagged before the first square is open.
    else if (flagMode.checked && seen[c] === HIDDEN && phase !== 'ready') flag(c);
    else dig(c);
  });
  boardEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const c = at(e);
    // A long press also fires this on some phones, after the timer above has run.
    if (c < 0 || (e as PointerEvent).pointerType === 'touch') return;
    // On a Mac, Ctrl+click lands here, and some browsers send a click after it.
    if (e.ctrlKey) held = true;
    flag(c);
  });
  boardEl.addEventListener('keydown', (e) => {
    const c = at(e);
    if (c < 0) return;
    held = false;
    if (e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      return flag(c);
    }
    const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    if (!d) return;
    e.preventDefault();
    cursor = Math.min(g.w - 1, Math.max(0, (c % g.w) + d[0])) + g.w * Math.min(g.h - 1, Math.max(0, Math.floor(c / g.w) + d[1]));
    cells.forEach((q, i) => (q.tabIndex = i === cursor ? 0 : -1));
    cells[cursor].focus();
  });
  raceMode.addEventListener('change', newGame);
  hintBtn.addEventListener('click', hint);
  arrowsEnter(root, () => cells[cursor]);
  gameBar(root, { onLevel: (l) => (level = l), onNew: newGame, onWatch: (on) => (watching = on) });
  newGame();
}

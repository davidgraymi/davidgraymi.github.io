// DOM wiring for "Minesweeper race" (src/components/games/MinesweeperRace.astro).
// The bot plays its own copy of the board. deduce() is handed only the squares
// it has opened. Its board stays off the page, since it would give yours away.
import { gameBar, type Level } from '../bar';
import { arrowsEnter } from '../keys';
import { say } from '../stage';
import { AROUND, CELLS, H, HIDDEN, MINES, W, blank, deal, deduce, left, name, open, type Step } from './engine';

/** Milliseconds the bot takes for each square it opens. */
const PACE: Record<Level, number> = { easy: 4000, medium: 2500, hard: 1300 };
/** Comparing two numbers, or trying every layout, takes it longer. */
const HARDER = [0, 1, 1.4, 2];
const THINKS = ['', 'reading one number', 'comparing two numbers', 'trying every layout'];
const HOLD_MS = 380;
const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const squares = (n: number) => `${n} ${n === 1 ? 'square' : 'squares'}`;

export function mount(root: HTMLElement) {
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const $$ = <T extends Element = HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];
  const cells = $$<HTMLButtonElement>('[data-ms-cell]');
  const status = $('[data-ms-status]');
  const flagMode = $<HTMLInputElement>('[data-ms-flag]');
  const hintBtn = $<HTMLButtonElement>('[data-ms-hint]');
  const minesEl = $('[data-ms-mines]');
  const timeEl = $('[data-ms-time]');
  const leftEls = { you: $('[data-ms-left="you"]'), bot: $('[data-ms-left="bot"]') };
  const bars = { you: $('[data-ms-bar="you"]'), bot: $('[data-ms-bar="bot"]') };

  let board = deal();
  let seen = blank();
  let flags = new Uint8Array(CELLS);
  let its = { seen: blank(), known: new Uint8Array(CELLS), queue: [] as number[], step: null as Step | null };
  let total = 1;
  let phase: 'ready' | 'running' | 'over' = 'ready';
  let level: Level = 'medium';
  let cursor = 0;
  let began = 0;
  /** How long the bot took, or 0 while it is still working. */
  let botMs = 0;
  let boomAt = -1;
  let botTimer = 0;
  let clockTimer = 0;

  function render() {
    cells.forEach((el, c) => {
      const v = seen[c];
      const mine = phase === 'over' && board.mines[c];
      el.dataset.state = v !== HIDDEN ? 'open' : mine ? 'mine' : flags[c] ? 'flag' : 'hidden';
      el.dataset.n = String(Math.max(0, v));
      el.textContent = v > 0 ? String(v) : '';
      el.toggleAttribute('data-boom', c === boomAt);
      el.toggleAttribute('data-wrong', phase === 'over' && !!flags[c] && !board.mines[c] && v === HIDDEN);
      el.tabIndex = c === cursor ? 0 : -1;
      el.setAttribute('aria-label', `${name(c)}, ${v === 0 ? 'clear' : v > 0 ? v : mine ? 'mine' : flags[c] ? 'flagged' : 'hidden'}`);
    });
    minesEl.textContent = String(MINES - flags.reduce((a, b) => a + b, 0));
    progress();
  }
  function progress() {
    for (const [who, s] of [['you', seen], ['bot', its.seen]] as const) {
      leftEls[who].textContent = String(left(s));
      bars[who].style.width = `${100 * (1 - left(s) / total)}%`;
    }
    timeEl.textContent = clock(phase === 'running' ? performance.now() - began : 0);
  }
  const clearHint = () => cells.forEach((el) => el.removeAttribute('data-hint'));

  /** Both clocks start with your first action. */
  function begin() {
    if (phase !== 'ready') return;
    phase = 'running';
    began = performance.now();
    clockTimer = window.setInterval(() => {
      timeEl.textContent = clock(performance.now() - began);
    }, 250);
    say(status, 'The race is on.', 'Every board can be solved without guessing.');
    botTurn();
  }

  function botTurn() {
    while (!its.queue.length) {
      const s = deduce(its.seen, its.known)!;
      s.mines.forEach((c) => (its.known[c] = 1));
      its.queue = s.safe.filter((c) => its.seen[c] === HIDDEN);
      its.step = s;
    }
    const wait = PACE[level] * HARDER[its.step!.tier] * (0.75 + Math.random() * 0.5);
    botTimer = window.setTimeout(() => {
      open(board.mines, its.seen, its.queue.shift()!);
      its.queue = its.queue.filter((c) => its.seen[c] === HIDDEN);
      progress();
      if (left(its.seen) === 0) return botDone();
      botTurn();
    }, wait);
  }

  /** The bot wins the race, but your board stays open until you finish it. */
  function botDone() {
    botMs = performance.now() - began;
    say(status, `The bot wins in ${clock(botMs)}.`, `You have ${squares(left(seen))} left. Keep going and finish your board.`);
  }

  /** Your board is done: cleared, or you opened a mine. */
  function finish(boom = false) {
    const ms = performance.now() - began;
    clearTimeout(botTimer);
    clearInterval(clockTimer);
    phase = 'over';
    clearHint();
    render();
    timeEl.textContent = clock(ms);
    hintBtn.disabled = true;
    if (boom) say(status, 'That was a mine.', botMs ? `The bot had already won in ${clock(botMs)}.` : 'The bot wins. It never opens a square it can\'t prove.');
    else if (botMs) say(status, `You cleared it in ${clock(ms)}.`, `The bot won in ${clock(botMs)}.`);
    else say(status, `You win in ${clock(ms)}.`, `The bot had ${squares(left(its.seen))} left. It was ${THINKS[its.step!.tier]}.`);
  }

  function dig(c: number) {
    if (phase === 'over') return;
    // On a number with all its flags placed, open the rest around it.
    const around = AROUND[c].filter((d) => seen[d] === HIDDEN && !flags[d]);
    const targets = seen[c] > 0 ? (AROUND[c].reduce((n, d) => n + flags[d], 0) === seen[c] ? around : []) : flags[c] || seen[c] === 0 ? [] : [c];
    if (!targets.length) return;
    begin();
    clearHint();
    const boom = targets.find((t) => board.mines[t]);
    if (boom !== undefined) {
      boomAt = boom;
      return finish(true);
    }
    targets.forEach((t) => open(board.mines, seen, t).forEach((o) => (flags[o] = 0)));
    if (left(seen) === 0) return finish();
    render();
  }
  function flag(c: number) {
    if (phase === 'over' || seen[c] !== HIDDEN) return;
    begin();
    clearHint();
    flags[c] ^= 1;
    render();
  }

  function hint() {
    if (phase === 'over') return;
    begin();
    clearHint();
    // Trust only flags that are right, so one mistake can't mislead the solver.
    const known = flags.map((f, c) => f & board.mines[c]);
    const wrong = [...flags.keys()].find((c) => flags[c] && !board.mines[c]);
    if (wrong !== undefined) {
      cells[wrong].dataset.hint = 'from';
      return say(status, `Look at your flag on ${name(wrong)} again.`, 'The numbers rule it out.');
    }
    const s = deduce(seen, known)!;
    s.from.forEach((c) => (cells[c].dataset.hint = 'from'));
    s.safe.forEach((c) => (cells[c].dataset.hint = 'safe'));
    s.mines.forEach((c) => (cells[c].dataset.hint = 'mine'));
    say(status, s.safe.length ? 'Safe to open.' : 'Mark it.', s.why);
  }

  function newGame() {
    clearTimeout(botTimer);
    clearInterval(clockTimer);
    board = deal();
    seen = blank();
    flags = new Uint8Array(CELLS);
    open(board.mines, seen, board.first);
    its = { seen: seen.slice(), known: new Uint8Array(CELLS), queue: [], step: null };
    total = left(seen);
    phase = 'ready';
    boomAt = -1;
    botMs = 0;
    cursor = board.first;
    hintBtn.disabled = false;
    clearHint();
    render();
    say(status, 'Your move.', 'Same board and opening for both. The clock starts when you do.');
  }

  cells.forEach((el, c) => {
    let hold = 0;
    let held = false;
    let at = [0, 0];
    el.addEventListener('pointerdown', (e) => {
      held = false;
      at = [e.clientX, e.clientY];
      if (e.pointerType === 'mouse') return;
      hold = window.setTimeout(() => {
        held = true;
        flag(c);
        navigator.vibrate?.(12);
      }, HOLD_MS);
    });
    el.addEventListener('pointermove', (e) => {
      if (Math.hypot(e.clientX - at[0], e.clientY - at[1]) > 10) clearTimeout(hold);
    });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(t, () => clearTimeout(hold));
    el.addEventListener('click', (e) => {
      cursor = c;
      if (held) held = false;
      else if (e.ctrlKey || e.metaKey) flag(c);
      else if (flagMode.checked && seen[c] === HIDDEN) flag(c);
      else dig(c);
    });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      // A long press also fires this on some phones, after the timer above has run.
      if ((e as PointerEvent).pointerType === 'touch') return;
      // On a Mac, Ctrl+click lands here, and some browsers send a click after it.
      if (e.ctrlKey) held = true;
      flag(c);
    });
    el.addEventListener('keydown', (e) => {
      held = false;
      if (e.key.toLowerCase() === 'f' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        return flag(c);
      }
      const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
      if (!d) return;
      e.preventDefault();
      cursor = Math.min(W - 1, Math.max(0, (c % W) + d[0])) + W * Math.min(H - 1, Math.max(0, Math.floor(c / W) + d[1]));
      cells.forEach((q, i) => (q.tabIndex = i === cursor ? 0 : -1));
      cells[cursor].focus();
    });
  });
  hintBtn.addEventListener('click', hint);
  arrowsEnter(root, () => cells[cursor]);
  gameBar(root, { onLevel: (l) => (level = l), onNew: newGame });
  newGame();
}

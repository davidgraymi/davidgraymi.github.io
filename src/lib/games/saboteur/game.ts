// DOM wiring for "Saboteur" (src/components/games/Saboteur.astro). Two rounds from
// the same starting board: one side slides and the other places every new tile,
// then they swap, and the second score has to beat the first. In a two-player game
// the second player takes the bot's place.
import { gameBar, startLevel } from '../bar';
import { pageKeys } from '../keys';
import { say } from '../stage';
import { DIRS, canMove, slide, start, type Board, type Dir } from '../2048/engine';
import { view } from '../2048/tiles';
import { chooseDrop, chooseSlide } from './engine';

const N = 4;
/** The bot's tile follows your slide; its own slides are slower, so you can read them. */
const DROP_MS = 190;
const SLIDE_MS = 420;
const fmt = (n: number) => n.toLocaleString('en-US');

type Side = 'you' | 'bot';
const other = (s: Side): Side => (s === 'you' ? 'bot' : 'you');

export function mount(root: HTMLElement) {
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const $$ = <T extends Element = HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];
  const cells = $$<HTMLButtonElement>('[data-sb-cell]');
  const pad = $('[data-sb-pad]');
  const status = $('[data-sb-status]');
  const nextBtn = $<HTMLButtonElement>('[data-sb-next]');
  const duoMode = $<HTMLInputElement>('[data-sb-duo]');
  const sizes = $$<HTMLButtonElement>('[data-sb-size]');
  const roundEl = $('[data-sb-round]');
  const each = (sel: string) => ({ you: $(`[data-sb-${sel}="you"]`), bot: $(`[data-sb-${sel}="bot"]`) });
  const names = each('name');
  const scores = each('score');
  const tiles = view($('[data-sb-tiles]'));

  let opening: Board = start(0);
  let board = opening;
  let score = { you: 0, bot: 0 };
  let round = 1;
  let slider: Side = 'you';
  let phase: 'slide' | 'place' | 'between' | 'over' = 'slide';
  let level = startLevel(root);
  let duo = false;
  let size: 1 | 2 = 1;
  let cursor = 5;
  let timer = 0;
  /** A slide made while the bot was still placing. */
  let queued: Dir | null = null;

  const who = (s: Side) => (duo ? (s === 'you' ? 'Player 1' : 'Player 2') : s === 'you' ? 'You' : 'The bot');
  const human = (s: Side) => duo || s === 'you';
  const sliding = () => phase === 'slide' && human(slider);
  const placing = () => phase === 'place' && human(other(slider));

  function show() {
    for (const s of ['you', 'bot'] as const) {
      const role = phase === 'over' ? '' : s === slider ? ' · slides' : ' · places';
      names[s].textContent = (s === 'bot' && !duo ? 'Bot' : who(s)) + role;
      scores[s].textContent = fmt(score[s]);
    }
    roundEl.textContent = `${round} of 2`;
    nextBtn.hidden = phase !== 'between';
    pad.dataset.phase = sliding() ? 'slide' : placing() ? 'place' : '';
    cells.forEach((el, c) => {
      const v = board[c];
      el.disabled = !placing() || !!v;
      el.setAttribute('aria-label', `${'abcd'[c % N]}${Math.floor(c / N) + 1}, ${v ? 2 ** v : 'empty'}`);
    });
  }
  /** One steady line per turn, so a screen reader hears what changed. */
  function prompt() {
    const chase = round === 2 ? `${fmt(Math.max(0, score[other(slider)] - score[slider] + 1))} to go.` : '';
    if (sliding()) say(status, duo ? `${who(slider)}, slide.` : 'Slide.', chase || 'Score as much as you can.');
    else if (placing()) say(status, duo ? `${who(other(slider))}, place a tile.` : 'Place a tile.', duo ? '' : chase && `The bot has ${chase}`);
  }

  function doSlide(dir: Dir) {
    const m = slide(board, dir);
    if (!m) {
      if (human(slider)) say(status, `Nothing moves ${DIRS[dir]}.`, 'Try another direction.');
      return;
    }
    board = m.board;
    score[slider] += m.gained;
    tiles.move(m.steps, board, -1);
    if (round === 2 && score[slider] > score[other(slider)]) return end();
    phase = 'place';
    next();
  }
  function doPlace(cell: number, v: 1 | 2) {
    if (board[cell]) return;
    board = board.slice();
    board[cell] = v;
    tiles.drop(cell, v);
    if (!canMove(board)) return round === 1 ? half() : end();
    phase = 'slide';
    next();
  }
  /** Hand over to whoever acts now. */
  function next() {
    show();
    if (sliding()) {
      const dir = queued;
      queued = null;
      if (dir !== null && slide(board, dir)) return doSlide(dir);
      return prompt();
    }
    if (placing()) return prompt();
    clearTimeout(timer);
    if (phase === 'place') {
      timer = window.setTimeout(() => {
        const d = chooseDrop(board, level);
        doPlace(d.cell, d.v);
      }, DROP_MS);
    } else timer = window.setTimeout(() => doSlide(chooseSlide(board, level)!), SLIDE_MS);
  }

  function half() {
    phase = 'between';
    queued = null;
    show();
    const s = who(slider);
    say(status, `Stuck on ${fmt(score[slider])}.`, duo ? `Now ${who(other(slider))} slides, and ${s} places the tiles.` : 'Now you place the tiles, and the bot tries to beat that.');
  }
  function secondRound() {
    if (phase !== 'between') return;
    round = 2;
    slider = other(slider);
    board = opening;
    tiles.reset(board, 'new');
    phase = 'slide';
    next();
  }
  function end() {
    phase = 'over';
    show();
    const beat = score[slider] > score[other(slider)];
    const level = score[slider] === score[other(slider)];
    const winner = beat ? slider : other(slider);
    const line = level ? 'A draw.' : `${who(winner)} ${winner === 'you' && !duo ? 'win' : 'wins'}.`;
    say(status, line, `${fmt(Math.max(score.you, score.bot))} to ${fmt(Math.min(score.you, score.bot))}. ${beat ? 'The chase got there.' : level ? 'Stuck on the same score.' : `Stuck ${fmt(score[winner] - score[slider])} short.`}`);
  }

  function newGame() {
    clearTimeout(timer);
    duo = duoMode.checked;
    bar.lock(duo);
    opening = start(Math.floor(Math.random() * 2 ** 32), N);
    board = opening;
    score = { you: 0, bot: 0 };
    round = 1;
    // Whoever slides second has a score to beat, so the round can't run on. That is the bot.
    slider = 'you';
    phase = 'slide';
    queued = null;
    tiles.reset(board, 'new');
    show();
    say(status, duo ? 'Player 1 slides, player 2 places.' : 'You slide first.', duo ? 'Then you swap.' : 'The bot places every new tile, where it hurts.');
  }

  function input(dir: Dir) {
    if (sliding()) doSlide(dir);
    else if (phase === 'place' && human(slider) && !human(other(slider))) queued = dir;
  }
  const setSize = (v: 1 | 2) => {
    size = v;
    sizes.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.sbSize) === v)));
  };

  const KEYS: Record<string, Dir> = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3, w: 0, d: 1, s: 2, a: 3 };
  const STEP = [-N, 1, N, -1];
  pageKeys(root, (e) => {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (key === '2' || key === '4') {
      setSize(key === '2' ? 1 : 2);
      return true;
    }
    if (key === 'Enter' && phase === 'between') {
      secondRound();
      return true;
    }
    const dir = KEYS[key];
    if (dir === undefined) return false;
    if (!placing()) {
      input(dir);
      return true;
    }
    // Placing: move to the next empty square that way, else the nearest one anywhere.
    const open = cells.flatMap((el, c) => (el.disabled ? [] : [c]));
    if (!cells.includes(document.activeElement as HTMLButtonElement)) cursor = near(open, cursor);
    else {
      let c = cursor;
      const row = Math.floor(c / N);
      do c += STEP[dir];
      while (c >= 0 && c < N * N && (dir % 2 === 0 || Math.floor(c / N) === row) && board[c]);
      if (c >= 0 && c < N * N && (dir % 2 === 0 || Math.floor(c / N) === row)) cursor = c;
      else {
        // Nothing straight ahead: any empty square further that way.
        const ahead = open.filter((o) => (dir === 0 ? Math.floor(o / N) < row : dir === 2 ? Math.floor(o / N) > row : dir === 1 ? o % N > cursor % N : o % N < cursor % N));
        if (ahead.length) cursor = near(ahead, cursor);
      }
    }
    cells[cursor].focus({ preventScroll: true });
    return true;
  });
  const near = (from: number[], c: number) => from.reduce((a, b) => (gap(b, c) < gap(a, c) ? b : a), from[0]);
  const gap = (a: number, b: number) => Math.abs((a % N) - (b % N)) + Math.abs(Math.floor(a / N) - Math.floor(b / N));

  cells.forEach((el, c) =>
    el.addEventListener('click', () => {
      if (!placing()) return;
      cursor = c;
      doPlace(c, size);
    }),
  );
  let from: [number, number] | null = null;
  pad.addEventListener('pointerdown', (e) => {
    if (placing()) return;
    from = [e.clientX, e.clientY];
    pad.setPointerCapture(e.pointerId);
  });
  pad.addEventListener('pointermove', (e) => {
    if (!from) return;
    const dx = e.clientX - from[0];
    const dy = e.clientY - from[1];
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
    from = null;
    input(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0);
  });
  for (const t of ['pointerup', 'pointercancel']) pad.addEventListener(t, () => (from = null));
  sizes.forEach((b) => b.addEventListener('click', () => setSize(Number(b.dataset.sbSize) as 1 | 2)));
  nextBtn.addEventListener('click', secondRound);
  duoMode.addEventListener('change', newGame);
  // A switch flipped with the mouse gives the keyboard back to the board.
  [duoMode].forEach((el) => el.addEventListener('change', () => el.matches(':focus-visible') || el.blur()));
  const bar = gameBar(root, { onLevel: (l) => (level = l), onNew: newGame });
  newGame();
}

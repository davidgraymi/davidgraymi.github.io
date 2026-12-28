// DOM wiring for 2048 (src/components/games/Game2048.astro). A game has no end but
// a full board, so each size keeps its game in this browser until you start another.
import { gameBar, startLevel, type Level } from '../bar';
import { pageKeys } from '../keys';
import { load, save } from '../saved';
import { reducedMotion, say } from '../stage';
import { DIRS, canMove, slide, spawn, start, type Board, type Choice, type Dir } from './engine';

const SIZE: Record<Level, number> = { easy: 5, medium: 4, hard: 3 };
const UNDOS = 3;
const SLIDE_MS = 110;
/** Milliseconds a move while you watch. */
const WATCH_MS = 260;
const fmt = (n: number) => n.toLocaleString('en-US');
/** Three of these share a row, so millions are shortened. */
const short = (n: number) => (n < 1e6 ? fmt(n) : `${(n / 1e6).toFixed(2)}M`);

interface Game {
  seed: number;
  board: number[];
  score: number;
  moves: number;
  undos: number;
  /** The highest tile so far, as an exponent. */
  top: number;
}
const boardKey = (n: number) => `2048-game-${n}`;
const bestKey = (n: number) => `2048-best-${n}`;

/** What is in storage, if it is a game this size that could have been played. */
function saved(n: number): Game | null {
  const g = load<Game>(boardKey(n));
  const count = (x: unknown) => Number.isInteger(x) && (x as number) >= 0;
  const ok = g && Array.isArray(g.board) && g.board.length === n * n && g.board.every((v) => count(v) && v < 40) && g.board.some(Boolean) && [g.seed, g.score, g.moves, g.undos, g.top].every(count);
  return ok ? g : null;
}

/** The board on the page: tiles are elements that slide, then merge. */
function view(host: HTMLElement) {
  let tiles = new Map<number, HTMLElement>();
  let settle: (() => void) | null = null;
  let timer = 0;
  let n = 4;
  const put = (el: HTMLElement, c: number) => {
    el.style.setProperty('--x', String(c % n));
    el.style.setProperty('--y', String(Math.floor(c / n)));
  };
  const make = (c: number, v: number, how: string) => {
    const el = document.createElement('span');
    el.className = 'tz-tile';
    el.dataset.v = String(Math.min(v, 11));
    el.dataset.digits = String(String(2 ** v).length);
    el.textContent = String(2 ** v);
    if (how) el.dataset.how = how;
    put(el, c);
    host.append(el);
    tiles.set(c, el);
  };
  const finish = () => {
    clearTimeout(timer);
    settle?.();
    settle = null;
  };
  return {
    reset(b: Board, how = '') {
      settle = null;
      clearTimeout(timer);
      n = Math.sqrt(b.length);
      host.replaceChildren();
      tiles = new Map();
      b.forEach((v, c) => v && make(c, v, how));
    },
    move(steps: { from: number; to: number; merged: boolean }[], after: Board, fresh: number) {
      finish(); // a quick player can move again before the last slide lands
      const next = new Map<number, HTMLElement>();
      const gone: HTMLElement[] = [];
      const grown: number[] = [];
      for (const s of steps) {
        const el = tiles.get(s.from)!;
        put(el, s.to);
        if (s.merged) {
          gone.push(el, next.get(s.to)!);
          grown.push(s.to);
        } else next.set(s.to, el);
      }
      tiles = next;
      settle = () => {
        gone.forEach((el) => el.remove());
        grown.forEach((c) => make(c, after[c], 'grown'));
        if (fresh >= 0) make(fresh, after[fresh], 'new');
      };
      if (reducedMotion()) finish();
      else timer = window.setTimeout(finish, SLIDE_MS);
    },
  };
}

export function mount(root: HTMLElement) {
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const status = $('[data-tz-status]');
  const rates = [...root.querySelectorAll<HTMLElement>('[data-tz-rate]')];
  const pad = $('[data-tz-pad]');
  const boardEl = $('[data-tz-board]');
  const scoreEl = $('[data-tz-score]');
  const bestEl = $('[data-tz-best]');
  const movesEl = $('[data-tz-moves]');
  const undoBtn = $<HTMLButtonElement>('[data-tz-undo]');
  const hintBtn = $<HTMLButtonElement>('[data-tz-hint]');
  const tiles = view($('[data-tz-tiles]'));

  let n = SIZE[startLevel(root)];
  let game!: Game;
  /** Boards to go back to. A finished or dropped game waits here until you move in the next one. */
  let past: Game[] = [];
  let best = 0;
  let request = 0;
  /** The search plays. Its game is never saved, and yours waits in storage. */
  let watching = false;
  let asked = 0;
  let timer = 0;

  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    if (e.data.id !== request) return;
    const c = e.data.choice as Choice | null;
    if (!c) return;
    rates.forEach((el, d) => {
      el.style.setProperty('--rate', String(c.rate[d] ?? 0));
      el.toggleAttribute('data-best', d === c.dir);
    });
    if (watching) {
      timer = window.setTimeout(() => {
        move(c.dir);
        if (!stuck()) ask();
      }, Math.max(0, WATCH_MS - (performance.now() - asked)));
      return;
    }
    const close = c.rate.some((r, d) => d !== c.dir && r !== null && r > 0.8);
    say(status, `Try ${DIRS[c.dir]}.`, close ? 'Another way is nearly as good.' : 'It keeps the most room for what comes next.');
  };
  const clearHint = () => {
    request++;
    // While watching, the next answer is a moment away: let the bars move to it.
    if (watching && !stuck()) return;
    rates.forEach((el) => {
      el.style.setProperty('--rate', '0');
      el.removeAttribute('data-best');
    });
  };

  const stuck = () => !canMove(Uint8Array.from(game.board));
  /** Going back to the game you just left is free. */
  const returning = () => game.moves === 0 && past.length > 0;

  function show() {
    scoreEl.textContent = short(game.score);
    bestEl.textContent = short(watching ? best : Math.max(best, game.score));
    movesEl.textContent = fmt(game.moves);
    undoBtn.textContent = returning() ? 'Undo' : `Undo (${game.undos})`;
    undoBtn.disabled = !past.length || (!returning() && !game.undos);
    hintBtn.disabled = stuck();
    const rows = Array.from({ length: n }, (_, y) => game.board.slice(y * n, y * n + n).map((v) => (v ? 2 ** v : 'empty')).join(' '));
    boardEl.setAttribute('aria-label', `Your board. Highest tile ${2 ** Math.max(...game.board)}. ${rows.join('; ')}`);
  }
  function keep() {
    if (watching) return;
    save(boardKey(n), game);
    if (game.score > best) save(bestKey(n), (best = game.score));
  }

  function over() {
    const top = fmt(2 ** Math.max(...game.board));
    if (watching) return say(status, `No moves left. It got to ${top}.`, `${fmt(game.score)} points in ${fmt(game.moves)} moves.`);
    say(status, `No moves left. You got to ${top}.`, game.undos && past.length ? 'Undo, or start a new game.' : 'Start a new game when you like.');
  }

  function move(dir: Dir) {
    const m = slide(Uint8Array.from(game.board), dir);
    if (!m) return stuck() ? over() : say(status, `Nothing moves ${DIRS[dir]}.`, 'Try another direction.');
    if (returning()) past = [];
    past.push(game);
    if (past.length > UNDOS) past.shift();
    // Tiles 0 and 1 were on the board at the start.
    const fresh = spawn(m.board, game.seed, game.moves + 2);
    const top = Math.max(...m.board);
    const first = top > game.top;
    game = { ...game, board: [...m.board], score: game.score + m.gained, moves: game.moves + 1, top: Math.max(top, game.top) };
    tiles.move(m.steps, m.board, fresh);
    clearHint();
    keep();
    show();
    if (stuck()) over();
    // Only for a new highest tile, so a screen reader isn't read every move.
    else if (first && top >= 7) say(status, `${fmt(2 ** top)}.`, top === 11 ? 'The original stopped here. This one keeps going.' : `Next is ${fmt(2 ** (top + 1))}.`);
    else if (!watching && !/^([\d,]+\.|Keep)/.test(status.textContent ?? '')) say(status, 'Keep going.', 'The game ends only when nothing can move.');
  }

  function undo() {
    if (undoBtn.disabled) return;
    const back = returning();
    const undos = game.undos - 1;
    game = past.pop()!;
    if (back) past = [];
    else game = { ...game, undos };
    clearHint();
    tiles.reset(Uint8Array.from(game.board));
    keep();
    show();
    if (stuck()) over();
    else say(status, back ? 'Back to your last game.' : 'Took that back.', back ? '' : `${game.undos === 0 ? 'That was your last undo' : `${game.undos} left`}. The same move brings the same tile.`);
  }

  function hint() {
    if (!hintBtn.disabled) ask();
  }
  function ask() {
    asked = performance.now();
    worker.postMessage({ id: ++request, board: Uint8Array.from(game.board) });
  }

  /** Lay out a board this size and carry on with its game, or start one. */
  function open() {
    clearTimeout(timer);
    if (game) clearHint();
    past = [];
    best = Number(load(bestKey(n))) || 0;
    boardEl.style.setProperty('--n', String(n));
    boardEl.querySelectorAll('.tz-cell').forEach((el) => el.remove());
    boardEl.prepend(
      ...Array.from({ length: n * n }, () => {
        const el = document.createElement('i');
        el.className = 'tz-cell';
        return el;
      }),
    );
    const old = saved(n);
    if (watching || !old || !old.moves) return newGame(false);
    game = old;
    tiles.reset(Uint8Array.from(game.board));
    show();
    if (stuck()) over();
    else say(status, 'Where you left off.', `${n}×${n}, ${fmt(game.moves)} ${game.moves === 1 ? 'move' : 'moves'} in.`);
  }

  function newGame(wayBack = !watching) {
    clearTimeout(timer);
    // Leave a way back, in case that was a slip.
    if (wayBack && game?.moves && game.board.length === n * n) past = [game];
    const seed = Math.floor(Math.random() * 2 ** 32);
    const board = start(seed, n);
    game = { seed, board: [...board], score: 0, moves: 0, undos: UNDOS, top: Math.max(...board) };
    clearHint();
    tiles.reset(board, 'new');
    keep();
    show();
    if (watching) {
      say(status, 'The search plays itself.', 'It goes on until nothing can move.');
      return ask();
    }
    say(status, 'Your move.', past.length ? 'Undo brings the last game back.' : 'Swipe, or use the arrow keys.');
  }

  const KEYS: Record<string, Dir> = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3, w: 0, d: 1, s: 2, a: 3 };
  pageKeys(root, (e) => {
    if (watching) return false;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (key === 'u') undo();
    else if (key === 'h') hint();
    else if (key in KEYS) move(KEYS[key]);
    else return false;
    return true;
  });
  let from: [number, number] | null = null;
  pad.addEventListener('pointerdown', (e) => {
    if (watching) return;
    from = [e.clientX, e.clientY];
    pad.setPointerCapture(e.pointerId);
  });
  pad.addEventListener('pointermove', (e) => {
    if (!from) return;
    const dx = e.clientX - from[0];
    const dy = e.clientY - from[1];
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
    from = null;
    move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0);
  });
  for (const t of ['pointerup', 'pointercancel']) pad.addEventListener(t, () => (from = null));
  undoBtn.addEventListener('click', undo);
  hintBtn.addEventListener('click', hint);

  gameBar(root, {
    onLevel: (l) => {
      n = SIZE[l];
      open();
    },
    onNew: () => newGame(),
    onWatch: (on) => {
      watching = on;
      open();
    },
    keepsGames: true,
  });
  open();
}

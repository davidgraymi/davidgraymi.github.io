// DOM wiring for "Checkers" (src/components/games/Checkers.astro). The bot
// searches in ./worker.ts; this file owns the board, whose turn it is, and
// picking a move one square at a time.
import { gameBar, type Level } from '../bar';
import { arrowsEnter } from '../keys';
import { DRAW_PLIES, apply, colOf, isKing, isProgress, keyOf, moves, other, owner, rowOf, squareAt, start, type Board, type Move, type Player, type Result } from './engine';

const LEVELS: Record<Level, { depth: number; ms: number }> = {
  easy: { depth: 2, ms: 500 },
  medium: { depth: 6, ms: 1000 },
  hard: { depth: 24, ms: 1500 },
};
/**
 * With at least this many pieces left it plays any move rated about as good as its best,
 * so its games differ. Doing it all game long costs it far more games than it wins.
 */
const OPENING = 22;
const LOOSE = 0.04;
/** Long enough to see that it is the bot's move, even when the answer is instant. */
const MIN_THINK_MS = 450;
/** The same, but slow enough to follow when both sides are the bot. */
const WATCH_THINK_MS = 1000;
const YOU: Player = 1;
const BOT: Player = 2;

const notate = (m: Move) => `${m.path[0] + 1}${m.captured.length ? '×' : '–'}${m.path[m.path.length - 1] + 1}`;

export function mount(root: HTMLElement) {
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const $$ = <T extends Element = HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];
  const squares = $$<HTMLButtonElement>('[data-ck-square]').sort((a, b) => Number(a.dataset.ckSquare) - Number(b.dataset.ckSquare));
  const status = $('[data-ck-status]');
  const fill = $('[data-ck-eval]');
  const evalText = $('[data-ck-eval-text]');
  const lineEl = $('[data-ck-line]');
  const left = { 1: $('[data-ck-left="1"]'), 2: $('[data-ck-left="2"]') };

  let board: Board = start();
  let turn: Player = YOU;
  let legal: Move[] = [];
  let picked: number[] = [];
  let last: Move | null = null;
  let seen: string[] = [];
  let quiet = 0;
  let over = false;
  let level: Level = 'medium';
  let watching = false;
  let request = 0;
  let cursor = 21;

  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onerror = () => say("The bot didn't load.", 'Reload the page to try again.');

  function say(main: string, dim = '') {
    status.textContent = main;
    const span = document.createElement('span');
    span.className = 'font-normal text-on-surface-variant';
    span.textContent = dim ? ` ${dim}` : '';
    status.append(span);
  }

  /** What to call a side at the start of a sentence. */
  const named = (p: Player) => (watching ? `AI ${p}` : p === YOU ? 'You' : 'The bot');

  const options = () => legal.filter((m) => picked.every((s, i) => m.path[i] === s));

  function render() {
    const mine = turn === YOU && !over && !watching;
    const opts = mine && picked.length ? options() : [];
    // Where the picked piece can go next, and where each full move ends.
    const next = new Set(opts.map((m) => m.path[picked.length]));
    const ends = new Set(opts.map((m) => m.path[m.path.length - 1]));
    const movable = new Set(mine ? legal.map((m) => m.path[0]) : []);
    const doomed = new Set(opts.flatMap((m) => m.captured));
    squares.forEach((el, s) => {
      const v = board[s];
      const o = owner(v);
      if (v) el.dataset.owner = o === YOU ? 'you' : 'bot';
      else delete el.dataset.owner;
      el.toggleAttribute('data-king', isKing(v));
      el.toggleAttribute('data-movable', movable.has(s) && !picked.length);
      el.toggleAttribute('data-picked', picked.at(-1) === s || picked[0] === s);
      el.toggleAttribute('data-target', next.has(s) || ends.has(s));
      el.toggleAttribute('data-doomed', doomed.has(s));
      el.toggleAttribute('data-last', !!last && (last.path[0] === s || last.path.at(-1) === s));
      el.tabIndex = s === cursor ? 0 : -1;
      const what = v ? `${watching ? `AI ${o}'s` : o === YOU ? 'your' : "the bot's"} ${isKing(v) ? 'king' : 'man'}` : 'empty';
      const can = next.has(s) || ends.has(s) ? ', legal move' : movable.has(s) ? ', can move' : '';
      el.setAttribute('aria-label', `Square ${s + 1}, ${what}${can}`);
    });
    for (const p of [1, 2] as const) left[p].textContent = String(board.reduce((n, v) => n + Number(owner(v) === p), 0));
  }

  function showResult(r: Result | null, by: Player = BOT) {
    // The bot's chance of winning, from its own score of the position.
    const p = r ? ((by === BOT ? r.value : -r.value) + 1) / 2 : 0.5;
    fill.style.width = `${(p * 100).toFixed(1)}%`;
    evalText.textContent = r ? `${Math.round(p * 100)}%` : '—';
    lineEl.textContent = r ? r.line.slice(0, 5).map(notate).join('  ') : '';
  }

  function play(m: Move) {
    quiet = isProgress(board, m) ? 0 : quiet + 1;
    if (quiet === 0) seen = [];
    const crowned = !isKing(board[m.path[0]]);
    board = apply(board, m);
    last = m;
    picked = [];
    turn = other(turn);
    seen.push(keyOf(board, turn));
    legal = moves(board, turn);
    animate(m);
    if (!legal.length) return end(`${named(other(turn))} ${turn === YOU || watching ? 'wins' : 'win'}.`, 'No moves left. Another?');
    if (quiet >= DRAW_PLIES) return end('A draw.', '40 moves each without progress.');
    if (seen.filter((k) => k === seen.at(-1)).length >= 3) return end('A draw.', 'The same position three times.');
    render();
    if (turn === BOT || watching) think();
    else {
      const got = m.captured.length ? `It took ${m.captured.length === 1 ? 'a piece' : `${m.captured.length} pieces`}.` : crowned && isKing(board[m.path.at(-1)!]) ? 'It has a king.' : `It played ${notate(m)}.`;
      say(legal[0].captured.length ? 'You must capture.' : 'Your move.', got);
    }
  }

  /** Slide the piece in from where it came. */
  function animate(m: Move) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const to = m.path[m.path.length - 1];
    const disc = squares[to].querySelector<HTMLElement>('.ck-disc')!;
    const size = squares[to].offsetWidth;
    const frames = m.path.map((s) => ({ transform: `translate(${(colOf(s) - colOf(to)) * size}px, ${(rowOf(s) - rowOf(to)) * size}px)` }));
    disc.animate(frames, { duration: 220 + 160 * (m.path.length - 2), easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  }

  function end(main: string, dim: string) {
    over = true;
    render();
    say(main, dim);
  }

  function think() {
    const id = ++request;
    const t0 = performance.now();
    if (watching) say(`${named(turn)} to move.`, last ? `${named(other(turn))} played ${notate(last)}.` : '');
    else say('Thinking');
    worker.onmessage = (e: MessageEvent<{ id: number; result: Result }>) => {
      if (e.data.id !== request) return;
      setTimeout(
        () => {
          if (id !== request) return;
          showResult(e.data.result, turn);
          play(e.data.result.best);
        },
        Math.max(0, (watching ? WATCH_THINK_MS : MIN_THINK_MS) - (performance.now() - t0)),
      );
    };
    worker.postMessage({ id, board, player: turn, ...LEVELS[level], seen, loose: board.filter(Boolean).length >= OPENING ? LOOSE : 0 });
  }

  function press(s: number) {
    cursor = s;
    if (turn !== YOU || over || watching) return render();
    if (picked.length) {
      const opts = options();
      const direct = opts.filter((m) => m.path[m.path.length - 1] === s);
      const step = opts.filter((m) => m.path[picked.length] === s);
      if (direct.length === 1) return play(direct[0]);
      if (step.length) {
        picked.push(s);
        const done = options().find((m) => m.path.length === picked.length);
        return done ? play(done) : render();
      }
    }
    const canMove = legal.some((m) => m.path[0] === s);
    if (!canMove && owner(board[s]) === YOU) {
      say(legal[0].captured.length ? 'You must capture.' : 'That piece is blocked.', 'The ringed pieces can move.');
    }
    picked = canMove && picked[0] !== s ? [s] : [];
    render();
  }

  function newGame() {
    request++;
    board = start();
    turn = YOU;
    legal = moves(board, turn);
    picked = [];
    last = null;
    seen = [];
    quiet = 0;
    over = false;
    showResult(null);
    render();
    if (watching) think();
    else say('Your move.', 'Pick a ringed piece.');
  }

  squares.forEach((el, s) => {
    el.addEventListener('click', () => press(s));
    el.addEventListener('keydown', (e) => {
      const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -2], ArrowRight: [0, 2] }[e.key];
      if (e.key === 'Escape' && picked.length) {
        picked = [];
        render();
      }
      if (!d) return;
      e.preventDefault();
      // Dark squares shift by one each row, so up and down lean to the nearest.
      const r = rowOf(s) + d[0];
      const c = colOf(s) + d[1] + (d[0] ? (r % 2 === 0 ? 1 : -1) : 0);
      const n = squareAt(r, c);
      if (n < 0) return;
      cursor = n;
      squares.forEach((q, i) => (q.tabIndex = i === n ? 0 : -1));
      squares[n].focus();
    });
  });
  arrowsEnter(root, () => squares[cursor]);
  gameBar(root, {
    onLevel: (l) => (level = l),
    onNew: newGame,
    onWatch: (on) => (watching = on),
  });
  newGame();
}

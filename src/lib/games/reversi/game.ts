// DOM wiring for "Reversi" (src/components/games/Reversi.astro). The bot searches
// in ./worker.ts. On your turn it also rates each of your legal squares, which
// is what the small numbers are.
import { gameBar, type Level } from '../bar';
import { arrowsEnter } from '../keys';
import { count, flips, moves, other, play as put, start, type Board, type Move, type Options, type Player, type Result } from './engine';

const WEIGHTS_URL = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/games/reversi/weights.i8.bin`;
const LEVELS: Record<Level, { depth: number; endgame: number; ms: number }> = {
  easy: { depth: 1, endgame: 2, ms: 300 },
  medium: { depth: 4, endgame: 8, ms: 700 },
  hard: { depth: 10, endgame: 14, ms: 1500 },
};
/** Up to this many discs it plays any move within half a disc of its best, so its games differ without costing it any. */
const OPENING = 20;
const LOOSE = 0.5;
const HINTS = { depth: 4, endgame: 8, ms: 400 };
const MIN_THINK_MS = 600;
const PASS_MS = 1800;
/** While you watch: time to read what the bot makes of each move before it plays one. */
const WATCH_MS = 1000;

const name = (c: number) => 'abcdefgh'[c % 8] + ((c >> 3) + 1);
const signed = (m: number) => (Math.round(m) > 0 ? `+${Math.round(m)}` : Math.round(m) < 0 ? `−${-Math.round(m)}` : '0');
const discs = (n: number) => `${n} ${n === 1 ? 'disc' : 'discs'}`;

export function mount(root: HTMLElement) {
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const $$ = <T extends Element = HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];
  const cells = $$<HTMLButtonElement>('[data-rv-cell]');
  const hintEls = cells.map((c) => c.querySelector<HTMLElement>('[data-rv-hint]')!);
  const status = $('[data-rv-status]');
  const hints = $<HTMLInputElement>('[data-rv-hints]');
  const tally = { you: $('[data-rv-count="you"]'), bot: $('[data-rv-count="bot"]') };
  const bar = $('[data-rv-bar]');

  const YOU: Player = 1;
  let board: Board = start();
  let turn: Player = YOU;
  let legal: Move[] = [];
  let ready = false;
  let over = false;
  let level: Level = 'medium';
  let watching = false;
  let request = 0;
  let last = -1;
  let cursor = 19;
  let armed = -1;
  let timer = 0;

  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  let onResult: ((r: Result) => void) | null = null;
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'ready') {
      ready = true;
      newGame();
    } else if (m.type === 'error') say("The bot didn't load.", 'Reload the page to try again.');
    else if (m.id === request) onResult?.(m.result);
  };
  worker.postMessage({ type: 'load', url: WEIGHTS_URL });
  function ask(player: Player, opts: Omit<Options, 'rand'>, then: (r: Result) => void) {
    onResult = then;
    worker.postMessage({ type: 'search', id: ++request, board, player, ...opts });
  }

  /** What to call a side at the start of a sentence. */
  const named = (p: Player) => (watching ? `AI ${p}` : p === YOU ? 'You' : 'The bot');

  function say(main: string, dim = '') {
    status.textContent = main;
    const span = document.createElement('span');
    span.className = 'font-normal text-on-surface-variant';
    span.textContent = dim ? ` ${dim}` : '';
    status.append(span);
  }

  function render() {
    const mine = ready && (watching || turn === YOU) && !over;
    const can = new Map(mine ? legal.map((m) => [m.cell, m.flips.length]) : []);
    cells.forEach((el, c) => {
      const v = board[c];
      if (v) el.dataset.owner = v === YOU ? 'you' : 'bot';
      else delete el.dataset.owner;
      el.toggleAttribute('data-legal', can.has(c));
      el.toggleAttribute('data-last', c === last);
      el.tabIndex = c === cursor ? 0 : -1;
      const what = v ? (watching ? `AI ${v}'s` : v === YOU ? 'yours' : "the bot's") : can.has(c) ? `legal, turns over ${discs(can.get(c)!)}` : 'empty';
      el.setAttribute('aria-label', `${name(c)}, ${what}`);
    });
    const [you, bot] = count(board);
    tally.you.textContent = String(you);
    tally.bot.textContent = String(bot);
    bar.style.width = `${(100 * you) / (you + bot)}%`;
  }

  /** Mark the discs a move would turn over. */
  function preview(c: number) {
    const on = new Set(c >= 0 && turn === YOU && !over && ready && !watching ? flips(board, c, YOU) : []);
    cells.forEach((el, i) => {
      el.toggleAttribute('data-flip', on.has(i));
      el.toggleAttribute('data-armed', on.size > 0 && i === c);
    });
  }
  function clearHints() {
    hintEls.forEach((h) => (h.textContent = ''));
  }
  function showHints(r: Result) {
    clearHints();
    if (!hints.checked) return;
    r.scores.forEach((s, i) => {
      hintEls[s.cell].textContent = signed(s.margin);
      cells[s.cell].toggleAttribute('data-best', i === 0);
    });
  }

  function place(m: Move) {
    const p = turn;
    request++; // drop any search still running
    put(board, m, p);
    last = m.cell;
    armed = -1;
    preview(-1);
    clearHints();
    cells.forEach((el) => el.removeAttribute('data-best'));
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (const c of m.flips) {
        const d = Math.max(Math.abs((c % 8) - (m.cell % 8)), Math.abs((c >> 3) - (m.cell >> 3)));
        cells[c].querySelector('.rv-disc')!.animate([{ transform: 'rotateY(180deg) scale(0.9)' }, { transform: 'none' }], { duration: 340, delay: d * 45, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' });
      }
    }
    turn = other(p);
    advance(watching ? `${named(p)} took ${name(m.cell)} and turned over ${m.flips.length}.` : p === YOU ? `You turned over ${m.flips.length}.` : `It took ${name(m.cell)} and turned over ${m.flips.length}.`);
  }

  /** Whose turn is it really? Handles passes and the end of the game. */
  function advance(news: string) {
    legal = moves(board, turn);
    render();
    if (legal.length) return turn === YOU && !watching ? yourTurn(news) : think(news);
    const stuck = turn;
    turn = other(turn);
    legal = moves(board, turn);
    if (!legal.length) return end();
    render();
    if (watching) think(`${named(stuck)} has no legal move and passes.`);
    else if (stuck === YOU) {
      say('You have no legal move, so you pass.', 'Every move has to turn something over.');
      timer = window.setTimeout(() => think(), PASS_MS);
    } else yourTurn('The bot has no legal move, so it passes.');
  }

  function yourTurn(news: string) {
    say('Your move.', news);
    if (hints.checked) ask(YOU, HINTS, showHints);
  }

  function think(news = '') {
    const t0 = performance.now();
    if (watching) say(`${named(turn)} to move.`, news);
    else say('Thinking');
    const [you, bot] = count(board);
    ask(turn, { ...LEVELS[level], loose: you + bot <= OPENING ? LOOSE : 0 }, (r) => {
      if (watching) showHints(r);
      const wait = watching ? WATCH_MS : MIN_THINK_MS - (performance.now() - t0);
      timer = window.setTimeout(() => place(legal.find((m) => m.cell === r.best)!), Math.max(0, wait));
    });
  }

  function end() {
    over = true;
    render();
    const [you, bot] = count(board);
    say(you === bot ? 'A draw.' : you > bot ? (watching ? 'AI 1 wins.' : 'You win.') : `${named(other(YOU))} wins.`, `${Math.max(you, bot)}–${Math.min(you, bot)}. Neither side can move.`);
  }

  function newGame() {
    clearTimeout(timer);
    request++;
    board = start();
    turn = YOU;
    over = false;
    last = armed = -1;
    cells.forEach((el) => el.removeAttribute('data-best'));
    clearHints();
    preview(-1);
    legal = moves(board, turn);
    render();
    if (watching) think('The bot plays itself.');
    else yourTurn('Trap its discs between two of yours.');
  }

  cells.forEach((el, c) => {
    el.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && preview(c));
    el.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && preview(-1));
    el.addEventListener('focus', () => el.matches(':focus-visible') && preview(c));
    let touch = false;
    el.addEventListener('pointerdown', (e) => (touch = e.pointerType !== 'mouse'));
    el.addEventListener('click', (e) => {
      cursor = c;
      if (!ready || turn !== YOU || over || watching) return;
      const m = legal.find((x) => x.cell === c);
      if (!m) {
        armed = -1;
        preview(-1);
        if (!board[c]) say('Not there.', 'A move has to trap at least one of its discs.');
        return;
      }
      // A finger can't hover: the first tap shows what flips, the second plays it.
      if (touch && e.detail > 0 && armed !== c) {
        armed = c;
        preview(c);
        say(`${name(c)} turns over ${discs(m.flips.length)}.`, 'Tap again to play it.');
        return;
      }
      place(m);
    });
    el.addEventListener('keydown', (e) => {
      const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
      if (!d) return;
      e.preventDefault();
      const x = Math.min(7, Math.max(0, (c % 8) + d[0]));
      const y = Math.min(7, Math.max(0, (c >> 3) + d[1]));
      cursor = y * 8 + x;
      cells.forEach((q, i) => (q.tabIndex = i === cursor ? 0 : -1));
      cells[cursor].focus();
    });
    el.addEventListener('blur', () => preview(-1));
  });
  hints.addEventListener('change', () => {
    if (!hints.checked) clearHints();
    else if (ready && turn === YOU && !over && !watching) ask(YOU, HINTS, showHints);
  });
  arrowsEnter(root, () => cells[cursor]);
  gameBar(root, { onLevel: (l) => (level = l), onNew: () => ready && newGame(), onWatch: (on) => (watching = on) });
  render();
}

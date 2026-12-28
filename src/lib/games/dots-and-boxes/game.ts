// DOM wiring for "Dots and boxes" (src/components/games/DotsAndBoxes.astro).
// The bot thinks in ./worker.ts; the rules are in ./engine.ts.
import { gameBar } from '../bar';
import { arrowsEnter } from '../keys';
import { BOXES, N, chains, completes, edgeAt, empty, horizontal, legal, safe, takeable, type Choice, type Level } from './engine';

const LINE_MS = 420;
const STREAK_MS = 240;
/** While you watch: a line every so often, so you can see each one. */
const WATCH_MS = 900;
/** A chain this long usually decides the game. */
const LONG = 3;
const boxes = (n: number) => `${n} ${n === 1 ? 'box' : 'boxes'}`;

type Side = 'you' | 'bot';

export function mount(root: HTMLElement) {
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const $$ = <T extends Element = HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];
  const lineEls = $$<HTMLButtonElement>('[data-db-line]');
  const boxEls = $$('[data-db-box]');
  const status = $('[data-db-status]');
  const showChains = $<HTMLInputElement>('[data-db-chains]');
  const counts = { you: $('[data-db-count="you"]'), bot: $('[data-db-count="bot"]') };
  const bars = { you: $('[data-db-bar="you"]'), bot: $('[data-db-bar="bot"]') };

  let lines = empty();
  let score = { you: 0, bot: 0 };
  let turn: Side = 'you';
  let first: Side = 'bot';
  let level: Level = 'medium';
  let watching = false;
  let over = false;
  let request = 0;
  let timer = 0;
  let cursor = 0;
  let run = 0; // boxes taken this turn
  let gift: { side: Side; edge: number; length: number; number: number } | null = null;
  let drawn = 0;
  let news = '';

  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  let onChoice: ((c: Choice) => void) | null = null;
  worker.onmessage = (e) => e.data.id === request && onChoice?.(e.data.choice);

  function say(main: string, dim = '') {
    status.textContent = main;
    const span = document.createElement('span');
    span.className = 'font-normal text-on-surface-variant';
    span.textContent = dim ? ` ${dim}` : '';
    status.append(span);
  }
  /** What to call a side at the start of a sentence. */
  const named = (s: Side) => (watching ? (s === 'you' ? 'AI 1' : 'AI 2') : s === 'you' ? 'You' : 'The bot');
  const where = (e: number) => {
    const { x, y } = edgeAt(e);
    return horizontal(e) ? `Horizontal line, row ${y + 1}, column ${x + 1}` : `Vertical line, row ${y + 1}, column ${x + 1}`;
  };

  function render() {
    lineEls.forEach((el, e) => {
      const by = el.dataset.by;
      el.setAttribute('aria-label', `${where(e)}${by ? `, drawn by ${watching ? named(by as Side) : by === 'you' ? 'you' : 'the bot'}` : ''}`);
      el.setAttribute('aria-disabled', String(!!lines[e] || turn !== 'you' || over || watching));
      el.tabIndex = e === cursor ? 0 : -1;
    });
    root.toggleAttribute('data-mine', turn === 'you' && !over && !watching);
    for (const s of ['you', 'bot'] as const) {
      counts[s].textContent = String(score[s]);
      bars[s].style.width = `${(100 * score[s]) / BOXES}%`;
    }
    boxEls.forEach((b) => {
      delete b.dataset.chain;
      if (!b.dataset.owner) b.textContent = '';
    });
    if (showChains.checked && !over)
      for (const c of chains(lines))
        for (const b of c.boxes) {
          boxEls[b].dataset.chain = c.boxes.length >= LONG ? 'long' : 'short';
          boxEls[b].textContent = String(c.boxes.length);
        }
  }

  function draw(e: number) {
    const side = turn;
    const won = completes(lines, e);
    lines[e] = 1;
    drawn++;
    lineEls.forEach((el) => el.removeAttribute('data-last'));
    lineEls[e].dataset.by = side;
    lineEls[e].setAttribute('data-last', '');
    for (const b of won) boxEls[b].dataset.owner = side;
    score[side] += won.length;
    run += won.length;
    if (!won.length && !gift) {
      const length = takeable(lines);
      if (length >= LONG) gift = { side, edge: e, length, number: drawn };
    }
    if (!legal(lines).length) return end();
    if (!won.length) {
      news = side === 'bot' || watching ? (run ? `${named(side)} took ${boxes(run)}, then drew a line.` : `${named(side)} drew a line.`) : '';
      turn = side === 'you' ? 'bot' : 'you';
      run = 0;
    }
    render();
    if (watching) think(won.length ? STREAK_MS * 2 : WATCH_MS);
    else if (turn === 'bot') think(won.length ? STREAK_MS : LINE_MS);
    else if (won.length) say(`You took ${boxes(run)}.`, 'Go again.');
    else yourTurn();
  }

  function yourTurn() {
    const offer = takeable(lines);
    if (offer) say('Your move.', `${boxes(offer)} on offer.`);
    else if (!safe(lines).length) say('Your move.', 'No safe lines left, so give away as little as you can.');
    else say('Your move.', news || 'Draw a line between two dots.');
  }

  function think(pause: number) {
    const t0 = performance.now();
    if (watching && !run) say(`${named(turn)} to draw.`, news);
    else say(run ? `${named(turn)} took ${boxes(run)}.` : 'Thinking', run ? 'It goes again.' : '');
    onChoice = (c) => {
      timer = window.setTimeout(() => draw(c.edge), Math.max(0, pause - (performance.now() - t0)));
    };
    worker.postMessage({ id: ++request, lines, level });
  }

  function end() {
    over = true;
    render();
    const { you, bot } = score;
    const result = you === bot ? 'A draw.' : you > bot ? (watching ? 'AI 1 wins.' : 'You win.') : `${named('bot')} wins.`;
    if (!gift) return say(result, `${Math.max(you, bot)}–${Math.min(you, bot)}. Nobody opened a long chain.`);
    lineEls[gift.edge].setAttribute('data-gift', '');
    say(result, `${Math.max(you, bot)}–${Math.min(you, bot)}. ${named(gift.side)} opened the first long chain with line ${gift.number}, ringed. It was worth ${boxes(gift.length)}.`);
  }

  function newGame() {
    clearTimeout(timer);
    request++;
    lines = empty();
    score = { you: 0, bot: 0 };
    first = first === 'you' ? 'bot' : 'you';
    turn = first;
    over = false;
    run = drawn = 0;
    gift = null;
    news = '';
    lineEls.forEach((el) => {
      delete el.dataset.by;
      el.removeAttribute('data-last');
      el.removeAttribute('data-gift');
    });
    boxEls.forEach((b) => delete b.dataset.owner);
    render();
    if (watching) think(WATCH_MS);
    else if (turn === 'you') yourTurn();
    else think(LINE_MS);
  }

  lineEls.forEach((el, e) => {
    el.addEventListener('click', () => {
      cursor = e;
      if (turn === 'you' && !over && !watching && !lines[e]) draw(e);
    });
    el.addEventListener('keydown', (ev) => {
      const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[ev.key];
      if (!d) return;
      ev.preventDefault();
      // Lines sit in alternating rows, N across then N + 1 down, so up and down
      // step between the two kinds and left and right stay in the row.
      const { x, y } = edgeAt(e);
      const flat = horizontal(e);
      const row = Math.min(2 * N, Math.max(0, 2 * y + (flat ? 0 : 1) + d[1]));
      const wide = row % 2 === 0 ? N : N + 1;
      const col = Math.min(wide - 1, Math.max(0, x + d[0]));
      cursor = row % 2 === 0 ? (row / 2) * N + col : N * (N + 1) + ((row - 1) / 2) * (N + 1) + col;
      lineEls.forEach((q, i) => (q.tabIndex = i === cursor ? 0 : -1));
      lineEls[cursor].focus();
    });
  });
  showChains.addEventListener('change', render);
  arrowsEnter(root, () => lineEls[cursor]);
  gameBar(root, { onLevel: (l) => (level = l), onNew: newGame, onWatch: (on) => (watching = on) });
  newGame();
}

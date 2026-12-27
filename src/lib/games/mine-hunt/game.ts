// DOM wiring for "Mine hunt" (src/components/games/MineHunt.astro). The bot is only
// ever handed what is open on the board. In a two-player game the second player
// takes its place.
import { gameBar, startLevel } from '../bar';
import { arrowsEnter } from '../keys';
import { say } from '../stage';
import { HIDDEN, name } from '../minesweeper/engine';
import { G, WIN, deal, fresh, odds, pick, pickable, think } from './engine';

const BOT_MS = 750;
type Side = 'you' | 'bot';
const other = (s: Side): Side => (s === 'you' ? 'bot' : 'you');

export function mount(root: HTMLElement) {
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const $$ = <T extends Element = HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];
  const cells = $$<HTMLButtonElement>('[data-mh-cell]');
  const status = $('[data-mh-status]');
  const duoMode = $<HTMLInputElement>('[data-mh-duo]');
  const showOdds = $<HTMLInputElement>('[data-mh-odds]');
  const leftEl = $('[data-mh-left]');
  const each = (sel: string) => ({ you: $(`[data-mh-${sel}="you"]`), bot: $(`[data-mh-${sel}="bot"]`) });
  const names = each('name');
  const counts = each('count');
  const bars = each('bar');

  let mines = deal();
  let s = fresh();
  let by: (Side | undefined)[] = [];
  let score = { you: 0, bot: 0 };
  let turn: Side = 'you';
  let first: Side = 'bot';
  let level = startLevel(root);
  let duo = false;
  let over = false;
  let last = -1;
  let run = 0; // mines found this turn
  let cursor = Math.floor(G.cells / 2) + G.w / 2;
  let timer = 0;

  const who = (side: Side) => (duo ? (side === 'you' ? 'Player 1' : 'Player 2') : side === 'you' ? 'You' : 'The bot');
  const yours = () => !over && (duo || turn === 'you');
  const found = (n: number) => `${n} ${n === 1 ? 'mine' : 'mines'}`;

  function render() {
    const p = showOdds.checked && !over ? odds(s).mine : null;
    cells.forEach((el, c) => {
      const v = s.seen[c];
      const owner = by[c];
      const missed = over && !owner && mines[c];
      const pct = p && pickable(s, c) ? Math.round(p[c] * 100) : -1;
      el.dataset.state = v !== HIDDEN ? 'open' : owner ? 'found' : missed ? 'missed' : 'hidden';
      el.dataset.n = String(Math.max(0, v));
      if (owner) el.dataset.by = owner;
      else delete el.dataset.by;
      el.textContent = v > 0 ? String(v) : pct >= 0 ? String(pct) : '';
      el.toggleAttribute('data-odds', pct >= 0);
      el.style.setProperty('--odds', `${Math.max(0, pct)}%`);
      el.toggleAttribute('data-last', c === last);
      el.setAttribute('aria-disabled', String(!yours() || !pickable(s, c)));
      el.tabIndex = c === cursor ? 0 : -1;
      const what = v === 0 ? 'clear' : v > 0 ? v : owner ? `mine, found by ${who(owner).toLowerCase()}` : missed ? 'mine' : pct >= 0 ? `hidden, ${pct}% mine` : 'hidden';
      el.setAttribute('aria-label', `${name(G, c)}, ${what}`);
    });
    for (const side of ['you', 'bot'] as const) {
      counts[side].textContent = String(score[side]);
      bars[side].style.width = `${(100 * score[side]) / G.mines}%`;
      names[side].textContent = side === 'bot' && !duo ? 'Bot' : who(side);
    }
    leftEl.textContent = String(G.mines - score.you - score.bot);
    root.dataset.turn = over ? '' : turn;
  }

  function play(c: number) {
    if (!pickable(s, c)) return;
    const side = turn;
    last = c;
    if (pick(mines, s, c)) {
      by[c] = side;
      score[side]++;
      run++;
      if (score[side] === WIN) return end();
      render();
      if (yours()) say(status, `${duo ? `${who(side)} found` : 'You found'} ${found(run)}.`, 'Go again.');
    } else {
      const news = side === 'bot' && !duo ? `The bot ${run ? `found ${found(run)}, then missed` : 'missed'}.` : run ? '' : 'No mine there.';
      turn = other(side);
      run = 0;
      render();
      if (yours()) say(status, duo ? `${who(turn)} to pick.` : 'Your pick.', news);
    }
    if (!yours()) botTurn();
  }

  function botTurn() {
    say(status, run ? `The bot found ${found(run)}.` : "The bot's pick.", run ? 'It goes again.' : '');
    timer = window.setTimeout(() => play(think(s, level)), BOT_MS);
  }

  function end() {
    over = true;
    render();
    const result = `${WIN}–${score[other(turn)]}.`;
    say(status, `${who(turn)} ${turn === 'you' && !duo ? 'win' : 'wins'}.`, `${result} ${G.mines - score.you - score.bot ? 'The mines nobody found are marked.' : 'Every mine was found.'}`);
  }

  function newGame() {
    clearTimeout(timer);
    mines = deal();
    s = fresh();
    by = [];
    score = { you: 0, bot: 0 };
    duo = duoMode.checked;
    bar.lock(duo);
    first = other(first);
    turn = first;
    over = false;
    last = -1;
    run = 0;
    render();
    if (yours()) say(status, duo ? `${who(turn)} starts.` : 'Your pick.', `Find a mine and go again. First to ${WIN} wins.`);
    else botTurn();
  }

  cells.forEach((el, c) => {
    el.addEventListener('click', () => {
      cursor = c;
      if (yours()) play(c);
    });
    el.addEventListener('keydown', (e) => {
      const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
      if (!d) return;
      e.preventDefault();
      cursor = Math.min(G.w - 1, Math.max(0, (c % G.w) + d[0])) + G.w * Math.min(G.h - 1, Math.max(0, Math.floor(c / G.w) + d[1]));
      cells.forEach((q, i) => (q.tabIndex = i === cursor ? 0 : -1));
      cells[cursor].focus();
    });
  });
  showOdds.addEventListener('change', render);
  duoMode.addEventListener('change', () => {
    first = 'bot'; // so player 1, or you, starts
    newGame();
  });
  // A switch flipped with the mouse gives the keyboard back to the board.
  [duoMode, showOdds].forEach((el) => el.addEventListener('change', () => el.matches(':focus-visible') || el.blur()));
  arrowsEnter(root, () => cells[cursor]);
  const bar = gameBar(root, { onLevel: (l) => (level = l), onNew: newGame });
  newGame();
}

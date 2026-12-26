// DOM wiring for "2048 race" (src/components/games/Race2048.astro). The bot makes
// one move for each of yours, so nobody is racing its clock.
import { pageKeys, reducedMotion, say } from '../stage';
import { DIRS, MOVES, canMove, slide, spawn, start, type Board, type Choice, type Dir, type Level } from './engine';

const SLIDE_MS = 110;
/** Pace of the bot's leftover moves once you are stuck. */
const ALONE_MS = 60;
const fmt = (n: number) => n.toLocaleString('en-US');

/** One board on the page: tiles are elements that slide, then merge. */
function view(host: HTMLElement) {
  let tiles = new Map<number, HTMLElement>();
  let settle: (() => void) | null = null;
  let timer = 0;
  const put = (el: HTMLElement, c: number) => {
    el.style.setProperty('--x', String(c % 4));
    el.style.setProperty('--y', String(c >> 2));
  };
  const make = (c: number, v: number, how: string) => {
    const el = document.createElement('span');
    el.className = 'tr-tile';
    el.dataset.v = String(Math.min(v, 9));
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
    reset(b: Board) {
      settle = null;
      clearTimeout(timer);
      host.replaceChildren();
      tiles = new Map();
      b.forEach((v, c) => v && make(c, v, 'new'));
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
  const $$ = <T extends Element = HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];
  const status = $('[data-tr-status]');
  const rates = $$('[data-tr-rate]');
  const pad = $('[data-tr-pad]');
  const levelBtns = $$<HTMLButtonElement>('[data-tr-level]');
  const leftEl = $('[data-tr-left]');
  const mk = (who: 'you' | 'bot') => ({ board: start(0), score: 0, moves: 0, stuck: false, view: view($(`[data-tr-tiles="${who}"]`)), scoreEl: $(`[data-tr-score="${who}"]`), host: $(`[data-tr-board="${who}"]`) });
  const you = mk('you');
  const bot = mk('bot');
  let seed = 0;
  let level: Level = 'medium';
  let over = false;
  let request = 0;
  let lead = 0;
  let thinking = false;
  let timer = 0;

  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    if (e.data.id !== request) return;
    thinking = false;
    const c = e.data.choice as Choice | null;
    if (!c) bot.stuck = true;
    else {
      rates.forEach((el, d) => {
        el.style.setProperty('--rate', String(c.rate[d] ?? 0));
        el.toggleAttribute('data-best', d === c.dir);
      });
      play(bot, c.dir);
    }
    next();
  };

  function play(s: typeof you, dir: Dir): boolean {
    const m = slide(s.board, dir);
    if (!m) return false;
    s.board = m.board;
    s.score += m.gained;
    // Tiles 0 and 1 were on the board at the start.
    const fresh = spawn(s.board, seed, s.moves + 2);
    s.moves++;
    s.view.move(m.steps, s.board, fresh);
    s.stuck = !canMove(s.board);
    show(s);
    return true;
  }
  function show(s: typeof you) {
    s.scoreEl.textContent = fmt(s.score);
    leftEl.textContent = String(MOVES - you.moves);
    const top = 2 ** Math.max(...s.board);
    s.host.setAttribute('aria-label', `${s === you ? 'Your' : "The bot's"} board. Highest tile ${top}. ${[0, 1, 2, 3].map((y) => [...s.board.slice(y * 4, y * 4 + 4)].map((v) => (v ? 2 ** v : 'empty')).join(' ')).join('; ')}`);
  }

  const done = (s: typeof you) => s.stuck || s.moves >= MOVES;
  /** Keep the bot level with you, or let it finish alone if you are out. */
  function next() {
    if (over) return;
    if (done(you) && done(bot)) return end();
    const ahead = Math.sign(you.score - bot.score);
    // Only when the lead changes hands, so a screen reader isn't read every move.
    if (!done(you) && (bot.moves === you.moves || bot.stuck) && ahead !== lead) {
      lead = ahead;
      say(status, ahead > 0 ? "You're ahead." : ahead < 0 ? 'The bot is ahead.' : 'Level.', bot.stuck ? "It's stuck, so its score stands." : 'You both get the same tiles.');
    }
    if (you.stuck && !done(bot)) say(status, 'You have no moves left.', 'The bot plays out the rest of its own.');
    if (thinking || done(bot) || (bot.moves >= you.moves && !done(you))) return;
    thinking = true;
    const id = ++request;
    const ask = () => worker.postMessage({ id, board: bot.board, level });
    if (done(you)) timer = window.setTimeout(ask, ALONE_MS);
    else ask();
  }
  function move(dir: Dir) {
    if (over || done(you)) return;
    if (!play(you, dir)) return say(status, `Nothing moves ${DIRS[dir]}.`, 'Try another direction.');
    next();
  }

  function end() {
    over = true;
    const gap = you.score - bot.score;
    const tops = `Highest tiles: yours ${2 ** Math.max(...you.board)}, its ${2 ** Math.max(...bot.board)}.`;
    say(status, gap > 0 ? `You win by ${fmt(gap)}.` : gap < 0 ? `The bot wins by ${fmt(-gap)}.` : 'A draw.', tops);
  }

  function newGame() {
    clearTimeout(timer);
    request++;
    thinking = over = false;
    lead = 0;
    seed = Math.floor(Math.random() * 2 ** 32);
    for (const s of [you, bot]) {
      s.board = start(seed);
      s.score = s.moves = 0;
      s.stuck = false;
      s.view.reset(s.board);
      show(s);
    }
    rates.forEach((el) => {
      el.style.setProperty('--rate', '0');
      el.removeAttribute('data-best');
    });
    say(status, 'Your move.', 'Swipe, or use the arrow keys. The bot moves when you do.');
  }

  const KEYS: Record<string, Dir> = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3, w: 0, d: 1, s: 2, a: 3 };
  pageKeys(root, (e) => {
    const dir = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (dir === undefined) return false;
    move(dir);
    return true;
  });
  let from: [number, number] | null = null;
  pad.addEventListener('pointerdown', (e) => {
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
  levelBtns.forEach((b) =>
    b.addEventListener('click', () => {
      levelBtns.forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
      level = b.dataset.trLevel as Level;
    }),
  );
  $('[data-tr-new]').addEventListener('click', newGame);
  newGame();
}

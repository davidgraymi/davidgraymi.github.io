// DOM wiring for "Hidden fleet" (src/components/games/HiddenFleet.astro). The bot
// is told only what its shots showed: `theirs.seen` and which of your ships sank.
import { CELLS, FLEET, N, SUNK, UNKNOWN, aim, fire, randomFleet, ship, type Belief, type Level, type Ship } from './engine';

const BOT_MS = 750;
const name = (c: number) => 'abcdefgh'[c % N] + (Math.floor(c / N) + 1);
type Phase = 'setup' | 'you' | 'bot' | 'over';
type Side = { fleet: Ship[]; seen: Uint8Array; shots: number };

export function mount(root: HTMLElement) {
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const $$ = <T extends Element = HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];
  const theirCells = $$<HTMLButtonElement>('[data-hf-target]');
  const myCells = $$('[data-hf-cell]');
  const myShips = $$<HTMLButtonElement>('[data-hf-ship="you"]');
  const theirShips = $$('[data-hf-ship="bot"]');
  const pips = { you: $$('[data-hf-pip="you"]'), bot: $$('[data-hf-pip="bot"]') };
  const home = $('[data-hf-home]');
  const status = $('[data-hf-status]');
  const odds = $<HTMLInputElement>('[data-hf-odds]');
  const count = $('[data-hf-count]');
  const levelBtns = $$<HTMLButtonElement>('[data-hf-level]');

  let phase: Phase = 'setup';
  let level: Level = 'medium';
  let mine: Side;
  let theirs: Side;
  let cursor = 27;
  let timer = 0;
  let last = { you: -1, bot: -1 };
  let request = 0;
  let known: Belief | null = null;
  let waiting: (() => void) | null = null;

  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    if (e.data.id !== request) return;
    known = e.data.belief as Belief;
    render();
    waiting?.();
    waiting = null;
  };
  const afloat = (s: Side) => s.fleet.filter((f) => f.some((c) => s.seen[c] !== SUNK));
  /** Recount from the bot's side: its shots, and the lengths it hasn't sunk. */
  function recount() {
    known = null;
    worker.postMessage({ id: ++request, seen: mine.seen, afloat: afloat(mine).map((f) => f.length) });
  }

  function say(main: string, dim = '') {
    status.textContent = main;
    const span = document.createElement('span');
    span.className = 'font-normal text-on-surface-variant';
    span.textContent = dim ? ` ${dim}` : '';
    status.append(span);
  }

  function lay(el: HTMLElement, s: Ship) {
    const down = s[1] - s[0] === N;
    el.style.gridColumn = `${(s[0] % N) + 1} / span ${down ? 1 : s.length}`;
    el.style.gridRow = `${Math.floor(s[0] / N) + 1} / span ${down ? s.length : 1}`;
  }

  function render() {
    root.dataset.phase = phase;
    const said = ['', 'miss', 'hit', 'sunk'];
    theirCells.forEach((el, c) => {
      el.dataset.seen = said[theirs.seen[c]];
      el.toggleAttribute('data-last', c === last.you);
      el.tabIndex = c === cursor ? 0 : -1;
      el.setAttribute('aria-label', `${name(c)}${theirs.seen[c] ? `, ${said[theirs.seen[c]]}` : ''}`);
      el.setAttribute('aria-disabled', String(phase !== 'you' || theirs.seen[c] !== UNKNOWN));
    });
    const top = known ? Math.max(...known.chance.map((p, c) => (mine.seen[c] === UNKNOWN ? p : 0))) : 0;
    myCells.forEach((el, c) => {
      el.dataset.seen = said[mine.seen[c]];
      el.toggleAttribute('data-last', c === last.bot);
      const on = odds.checked && phase !== 'setup' && phase !== 'over' && known && top && mine.seen[c] === UNKNOWN;
      el.style.setProperty('--heat', on ? String(Math.round(85 * (known!.chance[c] / top) ** 1.4)) + '%' : '0%');
    });
    mine.fleet.forEach((f, i) => {
      lay(myShips[i], f);
      const down = f[1] - f[0] === N;
      myShips[i].tabIndex = phase === 'setup' ? 0 : -1;
      myShips[i].setAttribute('aria-label', `Ship of ${f.length}, ${name(f[0])} ${down ? 'down' : 'across'}`);
      const sunk = f.every((c) => mine.seen[c] === SUNK);
      myShips[i].toggleAttribute('data-sunk', sunk);
      pips.you[i].toggleAttribute('data-sunk', sunk);
    });
    theirs.fleet.forEach((f, i) => {
      const sunk = f.every((c) => theirs.seen[c] === SUNK);
      const show = sunk || phase === 'over';
      // Nothing about a hidden ship reaches the page until it sinks.
      if (show) lay(theirShips[i], f);
      theirShips[i].hidden = !show;
      theirShips[i].toggleAttribute('data-sunk', sunk);
      pips.bot[i].toggleAttribute('data-sunk', sunk);
    });
    count.textContent = known && phase !== 'setup' && phase !== 'over' ? `${known.layouts.toLocaleString('en-US')} ${known.layouts === 1 ? 'layout fits' : 'layouts fit'} what it has seen` : '4 ships each, sizes 4, 3, 3 and 2';
  }

  // ---- placing ships ----
  const fits = (i: number, s: Ship | null): s is Ship => !!s && mine.fleet.every((f, j) => i === j || !f.some((c) => s.includes(c)));
  function move(i: number, s: Ship | null) {
    if (!fits(i, s)) return false;
    mine.fleet[i] = s;
    render();
    return true;
  }
  function turn(i: number) {
    const f = mine.fleet[i];
    const down = f[1] - f[0] === N;
    // Turn about its first square, or the nearest place it can.
    const spots = Array.from({ length: CELLS }, (_, c) => c).sort((a, b) => Math.hypot((a % N) - (f[0] % N), Math.floor(a / N) - Math.floor(f[0] / N)) - Math.hypot((b % N) - (f[0] % N), Math.floor(b / N) - Math.floor(f[0] / N)));
    for (const c of spots) if (move(i, ship(f.length, c % N, Math.floor(c / N), !down))) return;
  }
  myShips.forEach((el, i) => {
    let from: { x: number; y: number; moved: boolean } | null = null;
    const pitch = () => home.clientWidth / N;
    el.addEventListener('pointerdown', (e) => {
      if (phase !== 'setup' || e.button) return;
      from = { x: e.clientX, y: e.clientY, moved: false };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!from) return;
      const dx = e.clientX - from.x;
      const dy = e.clientY - from.y;
      if (Math.hypot(dx, dy) > 6) from.moved = true;
      if (from.moved) {
        el.dataset.drag = '';
        el.style.translate = `${dx}px ${dy}px`;
      }
    });
    const drop = (e: PointerEvent) => {
      if (!from) return;
      const { x, y, moved } = from;
      el.style.translate = '';
      delete el.dataset.drag;
      from = null;
      if (!moved || e.type === 'pointercancel') return;
      const f = mine.fleet[i];
      const s = ship(f.length, (f[0] % N) + Math.round((e.clientX - x) / pitch()), Math.floor(f[0] / N) + Math.round((e.clientY - y) / pitch()), f[1] - f[0] === N);
      if (move(i, s)) setup();
      else say("It doesn't fit there.", 'Ships stay on the board and never overlap.');
      dragged = true;
      setTimeout(() => (dragged = false));
    };
    let dragged = false;
    el.addEventListener('pointerup', drop);
    el.addEventListener('pointercancel', drop);
    el.addEventListener('click', () => {
      if (phase === 'setup' && !dragged) turn(i);
    });
    el.addEventListener('keydown', (e) => {
      const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
      if (!d || phase !== 'setup') return;
      e.preventDefault();
      const f = mine.fleet[i];
      const down = f[1] - f[0] === N;
      // Step over other ships to the next place it fits.
      for (let k = 1; k < N; k++) if (move(i, ship(f.length, (f[0] % N) + d[0] * k, Math.floor(f[0] / N) + d[1] * k, down))) return;
    });
  });

  // ---- playing ----
  function shoot(c: number) {
    if (phase !== 'you' || theirs.seen[c] !== UNKNOWN) return;
    const { hit, sunk } = fire(theirs.fleet, theirs.seen, c);
    theirs.shots++;
    last.you = c;
    if (!afloat(theirs).length) return end('you');
    phase = 'bot';
    render();
    say(sunk ? `You sank its ${sunk.length}.` : hit ? 'A hit.' : 'A miss.', 'Its turn.');
    const t0 = performance.now();
    const go = () => (timer = window.setTimeout(answer, Math.max(0, BOT_MS - (performance.now() - t0))));
    if (known) go();
    else waiting = go;
  }

  function answer() {
    const c = aim(mine.seen, known!, level);
    const chance = known!.chance[c];
    const { hit, sunk } = fire(mine.fleet, mine.seen, c);
    mine.shots++;
    last.bot = c;
    if (!afloat(mine).length) return end('bot');
    phase = 'you';
    recount();
    render();
    say('Your shot.', sunk ? `It sank your ${sunk.length} at ${name(c)}.` : `It ${hit ? 'hit' : 'missed'} at ${name(c)}, ${Math.round(100 * chance)}% by the count.`);
  }

  function end(winner: 'you' | 'bot') {
    phase = 'over';
    render();
    if (winner === 'you') say('You win.', `You found its fleet in ${theirs.shots} shots.`);
    else say('The bot wins.', `It found your fleet in ${mine.shots} shots. Outlined ships got away.`);
  }

  const setup = () => say('Place your fleet.', 'Drag a ship to move it. Tap it to turn it.');
  function newGame() {
    clearTimeout(timer);
    waiting = null;
    phase = 'setup';
    mine = { fleet: randomFleet(), seen: new Uint8Array(CELLS), shots: 0 };
    theirs = { fleet: randomFleet(), seen: new Uint8Array(CELLS), shots: 0 };
    last = { you: -1, bot: -1 };
    recount();
    render();
    setup();
  }

  theirCells.forEach((el, c) => {
    el.addEventListener('click', () => {
      cursor = c;
      shoot(c);
    });
    el.addEventListener('keydown', (e) => {
      const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
      if (!d) return;
      e.preventDefault();
      cursor = Math.min(N - 1, Math.max(0, (c % N) + d[0])) + N * Math.min(N - 1, Math.max(0, Math.floor(c / N) + d[1]));
      theirCells.forEach((q, i) => (q.tabIndex = i === cursor ? 0 : -1));
      theirCells[cursor].focus();
    });
  });
  $('[data-hf-shuffle]').addEventListener('click', () => {
    mine.fleet = randomFleet();
    render();
    setup();
  });
  $('[data-hf-start]').addEventListener('click', () => {
    phase = 'you';
    render();
    say('Your shot.', 'Pick a square in its water.');
    theirCells[cursor].focus({ preventScroll: true });
  });
  odds.addEventListener('change', render);
  levelBtns.forEach((b) =>
    b.addEventListener('click', () => {
      levelBtns.forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
      level = b.dataset.hfLevel as Level;
    }),
  );
  $('[data-hf-new]').addEventListener('click', newGame);
  newGame();
  $<HTMLButtonElement>('[data-hf-start]').disabled = false;
}

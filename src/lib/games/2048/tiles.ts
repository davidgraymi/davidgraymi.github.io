// Tiles on a 2048 board, for the games that have one. Styles are in src/styles/tiles.css.
import { reducedMotion } from '../stage';
import type { Board } from './engine';

const SLIDE_MS = 110;

/** The board on the page: tiles are elements that slide, then merge. */
export function view(host: HTMLElement) {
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
    /** Put down one tile on its own. */
    drop(c: number, v: number) {
      finish();
      make(c, v, 'new');
    },
  };
}

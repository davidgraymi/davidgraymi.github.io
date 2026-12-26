// Plumbing the canvas games share: theme colors, crisp sizing and a frame loop.
// Keys are in ./keys.ts and the difficulty bar in ./bar.ts.

/** Color roles a canvas needs, read from the design tokens so both themes work. */
const ROLES = {
  bg: '--md-sys-color-surface-container-lowest',
  cell: '--md-sys-color-surface',
  raised: '--md-sys-color-surface-container-high',
  you: '--md-sys-color-on-surface',
  bot: '--md-sys-color-primary',
  dim: '--md-sys-color-on-surface-variant',
  line: '--md-sys-color-outline-variant',
  good: '--md-sys-color-secondary',
  bad: '--md-sys-color-error',
} as const;
export type Palette = Record<keyof typeof ROLES, string>;

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Keeps `canvas` sized to its box and redraws it on resizes and theme changes.
 * `draw` gets a context scaled so the canvas is `units` wide.
 */
export function stage(canvas: HTMLCanvasElement, units: number, draw: (ctx: CanvasRenderingContext2D, c: Palette) => void) {
  const ctx = canvas.getContext('2d')!;
  let colors: Palette;
  const readColors = () => {
    // Tokens use light-dark(), which only resolves on a real property.
    const probe = document.createElement('span');
    probe.hidden = true;
    canvas.after(probe);
    colors = Object.fromEntries(
      Object.entries(ROLES).map(([k, v]) => {
        probe.style.color = `var(${v})`;
        return [k, getComputedStyle(probe).color];
      }),
    ) as Palette;
    probe.remove();
  };
  const redraw = () => {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.setTransform(w / units, 0, 0, w / units, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, units, (units * h) / w);
    draw(ctx, colors);
    ctx.globalAlpha = 1;
  };
  const repaint = () => {
    readColors();
    redraw();
  };
  readColors();
  new MutationObserver(repaint).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', repaint);
  new ResizeObserver(redraw).observe(canvas);
  return { redraw };
}

/** A frame loop. `tick` gets milliseconds since the last frame, capped after a stall. */
export function loop(tick: (dt: number) => void) {
  let raf = 0;
  let last = 0;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(100, now - last);
    last = now;
    tick(dt);
  };
  return {
    start() {
      cancelAnimationFrame(raf);
      last = performance.now();
      raf = requestAnimationFrame(frame);
    },
    stop() {
      cancelAnimationFrame(raf);
      raf = 0;
    },
  };
}

/** Status line: a plain sentence, then a quieter one. */
export function say(el: HTMLElement, main: string, dim = '') {
  el.textContent = main;
  if (!dim) return;
  const span = document.createElement('span');
  span.className = 'font-normal text-on-surface-variant';
  span.textContent = ` ${dim}`;
  el.append(span);
}

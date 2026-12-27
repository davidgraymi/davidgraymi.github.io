// Keyboard handling the games share, so the same key does the same thing in each.

/** The full-screen player, where nothing else on the page wants the keyboard. */
export const inPlayer = () => document.documentElement.classList.contains('play-shell');

/** Fields that take typing. A switch doesn't. */
export const FIELDS = 'input:not([type="checkbox"]), textarea, select, [contenteditable]';

/** Whether a key press is aimed at a field, an open dialog or a focused button instead of the game. */
function spokenFor(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  if (e.metaKey || e.ctrlKey || e.altKey || t.closest(FIELDS) || document.querySelector('dialog[open]')) return true;
  // Space and Enter belong to whichever button or switch has focus.
  return (e.key === ' ' || e.key === 'Enter') && !!t.closest('button, a, input, summary');
}

/** Listen for keys anywhere on the page while `root` is on screen and nothing else wants them. */
export function pageKeys(root: HTMLElement, onDown: (e: KeyboardEvent) => boolean | void, onUp?: (e: KeyboardEvent) => void) {
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || spokenFor(e)) return;
    const rect = root.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > innerHeight) return;
    if (onDown(e)) e.preventDefault();
  });
  if (onUp) document.addEventListener('keyup', onUp);
}

/** Like `pageKeys`, but inside an article only while focus is in the game, so reading isn't playing. */
export function gameKeys(root: HTMLElement, onDown: (e: KeyboardEvent) => boolean | void, onUp?: (e: KeyboardEvent) => void) {
  pageKeys(root, (e) => (inPlayer() || root.contains(e.target as Node) ? onDown(e) : false), onUp);
}

/**
 * The keys every real-time game shares. Playing: Space, P or Esc pauses.
 * Otherwise: Space, Enter or P starts or resumes. True if the key was one of them.
 */
export function flowKey(e: KeyboardEvent, playing: boolean, go: () => void, pause: () => void): boolean {
  const k = e.key.toLowerCase();
  if (!(playing ? [' ', 'p', 'escape'] : [' ', 'p', 'enter']).includes(k)) return false;
  if (!e.repeat) (playing ? pause : go)();
  return true;
}

/** Sent by the player when something covers the game, like the How to play sheet. */
const COVERED = 'play:covered';
export const coverGame = () => document.dispatchEvent(new Event(COVERED));

/** Pause a real-time game when the player looks away: another tab, another window, or a sheet on top. */
export function whenAway(pause: () => void) {
  addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => document.hidden && pause());
  document.addEventListener(COVERED, pause);
}

/**
 * Boards built from buttons move with the arrow keys once a square has focus.
 * In the player, the first arrow press takes you there, with no Tab needed.
 */
export function arrowsEnter(root: HTMLElement, square: () => HTMLElement | null | undefined) {
  if (!inPlayer()) return;
  pageKeys(root, (e) => {
    if (!e.key.startsWith('Arrow') || (e.target as HTMLElement).closest('input')) return;
    const el = square();
    el?.focus({ preventScroll: true });
    return !!el;
  });
}

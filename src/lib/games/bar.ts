// The behavior behind GameBar.astro, the same in every game: pick a level,
// start over. In the full-screen player, N starts a new game too.
import { inPlayer, pageKeys } from './keys';

export const LEVELS = [
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'hard', label: 'Hard' },
] as const;
export type Level = (typeof LEVELS)[number]['id'];

interface Options {
  /** Called with the new level, before `onNew`: a new level means a new game. */
  onLevel: (level: Level) => void;
  onNew?: () => void;
  /** `onLevel` puts up that level's own game (2048 keeps one per size), so don't start another. */
  keepsGames?: boolean;
  /** Leave N alone, for games that use the letter themselves. */
  ownsN?: boolean;
}

/** The level the page was built with: Medium, unless the component asked for another. */
export const startLevel = (root: HTMLElement) =>
  (root.querySelector<HTMLElement>('[data-game-level][aria-pressed="true"]')?.dataset.gameLevel ?? 'medium') as Level;

/** Wire up the bar. `set` changes the level without calling `onLevel`. */
export function gameBar(root: HTMLElement, { onLevel, onNew, keepsGames, ownsN }: Options) {
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('[data-game-level]')];
  let level = startLevel(root);
  const set = (next: Level) => {
    level = next;
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.gameLevel === next)));
  };
  buttons.forEach((b) =>
    b.addEventListener('click', () => {
      const next = b.dataset.gameLevel as Level;
      if (next === level) return;
      set(next);
      onLevel(next);
      if (!keepsGames) onNew?.();
    }),
  );
  // After a mouse or finger press, hand the keyboard back to the game. Otherwise
  // Space and Enter would press this button again instead of playing.
  root.querySelectorAll<HTMLElement>('[data-game-level], [data-game-new]').forEach((b) =>
    b.addEventListener('click', (e) => {
      if (e.detail > 0 && inPlayer()) b.blur();
    }),
  );
  if (onNew) {
    const button = root.querySelector<HTMLElement>('[data-game-new]');
    button?.addEventListener('click', onNew);
    if (!ownsN && inPlayer()) {
      if (button) button.title = 'New game (N)';
      button?.setAttribute('aria-keyshortcuts', 'N');
      pageKeys(root, (e) => {
        if (e.key.toLowerCase() !== 'n') return;
        if (!e.repeat) onNew();
        return true;
      });
    }
  }
  return {
    set,
    lock: (on: boolean) => buttons.forEach((b) => (b.disabled = on)),
  };
}

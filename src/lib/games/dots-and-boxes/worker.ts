// Chooses the bot's lines off the main thread.
import { choose, type Level, type Lines } from './engine';

self.onmessage = (e: MessageEvent<{ id: number; lines: Lines; level: Level }>) => {
  const { id, lines, level } = e.data;
  (self as unknown as Worker).postMessage({ id, choice: choose(lines, level) });
};

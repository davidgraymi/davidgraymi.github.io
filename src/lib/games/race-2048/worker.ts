// Chooses the bot's moves off the main thread. It is sent its own board and
// nothing about the tiles to come.
import { choose, type Board, type Level } from './engine';

self.onmessage = (e: MessageEvent<{ id: number; board: Board; level: Level }>) => {
  const { id, board, level } = e.data;
  (self as unknown as Worker).postMessage({ id, choice: choose(board, level) });
};

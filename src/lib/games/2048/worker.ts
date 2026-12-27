// Works out hints off the main thread. It is sent the board and nothing about the
// tiles to come.
import { choose, type Board } from './engine';

self.onmessage = (e: MessageEvent<{ id: number; board: Board }>) => {
  const { id, board } = e.data;
  (self as unknown as Worker).postMessage({ id, choice: choose(board) });
};

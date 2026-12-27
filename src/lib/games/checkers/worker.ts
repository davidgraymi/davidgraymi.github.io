// Searches off the main thread, so the board never stutters while it thinks.
import { search, type Board, type Player } from './engine';
import weights from './weights.json';

self.onmessage = (e: MessageEvent<{ id: number; board: Board; player: Player; depth: number; ms: number; seen: string[]; loose: number }>) => {
  const { id, board, player, depth, ms, seen, loose } = e.data;
  (self as unknown as Worker).postMessage({ id, result: search(weights.w, board, player, { depth, ms, seen, loose }) });
};

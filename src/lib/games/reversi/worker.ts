// Loads the pattern weights and searches off the main thread.
import { PARAMS, search, type Board, type Player } from './engine';

type In =
  | { type: 'load'; url: string }
  | { type: 'search'; id: number; board: Board; player: Player; depth: number; endgame: number; ms: number; loose?: number };

let weights: Float32Array | null = null;
const post = (m: unknown) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (e: MessageEvent<In>) => {
  const m = e.data;
  if (m.type === 'load') {
    try {
      const res = await fetch(m.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      if (buf.byteLength !== PARAMS + 4) throw new Error('unexpected size');
      const scale = new DataView(buf).getFloat32(0, true);
      weights = Float32Array.from(new Int8Array(buf, 4), (x) => x * scale);
      post({ type: 'ready' });
    } catch {
      post({ type: 'error' });
    }
  } else if (weights) {
    post({ type: 'result', id: m.id, result: search(weights, m.board, m.player, m) });
  }
};

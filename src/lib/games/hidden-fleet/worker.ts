// Counts layouts off the main thread. It is sent only what the bot has seen.
import { belief, type Seen } from './engine';

self.onmessage = (e: MessageEvent<{ id: number; seen: Seen; afloat: number[] }>) => {
  const { id, seen, afloat } = e.data;
  (self as unknown as Worker).postMessage({ id, belief: belief(seen, afloat) });
};

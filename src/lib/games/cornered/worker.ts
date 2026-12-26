// Plans the pursuers' routes off the main thread, once for every step they take.
import { plan, type Walls } from './engine';

self.onmessage = (e: MessageEvent<{ id: number; walls: Walls; from: number[]; you: number; slower: number }>) => {
  const { id, walls, from, you, slower } = e.data;
  (self as unknown as Worker).postMessage({ id, from, order: plan(walls, from, you, slower) });
};

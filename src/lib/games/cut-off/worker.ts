// Decides the bot's turns off the main thread, one tick ahead. With `both`, yours too.
import { choose, swap, type Limits, type State } from './engine';

self.onmessage = (e: MessageEvent<{ id: number; state: State; limits: Limits; both: boolean }>) => {
  const { id, state, limits, both } = e.data;
  (self as unknown as Worker).postMessage({ id, dir: choose(state, limits), yours: both ? choose(swap(state), limits) : null });
};

// Decides the bot's turns off the main thread, one tick ahead.
import { choose, type Limits, type State } from './engine';

self.onmessage = (e: MessageEvent<{ id: number; state: State; limits: Limits }>) => {
  const { id, state, limits } = e.data;
  (self as unknown as Worker).postMessage({ id, dir: choose(state, limits) });
};

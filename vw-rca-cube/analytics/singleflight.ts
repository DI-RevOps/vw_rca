/**
 * Single-flight: concurrent calls with the same key share one run of `fn`.
 *
 * Why: on a cold cache, N users opening the same page sent N identical Cube queries (each 40-60 s). Now the first call
 * runs and the others wait for its result. The entry is dropped as soon as the run settles, so nothing is cached here
 * (the drill cache does that); only work that is in flight at the same moment is shared.
 */
const running = new Map<string, Promise<unknown>>();
let shared = 0;

export function singleFlight<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const hit = running.get(key);
  if (hit) {
    shared += 1;
    return hit as Promise<T>;
  }
  const p = fn().finally(() => {
    if (running.get(key) === p) running.delete(key);
  });
  running.set(key, p);
  return p;
}

/** How many calls were answered by a run already in flight (for /health and the load test). */
export const singleFlightShared = () => shared;

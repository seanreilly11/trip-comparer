import { useCallback, useEffect, useRef } from 'react';

/**
 * Per-key debounce for autosave (spec §10, ~500–800ms). Calling `run(key, fn)`
 * resets that key's timer, so rapid edits to the same field collapse into one
 * write while different fields (keys) stay independent. `flush` fires any
 * pending timers immediately — used on blur so a value can't be lost to a
 * refresh inside the debounce window.
 */
export function useDebouncedActions(delay = 600) {
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const pending = useRef<Map<string, () => void>>(new Map());

  const run = useCallback(
    (key: string, fn: () => void) => {
      const existing = timers.current.get(key);
      if (existing) clearTimeout(existing);
      pending.current.set(key, fn);
      timers.current.set(
        key,
        setTimeout(() => {
          timers.current.delete(key);
          pending.current.delete(key);
          fn();
        }, delay),
      );
    },
    [delay],
  );

  const flush = useCallback((key?: string) => {
    const keys = key ? [key] : Array.from(timers.current.keys());
    for (const k of keys) {
      const timer = timers.current.get(k);
      if (timer) clearTimeout(timer);
      timers.current.delete(k);
      const fn = pending.current.get(k);
      pending.current.delete(k);
      if (fn) fn();
    }
  }, []);

  useEffect(() => {
    const timersSnapshot = timers.current;
    return () => {
      for (const timer of timersSnapshot.values()) clearTimeout(timer);
    };
  }, []);

  return { run, flush };
}

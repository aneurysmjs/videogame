import { useCallback, useEffect, useRef } from 'react';

/**
 * `callback`, called only once calls have stopped for `delay` ms, with the last call's argument.
 * A call still waiting when the component unmounts is made then, not dropped.
 *
 * For work that a burst of changes would repeat for nothing, like saving a setting while a
 * slider is being dragged.
 */
export function useDebouncedCallback<T>(callback: (value: T) => void, delay: number) {
  const latest = useRef(callback);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<{ value: T } | null>(null);

  // The callback as of the last render: a waiting call uses it, not the one it was made with.
  useEffect(() => {
    latest.current = callback;
  });

  const flush = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }

    const waiting = pending.current;

    if (waiting) {
      pending.current = null;
      latest.current(waiting.value);
    }
  }, []);

  useEffect(() => flush, [flush]);

  return useCallback(
    (value: T) => {
      pending.current = { value };
      if (timer.current !== null) {
        clearTimeout(timer.current);
      }
      timer.current = setTimeout(flush, delay);
    },
    [delay, flush],
  );
}

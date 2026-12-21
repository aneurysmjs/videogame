/**
 * The latest of something that keeps arriving, for `useSyncExternalStore`: whoever sets it does
 * not re-render, only the components that read it. For a value reported many times a second (the
 * game's stats, the editor's settings as a slider moves), so the page around it is not drawn
 * again each time.
 */
export interface Latest<T> {
  get(): T;
  set(value: T): void;
  /** Called after each `set`; returns how to stop. */
  subscribe(listener: () => void): () => void;
}

export function createLatest<T>(initial: T): Latest<T> {
  let value = initial;
  const listeners = new Set<() => void>();

  return {
    get: () => value,
    set(next) {
      value = next;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

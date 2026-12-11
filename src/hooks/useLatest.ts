import { useSyncExternalStore } from 'react';
import type { Latest } from '@/lib/createLatest';

/**
 * The value in a `Latest` store, drawn again when it changes: only the component that reads it
 * is, not the one that holds the store.
 */
export function useLatest<T>(latest: Latest<T>): T {
  return useSyncExternalStore(latest.subscribe, latest.get, latest.get);
}

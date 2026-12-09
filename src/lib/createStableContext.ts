import { type Context, createContext } from 'react';

/**
 * Like `createContext`, but the same context instance survives Vite HMR reloads.
 *
 * On hot reload a provider module re-evaluates, and a bare `createContext()`
 * would mint a fresh context object while the still-mounted provider keeps the
 * old one — so consumers read `null` and throw "used outside provider". Stashing
 * the instance on `import.meta.hot.data` (keyed by `key`) hands the same context
 * back on re-eval. `import.meta.hot` is undefined in production builds, so this
 * collapses to a plain `createContext` there.
 */
export function createStableContext<T>(key: string, defaultValue: T): Context<T> {
  const cache = import.meta.hot?.data as Record<string, Context<T>> | undefined;

  const context = cache?.[key] ?? createContext(defaultValue);

  if (cache) {
    cache[key] = context;
  }

  return context;
}

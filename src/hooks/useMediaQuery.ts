import { useCallback, useSyncExternalStore } from 'react';

/**
 * Whether a CSS media query matches, kept live as the window changes.
 *
 * **SSR-safe by construction: the server — and the first, hydrating render — always answer `false`.**
 * The server cannot know the screen, so any other answer would hydrate into markup the server did not
 * send. `useSyncExternalStore` renders that server answer during hydration and then re-reads the real
 * one, so the switch is one extra render after hydration, never a hydration mismatch.
 *
 * Which is why it is for layout that is **filled from the client anyway** (a table whose rows arrive
 * on a stream, behind a skeleton) — there the one-render switch shows nothing but the skeleton
 * changing shape. Layout the server renders with real content belongs in CSS breakpoints instead.
 *
 * Also `false` wherever `matchMedia` does not exist (jsdom), so a test renders the default layout.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return () => {};
      }

      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);

      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );

  return useSyncExternalStore(
    subscribe,
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia(query).matches,
    () => false,
  );
}

/** Below Tailwind's `sm` (640px): a phone held upright. */
export const PHONE_QUERY = '(max-width: 639.98px)';

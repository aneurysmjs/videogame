import { useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';

/**
 * Commit a user preference: persist it via its server fn, then re-run the router
 * loaders so the whole tree re-renders with the new value. Errors are logged, not
 * thrown — a failed preference write shouldn't crash the UI.
 *
 * Use it from every cookie-backed preference provider (see ThemeProvider) so the
 * `persist -> invalidate -> catch` dance lives in one place.
 */
export function useCommitPreference() {
  const router = useRouter();

  return useCallback(
    <T>(persist: (opts: { data: T }) => Promise<unknown>, value: T) =>
      persist({ data: value })
        .then(() => router.invalidate())
        .catch(console.error),
    [router],
  );
}

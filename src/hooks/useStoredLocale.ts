import { useSyncExternalStore } from 'react';
import { DEFAULT_LOCALE, type Locale, readLocale, subscribeLocale } from '@/lib/locale';

/**
 * The language to show (`readLocale`), kept in step with the account menu and other tabs. The
 * prerendered shell and the first render after it are in the default; React then switches to the
 * player's. Every route under the shell renders in the browser only, so only the header's few
 * words are drawn twice.
 */
export function useStoredLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
}

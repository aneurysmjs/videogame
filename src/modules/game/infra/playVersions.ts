import type { Versions } from '@/modules/game/lib/online/protocol';

/**
 * Written into the bundle by the site's Vite config (`vite.config.mts`), from the files on disk,
 * as the game server's build writes its own (`config/vite/playVersions.ts`).
 */
declare const __PLAY_VERSIONS__: Versions;

/**
 * The versions this page's `hello` carries besides the protocol's: the rules' and the content's.
 * A game server built from the same commit has the same, and takes the page; one built from
 * another closes with `version_mismatch`.
 */
export const PLAY_VERSIONS: Versions = __PLAY_VERSIONS__;

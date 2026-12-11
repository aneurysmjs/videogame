import manifest from '@/modules/game/assets/manifest.json';
import { type Manifest, manifestSchema } from '@/modules/game/infra/assetManifest.schema';

/**
 * `assets/manifest.json`, parsed at load (a bad entry stops the game, naming it). The game reads
 * each file's size from it for the loading bar: a server may send a file compressed, and then
 * without its size. The tests check that every file has its entry, at its size, and that every
 * model passes the checks (`lib/assetChecks.ts`).
 */
export const MANIFEST: Manifest = manifestSchema.parse(manifest);

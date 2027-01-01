import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type UserConfig } from 'vite';
import { playVersions } from '../config/vite/playVersions.ts';

/**
 * The game server's build: one file Node runs alone, with no `node_modules` beside it.
 *
 *   pnpm server:build   (both bundles: dist/play/server.mjs, then dist/play/client.mjs)
 *
 * - **An SSR build with every package inside** (`ssr.noExternal: true`): zod and `ws` go into the
 *   file. Left outside, the file would not run in an image that holds nothing else. esbuild alone
 *   would not do: the content loader uses `import.meta.glob`, which only Vite reads.
 * - **`@` is `src`**, as in the site's build, so the server imports the very files the site runs.
 * - **The two versions a `hello` carries** (`rules` and `content`) are worked out here, from the
 *   files on disk (`playVersions`), and written into the bundle as `__PLAY_VERSIONS__`.
 * - **Two bundles, one file each**: the server (`server/main.ts`), and, with `--mode client`, the
 *   scripted client (`server/clientMain.ts`), for trying the server alone and for the load test.
 *   Built apart, so neither has a chunk to share.
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** What each mode builds: its entry, and the file it writes in `dist/play/`. */
const BUNDLES = {
  production: { entry: 'server/main.ts', file: 'server.mjs' },
  client: { entry: 'server/clientMain.ts', file: 'client.mjs' },
} as const;

export default defineConfig(async ({ mode }): Promise<UserConfig> => {
  const bundle = mode === 'client' ? BUNDLES.client : BUNDLES.production;
  const versions = await playVersions(ROOT);

  return {
    root: ROOT,
    // The site's `.env` files are not the server's: it reads its settings when it starts.
    envDir: false,
    publicDir: false,
    logLevel: 'warn',
    resolve: { alias: { '@': join(ROOT, 'src') } },
    define: { __PLAY_VERSIONS__: JSON.stringify(versions) },
    ssr: { noExternal: true, target: 'node' },
    build: {
      ssr: bundle.entry,
      outDir: 'dist/play',
      // The server's build empties the folder; the client's, built second, adds to it.
      emptyOutDir: bundle === BUNDLES.production,
      target: 'esnext',
      minify: false,
      sourcemap: false,
      // One file: the physics engine is loaded with `import()`, which would be a file of its own.
      rolldownOptions: {
        output: { entryFileNames: bundle.file, format: 'es', codeSplitting: false },
      },
    },
  };
});

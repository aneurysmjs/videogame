/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { defineConfig, type UserConfig } from 'vite';
import { contentSave } from './config/vite/contentSave.ts';
import { playVersions } from './config/vite/playVersions.ts';
import { threeNodeSources } from './config/vite/threeNodeSources.ts';

const ROOT = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(async (): Promise<UserConfig> => {
  // The two versions an online match's `hello` carries (`rules` and `content`), worked out from
  // the files on disk as the game server's build works them out (`server/vite.config.mts`), so
  // the site and the server built from one commit agree. Read once, as the config loads: a dev
  // server keeps them until it restarts, and the server keeps its own until it is built again.
  const versions = await playVersions(ROOT);

  return {
    server: {
      port: 3000,
    },
    define: { __PLAY_VERSIONS__: JSON.stringify(versions) },
    test: {
      environment: 'jsdom',
      setupFiles: './config/vitest/setup.ts',
    },
    resolve: {
      tsconfigPaths: true,
    },
    plugins: [
      // tsConfigPaths(),
      // three.js's new renderer in a chunk of its own, which only an admin's page asks for: the
      // build reads `three/webgpu` from three.js's source, so it can be split from the node
      // materials every player's game is drawn with.
      threeNodeSources(),
      tailwindcss(),
      // A static single-page app on AWS Amplify Hosting: the build prerenders one shell, written
      // as dist/client/index.html (Start's default is _shell.html), which is what `/` is, and
      // what the Amplify app's rewrite rule serves for every other route. There is no server at
      // runtime, so no server functions or server routes.
      tanstackStart({ spa: { enabled: true, prerender: { outputPath: '/index' } } }),
      // react's vite plugin must come after start's vite plugin
      viteReact(),
      // The editor's "Save to project": a route on the dev server that writes content/. Dev only
      // (`apply: 'serve'`), never in the build.
      contentSave(),
    ],
  };
});

/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { contentSave } from './config/vite/contentSave.ts';

export default defineConfig({
  server: {
    port: 3000,
  },
  test: {
    environment: 'jsdom',
    setupFiles: './config/vitest/setup.ts',
  },
  resolve: {
    tsconfigPaths: true,
  },
  plugins: [
    // tsConfigPaths(),
    tailwindcss(),
    // A static single-page app for Firebase Hosting: the build prerenders one shell
    // (dist/client/_shell.html) that firebase.json serves for every route. There is no server at
    // runtime, so no server functions or server routes.
    tanstackStart({ spa: { enabled: true } }),
    // react's vite plugin must come after start's vite plugin
    viteReact(),
    // The editor's "Save to project": a route on the dev server that writes content/. Dev only
    // (`apply: 'serve'`), never in the build.
    contentSave(),
  ],
});

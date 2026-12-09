/// <reference types="vitest/config" />
import netlify from '@netlify/vite-plugin-tanstack-start';
import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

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
    tanstackStart(),
    // No edge functions here (SSR is a regular Netlify Function), so don't boot Netlify's Deno
    // runtime in dev: Deno 2.9 rejects the `--allow-scripts` flag it is launched with, and the
    // dev server dies with "Could not establish a connection to the Netlify Edge Functions…".
    netlify({ dev: { edgeFunctions: { enabled: false } } }),
    // react's vite plugin must come after start's vite plugin
    viteReact(),
  ],
});

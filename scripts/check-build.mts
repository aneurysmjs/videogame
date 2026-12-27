// What the built site must not hold, and must not send unasked:
//
//   node scripts/check-build.mts      (run by `pnpm build`, after `vite build`)
//
// It reads every text file in dist/client and exits with 1 naming:
//
// - those that hold the dev server's content route (src/modules/studio/infra/contentRoute.ts):
//   the editor's Save to project, which only `pnpm dev` has. The plugin that answers it is
//   `apply: 'serve'` and the button is behind `import.meta.env.DEV`; this shows they held.
// - the chunks with three.js's new renderer that the page asks for by itself, or that come with
//   the engine (src/modules/game/infra/builtChunks.ts): only whoever picks that renderer is sent
//   it. `config/vite/threeNodeSources.ts` is what keeps it apart; this shows it held.

import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { newRendererChunks, newRendererProblems } from '../src/modules/game/infra/builtChunks.ts';
import {
  type BuiltFile,
  CONTENT_ROUTE,
  filesWithRoute,
} from '../src/modules/studio/infra/contentRoute.ts';

const BUILT = 'dist/client';
const TEXT = new Set(['.html', '.js', '.mjs', '.css', '.json', '.map', '.txt', '.svg']);

function readBuilt(dir: string): BuiltFile[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return readBuilt(path);
    }

    return TEXT.has(extname(entry.name)) ? [{ path, text: readFileSync(path, 'utf8') }] : [];
  });
}

const files = readBuilt(BUILT);
const found = filesWithRoute(files);

if (found.length > 0) {
  console.error(
    `The build holds the dev server's ${CONTENT_ROUTE} route, which must never ship:\n${found
      .map((path) => `  ${path}`)
      .join('\n')}`,
  );
  process.exitCode = 1;
} else {
  console.log(`No trace of ${CONTENT_ROUTE} in ${files.length} files of ${BUILT}.`);
}

const html = readFileSync(join(BUILT, 'index.html'), 'utf8');
const renderer = newRendererProblems({ files, html });
const wrong = [
  renderer.unmarked
    ? "no chunk holds three.js's new renderer by its mark: it is gone from the build, or three.js changed (src/modules/game/infra/builtChunks.ts)"
    : '',
  ...renderer.missing.map((chunk) => `the engine's chunk ${chunk}-*.js was not found by name`),
  ...renderer.inPage.map(
    (name) => `${name} is asked for by the page itself: every visitor is sent it`,
  ),
  ...renderer.inEngine.map((name) => `${name} comes with the engine: every player is sent it`),
].filter(Boolean);

if (wrong.length > 0) {
  console.error(
    `three.js's new renderer is not where it should be:\n${wrong.map((line) => `  ${line}`).join('\n')}`,
  );
  process.exitCode = 1;
} else {
  const sizes = newRendererChunks(files).map((name) => {
    const bytes = gzipSync(readFileSync(join(BUILT, 'assets', name))).length;

    return `${name} (${(bytes / 1024).toFixed(1)} KB gzipped)`;
  });
  console.log(`three.js's new renderer is only in ${sizes.join(', ')}, fetched when it is picked.`);
}

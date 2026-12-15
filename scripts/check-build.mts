// The built site holds no trace of the editor's Save to project, which only `pnpm dev` has:
//
//   node scripts/check-build.mts      (run by `pnpm build`, after `vite build`)
//
// It reads every text file in dist/client and exits with 1 naming those that hold the dev
// server's content route (src/modules/studio/infra/contentRoute.ts). The plugin that answers it is
// `apply: 'serve'` and the button is behind `import.meta.env.DEV`; this is what shows they held.

import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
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

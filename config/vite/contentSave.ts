import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { dirname, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { CONTENT_ROUTE } from '../../src/modules/studio/infra/contentRoute.ts';
import type * as ContentWriteModule from '../../src/modules/studio/infra/contentWrite.ts';

/**
 * The editor's "Save to project", under `pnpm dev` only: one route on the dev server,
 * `POST /__content`, that writes definitions into `content/`. Everything it decides (which files,
 * whether each body is valid content, the text) is `contentWrites`'s, a pure function with tests;
 * this reads the request and writes the files.
 *
 * `apply: 'serve'`: it is not in the build, so the deployed site still has no server and no route
 * that writes (`scripts/check-build.mts` checks the build has no trace of it).
 */

/** The request's body, as text. */
async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }

  return Buffer.concat(chunks).toString('utf8');
}

export function contentSave(): Plugin {
  return {
    name: 'content-save',
    apply: 'serve',
    configureServer(server) {
      const root = server.config.root;

      /** A file's text, from the project's root, or `null` when there is none yet. */
      const read = (path: string): string | null => {
        try {
          return readFileSync(resolve(root, path), 'utf8');
        } catch {
          return null;
        }
      };

      server.middlewares.use(CONTENT_ROUTE, (request, response, next) => {
        // Mounted at the route, so what is left of the url is `/` for the route itself.
        if (request.method !== 'POST' || !['', '/'].includes(request.url ?? '')) {
          next();
          return;
        }

        const reply = (status: number, body: unknown) => {
          response.statusCode = status;
          response.setHeader('Content-Type', 'application/json');
          response.end(JSON.stringify(body));
        };

        void (async () => {
          let body: unknown;
          try {
            body = JSON.parse(await readBody(request));
          } catch {
            reply(400, { error: 'The body is not JSON.' });
            return;
          }

          // Loaded through Vite, so the project's own imports (`@/…`) resolve as in the app.
          const { contentWrites } = (await server.ssrLoadModule(
            '/src/modules/studio/infra/contentWrite.ts',
          )) as typeof ContentWriteModule;
          const written = contentWrites({ body, read });
          if (!written.ok) {
            reply(written.status, { error: written.error });
            return;
          }

          for (const { path, text } of written.files) {
            const file = resolve(root, path);
            await mkdir(dirname(file), { recursive: true });
            await writeFile(file, text);
          }
          reply(200, { paths: written.files.map(({ path }) => path) });
        })().catch((error: unknown) => {
          server.config.logger.error(`Saving content failed: ${String(error)}`);
          reply(500, { error: String(error) });
        });
      });
    },
  };
}

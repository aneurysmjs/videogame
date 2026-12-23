import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, resolve } from 'node:path';
import type { Plugin } from 'vite';
import type * as ContentModule from '../../src/modules/game/infra/content.ts';
import { CONTENT_ROUTE, PORTRAIT_ROUTE } from '../../src/modules/studio/infra/contentRoute.ts';
import type * as ContentWriteModule from '../../src/modules/studio/infra/contentWrite.ts';
import type * as PortraitWriteModule from '../../src/modules/studio/infra/portraitWrite.ts';

/**
 * The editor's "Save to project", under `pnpm dev` only: one route on the dev server,
 * `POST /__content`, that writes definitions into `content/`. Everything it decides (which files,
 * whether each body is valid content, the text) is `contentWrites`'s, a pure function with tests;
 * this reads the request and writes the files. Beside it, `POST /__content/portrait?character=<id>`
 * writes a character's portrait from the Fit tab (its body the WebP's bytes), as `portraitWrite`
 * decides.
 *
 * `apply: 'serve'`: it is not in the build, so the deployed site still has no server and no route
 * that writes (`scripts/check-build.mts` checks the build has no trace of it).
 */

/** The request's body, as bytes. */
async function readBytes(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }

  return Buffer.concat(chunks);
}

/** The request's body, as text. */
async function readBody(request: IncomingMessage): Promise<string> {
  return (await readBytes(request)).toString('utf8');
}

/** Answer with `status` and `body` as JSON. */
function reply(response: ServerResponse, status: number, body: unknown): void {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json');
  response.end(JSON.stringify(body));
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

      // Mounted at its route, so what is left of the url is `/` and the query.
      server.middlewares.use(PORTRAIT_ROUTE, (request, response, next) => {
        const url = new URL(request.url ?? '/', 'http://localhost');
        if (request.method !== 'POST' || url.pathname !== '/') {
          next();
          return;
        }

        void (async () => {
          const bytes = new Uint8Array(await readBytes(request));
          // Loaded through Vite, as below: the characters as the app has them now.
          const { portraitWrite } = (await server.ssrLoadModule(
            '/src/modules/studio/infra/portraitWrite.ts',
          )) as typeof PortraitWriteModule;
          const { CONTENT } = (await server.ssrLoadModule(
            '/src/modules/game/infra/content.ts',
          )) as typeof ContentModule;
          const written = portraitWrite({
            id: url.searchParams.get('character') ?? '',
            bytes,
            characters: CONTENT.characters.map(({ id }) => id),
          });
          if (!written.ok) {
            reply(response, written.status, { error: written.problem });
            return;
          }

          const file = resolve(root, written.path);
          await mkdir(dirname(file), { recursive: true });
          await writeFile(file, written.bytes);
          reply(response, 200, { path: written.path });
        })().catch((error: unknown) => {
          server.config.logger.error(`Saving a portrait failed: ${String(error)}`);
          reply(response, 500, { error: String(error) });
        });
      });

      server.middlewares.use(CONTENT_ROUTE, (request, response, next) => {
        // Mounted at the route, so what is left of the url is `/` for the route itself.
        if (request.method !== 'POST' || !['', '/'].includes(request.url ?? '')) {
          next();
          return;
        }

        void (async () => {
          let body: unknown;
          try {
            body = JSON.parse(await readBody(request));
          } catch {
            reply(response, 400, { error: 'The body is not JSON.' });
            return;
          }

          // Loaded through Vite, so the project's own imports (`@/…`) resolve as in the app.
          const { contentWrites } = (await server.ssrLoadModule(
            '/src/modules/studio/infra/contentWrite.ts',
          )) as typeof ContentWriteModule;
          const written = contentWrites({ body, read });
          if (!written.ok) {
            reply(response, written.status, { error: written.error });
            return;
          }

          for (const { path, text } of written.files) {
            const file = resolve(root, path);
            await mkdir(dirname(file), { recursive: true });
            await writeFile(file, text);
          }
          reply(response, 200, { paths: written.files.map(({ path }) => path) });
        })().catch((error: unknown) => {
          server.config.logger.error(`Saving content failed: ${String(error)}`);
          reply(response, 500, { error: String(error) });
        });
      });
    },
  };
}

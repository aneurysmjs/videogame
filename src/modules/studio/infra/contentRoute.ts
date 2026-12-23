/**
 * Where the dev server takes content to save (`config/vite/contentSave.ts`): one `POST
 * /__content` with every changed definition, each with the file it goes in, so they are checked
 * together and written together (a page reload set off by the first file written can't stop the
 * rest). No imports: the Vite config loads this as it is.
 *
 * The route exists only under `pnpm dev`. The built site has none (`scripts/check-build.mts`
 * checks that this path is nowhere in it).
 */
export const CONTENT_ROUTE = '/__content';

/**
 * Where the dev server takes a character's portrait to save (the Fit tab's Portrait button): one
 * `POST /__content/portrait?character=<id>`, its body the WebP's bytes. Under `CONTENT_ROUTE`, so
 * the same check finds it in a build.
 */
export const PORTRAIT_ROUTE = `${CONTENT_ROUTE}/portrait`;

/** Which file a definition goes in: a kind, and a name for a kind with many. */
export interface ContentAddress {
  kind: string;
  name: string | null;
}

/** One definition to save, and where. What is sent is a list of these. */
export interface ContentSave {
  address: ContentAddress;
  /** Not yet trusted: the server checks it with its kind's schema. */
  definition: unknown;
}

/** A file of the built site and its text. */
export interface BuiltFile {
  path: string;
  text: string;
}

/**
 * The built files that hold `CONTENT_ROUTE`: none, or Save to project (and a route that writes)
 * has shipped. `scripts/check-build.mts` runs it over `dist/client` after every build.
 */
export function filesWithRoute(files: readonly BuiltFile[]): string[] {
  return files.filter(({ text }) => text.includes(CONTENT_ROUTE)).map(({ path }) => path);
}

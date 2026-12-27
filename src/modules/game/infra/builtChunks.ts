/**
 * The built site's chunks, read to see who is sent three.js's new renderer: no player's page,
 * and nobody with the engine, only whoever picks it (`infra/loadDrawer.ts`, an `import()`).
 * `scripts/check-build.mts` runs it over `dist/client` after every build. No imports: a script
 * loads this as it is.
 */

/** A file of the built site and its text. */
export interface BuiltFile {
  path: string;
  text: string;
}

/**
 * Text only three.js's new renderer holds, which no minifier renames: the format of the depth
 * buffer its WebGPU backend asks for. Should three.js stop saying it, the check says so
 * (`NewRendererProblems.unmarked`) and wants another mark, not silence.
 */
export const NEW_RENDERER_MARK = 'depth24plus';

/**
 * The chunks the engine's code starts from, by the modules they are named after: a game's, an
 * online match's. Each is fetched with `import()` by a player's page.
 */
export const ENGINE_CHUNKS = ['createGame', 'createOnlineGame'] as const;

/** A chunk's file name, as another chunk or the page names it. */
function nameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/**
 * The chunks `text` imports at once, by file name: what it cannot run without (`import … from`,
 * `export … from`, a bare `import`). Not those it asks for later (`import(…)`).
 */
export function importedAtOnce(text: string): string[] {
  const found = text.matchAll(
    /(?:import|export)\s*(?:[\w${}*,\s]+?\s*from\s*)?["']\.{1,2}\/([^"']+\.js)["']/g,
  );

  return [...found].map((match) => nameOf(match[1]));
}

/** The scripts a page asks for by itself, by file name: its `<script>`s and its preloads. */
export function namedByPage(html: string): string[] {
  const found = html.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)=["']([^"']+\.js)["']/g);

  return [...found].map((match) => nameOf(match[1]));
}

/** Every chunk `from` cannot run without, themselves included: file names. */
export function loadedWith(files: readonly BuiltFile[], from: readonly string[]): Set<string> {
  const text = new Map(files.map((file) => [nameOf(file.path), file.text]));
  const loaded = new Set<string>();
  const waiting = [...from];
  for (let name = waiting.pop(); name !== undefined; name = waiting.pop()) {
    if (loaded.has(name)) {
      continue;
    }
    loaded.add(name);
    waiting.push(...importedAtOnce(text.get(name) ?? ''));
  }

  return loaded;
}

/** What is wrong with where the new renderer went in a build. */
export interface NewRendererProblems {
  /** No chunk holds the mark: the renderer is gone from the build, or three.js changed its words. */
  unmarked: boolean;
  /** The engine's chunks that were not found by name, so nothing could be said of them. */
  missing: string[];
  /** The chunks holding it that the page asks for by itself: every visitor would be sent it. */
  inPage: string[];
  /** Those that come with the engine: every player would be sent it. */
  inEngine: string[];
}

export interface NewRendererParams {
  files: readonly BuiltFile[];
  /** The page every path is served (`index.html`). */
  html: string;
}

/** Where three.js's new renderer went in a build, and whether anyone is sent it unasked. */
export function newRendererProblems({ files, html }: NewRendererParams): NewRendererProblems {
  const scripts = files.filter(({ path }) => path.endsWith('.js'));
  const marked = scripts
    .filter(({ text }) => text.includes(NEW_RENDERER_MARK))
    .map(({ path }) => nameOf(path));
  const names = scripts.map(({ path }) => nameOf(path));
  const engine = ENGINE_CHUNKS.map((chunk) => ({
    chunk,
    files: names.filter((name) => name.startsWith(`${chunk}-`)),
  }));
  const withPage = loadedWith(scripts, namedByPage(html));
  const withEngine = loadedWith(
    scripts,
    engine.flatMap((each) => each.files),
  );

  return {
    unmarked: marked.length === 0,
    missing: engine.filter((each) => each.files.length === 0).map(({ chunk }) => chunk),
    inPage: marked.filter((name) => withPage.has(name)),
    inEngine: marked.filter((name) => withEngine.has(name)),
  };
}

/** The chunks that hold the new renderer, by file name. */
export function newRendererChunks(files: readonly BuiltFile[]): string[] {
  return files
    .filter(({ path, text }) => path.endsWith('.js') && text.includes(NEW_RENDERER_MARK))
    .map(({ path }) => nameOf(path));
}

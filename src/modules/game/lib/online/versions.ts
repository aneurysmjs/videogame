import type { Content } from '@/modules/game/lib/content';
import { canonicalJson, hash64 } from '@/modules/game/lib/contentVersion';

/**
 * The two versions a `hello` carries besides the protocol's, which a server and a page must share
 * to play together (`sameVersions`):
 *
 * - **`content`**: a hash of all the shipped content, every level and every definition, worked out
 *   as `contentVersion` works out its hash for one level (names, notes and decor left out). It
 *   covers every level because a player joining by code learns the room's level only from
 *   `welcome`, after `hello` has been checked.
 * - **`rules`**: a hash of the rules' source files the server runs. `contentVersion` covers no
 *   code: not the movement's constants, nor `stepPlayer`. It covers the files of `lib/` the
 *   server imports, found by walking their imports from the server's side of `lib/online/`: most of
 *   the step, since the server steps the whole match. What only draws or sounds is no new version,
 *   and ends no match. The walk follows imports, so it cannot be forgotten when a file starts to
 *   import another. Two things outside `lib/` are in it by name: the engine's physics world
 *   (`SERVER_ENGINE`), and the version of the physics engine itself.
 *
 * Both are worked out the same way by the site's build and the server's: `rulesHash` from the
 * files' text as each build reads them from disk, and `contentHash` from the content each ships.
 */

/** The hash of every level and every definition of `content`. */
export function contentHash(content: Content): string {
  return hash64(canonicalJson(content));
}

/**
 * The files of `lib/online/` only the site runs, which the server never imports: the rules hash
 * starts from every other file there. A file in `lib/online/` is the server's unless it is named
 * here, so the safe mistake is the one made by forgetting.
 */
export const CLIENT_ONLY: ReadonlySet<string> = new Set(['online/interpolation.ts']);

/**
 * The one file outside `lib/` whose code the server runs: the physics engine's world, which moves
 * what the launchers fire. By its path in the game's module, as `rulesFiles` names it.
 */
export const SERVER_ENGINE = 'engine/physicsWorld.ts';

/** Where `lib/` is, as the files import it. */
const LIB = '@/modules/game/lib/';

/** Whether `path` (under `lib/`, as `online/room.ts`, or `SERVER_ENGINE`) starts the walk. */
export function isServerEntry(path: string): boolean {
  return (
    path === SERVER_ENGINE ||
    (path.startsWith('online/') &&
      path.endsWith('.ts') &&
      !path.endsWith('.test.ts') &&
      !CLIENT_ONLY.has(path))
  );
}

/**
 * An `import` (`import x from 'a'`, `import { y } from 'a'`, `import 'a'`) or an `export … from`
 * (`export { y } from 'a'`, `export * from 'a'`) at the start of a line, as oxfmt leaves every
 * one: whether it says `type`, its clause, and where from. A line in a comment starts with `*` or
 * `//`, so an example there is not taken for an import; nor is `export const x = 'a'`.
 */
const STATIC_IMPORT =
  /^(?:import\s+(type\s+)?(?:([^;'"]*?)\s+from\s+)?|export\s+(type\s+)?([*{][^;'"]*?)\s+from\s+)'([^']+)';/gm;

/** An `import('a')` anywhere: `lib/` has none today, and one would still be followed. */
const DYNAMIC_IMPORT = /\bimport\(\s*'([^']+)'\s*\)/g;

/** Whether an import's clause brings in nothing but types, which leave nothing at runtime. */
function typesOnly(clause: string): boolean {
  const braces = clause.match(/^\{([^}]*)\}$/);
  if (!braces) {
    // A default import, a namespace (`* as`), `export *`, or a bare `import 'x'`.
    return false;
  }
  const names = braces[1]
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);

  return names.length > 0 && names.every((name) => name.startsWith('type '));
}

/** Where `from` is, under `lib/`, as imported by `path`; `null` for a package. */
function resolve(from: string, path: string): string | null {
  if (from.startsWith(LIB)) {
    return `${from.slice(LIB.length)}.ts`;
  }
  if (from.startsWith('./')) {
    const folder = path.slice(0, path.lastIndexOf('/') + 1);
    return `${folder}${from.slice(2)}.ts`;
  }
  if (from.startsWith('.') || from.startsWith('@/')) {
    throw new Error(`${path} imports ${from}, from outside lib/: the rules hash cannot cover it.`);
  }

  return null;
}

/** What `path` imports from `lib/` that runs: its value imports, resolved. */
export function valueImportsOf(path: string, text: string): string[] {
  const froms: string[] = [];
  for (const [, importType, importClause, exportType, exportClause, from] of text.matchAll(
    STATIC_IMPORT,
  )) {
    const type = Boolean(importType || exportType);
    if (!type && !typesOnly(importClause ?? exportClause ?? '')) {
      froms.push(from);
    }
  }
  for (const [, from] of text.matchAll(DYNAMIC_IMPORT)) {
    froms.push(from);
  }

  return froms.flatMap((from) => resolve(from, path) ?? []);
}

/**
 * The files the rules hash covers: every server entry of `sources` (`isServerEntry`) and every
 * file of `lib/` they import that runs, and every file that imports, sorted. `sources` holds every
 * file of `lib/` by its path under it (`physics.ts`, `online/room.ts`), and `SERVER_ENGINE`, with
 * its text. A file imported but missing from them stops it: a hash that left one out would be wrong unseen.
 */
export function rulesFiles(sources: Readonly<Record<string, string>>): string[] {
  const covered = new Set<string>();
  const todo = Object.keys(sources).filter(isServerEntry);
  while (todo.length > 0) {
    const path = todo.pop() as string;
    if (covered.has(path)) {
      continue;
    }
    const text = sources[path];
    if (text === undefined) {
      throw new Error(`The rules import ${path}, which is not among the files given.`);
    }
    covered.add(path);
    todo.push(...valueImportsOf(path, text));
  }

  return [...covered].sort();
}

export interface RulesParams {
  sources: Readonly<Record<string, string>>;
  /** The physics engine's version, as the lockfile has it: its code is no file of ours. */
  physics: string;
}

/**
 * The `rules` version: a hash of the covered files (`rulesFiles`), each by its path and text, and
 * the physics engine's version.
 */
export function rulesHash({ sources, physics }: RulesParams): string {
  const files = rulesFiles(sources).map((path) => [path, sources[path]]);

  return hash64(JSON.stringify([...files, ['physics', physics]]));
}

import { readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Plugin } from 'vite';

/**
 * three.js's new renderer in a chunk of its own, in the site's build.
 *
 * three.js ships two things in one file, `build/three.webgpu.js`: the node materials and TSL,
 * which the game draws with whatever renders it (a player's page fetches them with the engine),
 * and `WebGPURenderer` with its two backends, which only an admin's page asks for
 * (`src/modules/game/engine/nodeDrawer.ts`, behind an `import()`). A bundler puts a module in
 * one chunk, so with that file the renderer came down with the node materials, to every player:
 * 83 KB more, gzipped, however it was imported.
 *
 * So the build reads the same code from three.js's own source instead (`src/Three.WebGPU.js`,
 * `src/Three.TSL.js`), a module a class, which the bundler can then put where each is used. What
 * that source shares with the renderer players get (`three`: `Object3D`, `Material`, the maths)
 * must stay one copy, or a mesh made by one half is not a mesh to the other: every import from
 * inside `three/src` of a module that `build/three.core.js` is built from is sent to that file,
 * which is what `three` itself reads.
 *
 * The site's client build only (`apply`, `applyToEnvironment`): the dev server and the tests keep
 * three.js's built files, which share the core as shipped, and the game server draws nothing.
 * `scripts/check-build.mts` checks what came of it.
 */

/** A relative import, re-export or bare `import` of a module: its path is the first group. */
const IMPORTED = /(?:import|export)\s[^'"]*?from\s*['"](\.[^'"]+)['"]|import\s*['"](\.[^'"]+)['"]/g;

/** Every module `entry` reaches by its relative imports, itself included: absolute paths. */
export function modulesReached(entry: string, read: (file: string) => string): Set<string> {
  const reached = new Set<string>();
  const waiting = [entry];
  for (let file = waiting.pop(); file !== undefined; file = waiting.pop()) {
    if (reached.has(file)) {
      continue;
    }
    reached.add(file);
    for (const match of read(file).matchAll(IMPORTED)) {
      waiting.push(resolve(dirname(file), match[1] ?? match[2]));
    }
  }

  return reached;
}

/** Where a build reads three.js from, given the package's folder. */
export interface ThreeSources {
  /** What `three/webgpu` and `three/tsl` are read from: three.js's source. */
  entries: Readonly<Record<string, string>>;
  /** The source's folder, and the modules in it that `core` is built from. */
  source: string;
  shared: ReadonlySet<string>;
  /** `build/three.core.js`: the one copy of what both renderers share. */
  core: string;
}

export function threeSources(root: string, read: (file: string) => string): ThreeSources {
  const source = `${root}/src`;

  return {
    entries: {
      'three/webgpu': `${source}/Three.WebGPU.js`,
      'three/tsl': `${source}/Three.TSL.js`,
    },
    source,
    // What `three` exports is what its core and its WebGL renderer are built from; the node
    // system imports none of the renderer, so whatever of it this names is in the core.
    shared: modulesReached(`${source}/Three.js`, read),
    core: `${root}/build/three.core.js`,
  };
}

/**
 * Where `id`, imported by `importer`, is read from: `null` for what the bundler resolves by
 * itself.
 */
export function resolveThree(
  { entries, source, shared, core }: ThreeSources,
  id: string,
  importer: string | undefined,
): string | null {
  if (id in entries) {
    return entries[id];
  }
  if (importer?.startsWith(`${source}/`) && id.startsWith('.')) {
    return shared.has(resolve(dirname(importer), id)) ? core : null;
  }

  return null;
}

export function threeNodeSources(): Plugin {
  let sources: ThreeSources | undefined;

  return {
    name: 'three-node-sources',
    enforce: 'pre',
    apply: 'build',
    applyToEnvironment: (environment) => environment.name === 'client',
    resolveId(id, importer) {
      // Read on first use: the dev server and the tests never ask.
      sources ??= threeSources(realpathSync(resolve('node_modules/three')), (file) =>
        readFileSync(file, 'utf8'),
      );

      return resolveThree(sources, id, importer);
    },
  };
}

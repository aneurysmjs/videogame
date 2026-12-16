---
name: scripts
description: How the repo's Node scripts are written — TypeScript in scripts/<name>.mts, run with plain `node` (Node strips the types), checked by scripts/tsconfig.json, thin shells over code that lives and is tested in src/. Use when adding, changing, reviewing or porting anything in scripts/ (asset processing such as pack-characters, generators such as make-laser-sounds, reports such as report-assets, one-off converters such as take-animation), when a task needs something run in Node rather than in the browser (at build time or by hand), or when about to write a .js/.mjs/.cjs file, reach for tsx/ts-node, or import project code from a script.
---

# Scripts: TypeScript, run by Node as it is

Anything that runs in Node rather than in the game (shrinking models, making sounds, reporting
sizes, converting a file) is a script in `scripts/`. The site has no server, so this is also
where any work that needs Node goes (CLAUDE.md: "No `createServerFn`"). The game server
(`server/`) is the one other Node program, and it is no script: it ships, in a container of its
own (docs/game-server.md).

## The rules

1. **TypeScript, as `scripts/<verb>-<thing>.mts`.** Never `.js`, `.mjs` or `.cjs`. The name says
   what it does: `pack-characters.mts`, `make-laser-sounds.mts`, `report-assets.mts`,
   `take-animation.mts`.
2. **Run with plain `node`**: `node scripts/pack-characters.mts`. Node (26, as `.nvmrc` says; 22.18 at least)
   strips the types and runs the rest as it is. No `tsx`, no `ts-node`, no build step, nothing
   in `dist/`.
3. **Only syntax that can be erased.** Node removes types; it does not compile. So no `enum`, no
   `namespace`, no `<T>value` assertions (`value as T` is fine), no `import x = require()`, no
   parameter properties. Use union types, `as const` and plain objects. `erasableSyntaxOnly` in
   `scripts/tsconfig.json` rejects the rest.
4. **Imports as Node resolves them**:
   - built-ins with `node:` (`import { readFileSync } from 'node:fs'`);
   - packages by name (dev dependencies: a script never adds to what players download);
   - types with `type` (`import type { Document } from '@gltf-transform/core'`, or
     `import { type Document, NodeIO } from …`), so Node can drop them (`verbatimModuleSyntax`);
   - project code by relative path **with its extension**:
     `import { BUDGETS } from '../src/modules/game/lib/budgets.ts'`. **Never `@/`**: that alias
     is Vite's, and Node cannot resolve it.
5. **Project code a script imports must run in Node too**: it imports only packages, `node:`
   built-ins and, for types alone, `import type … from '@/…'` (erased, so never resolved). Say so
   in a comment at the top of that file, as `infra/assetFacts.ts` and `lib/budgets.ts` do, so
   nobody adds an `@/` value import there. A Node-safe file may import another one by relative
   path with `.ts` (`assetFacts.ts` imports `../lib/stableJson.ts`).
   **When the code a script needs is not Node-safe** (it imports values through `@/`: the
   content schemas, `lib/character.ts`), don't rewrite it: load it through Vite, which resolves
   the alias. `scripts/add-asset.mts` is the model: `createServer({ root, configFile: false,
appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, resolve: { alias:
{ '@': join(ROOT, 'src') } } })`, then `vite.ssrLoadModule('/src/…/file.ts')` typed with
   `import type * as File from '../src/…/file.ts'`, and `await vite.close()` before it exits.
6. **Typed strictly.** `pnpm typecheck` runs `tsc -p scripts` after the app's check:
   `scripts/tsconfig.json` is `strict`, with Node's module resolution (`NodeNext`). The app's
   `tsconfig.json` excludes `scripts/`. oxlint and oxfmt cover the scripts like everything else,
   and `pnpm check` (run by the pre-push hook) runs all of it.
7. **The house rules hold**: no classes, at most 3 parameters (one object of named parameters
   past that), small named functions with types on their parameters and returns.

## A script is a thin shell

The logic worth testing lives in `src/`: pure rules in a module's `lib/` and reading files in
its `infra/`, with tests next to them. The script imports them, reads its arguments, calls them
and prints the result. `report-assets.mts` is the model: `readAssetFacts` (infra) and
`overBudget` (lib) are tested by Vitest, and the script only lays out a table and sets the exit
code. The app never imports anything from `scripts/`.

A script whose work is the whole point and has no other caller (`make-laser-sounds.mts`,
`take-animation.mts`) may keep its logic in the file. Check it the way described under
"Changing a script" below.

## Its shape

```ts
// What it does and why, in a few lines. How to run it, exactly:
//
//   pnpm characters        (or: node scripts/pack-characters.mts [<dir>])
//
// What it writes and where, whether it is safe to run again, and what checks its output.

import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Document, NodeIO } from '@gltf-transform/core';

/** Constants first, named in capitals, each with a line on what it is. */
const ROOT = fileURLToPath(new URL('../src/modules/game/assets/characters/', import.meta.url));

/** Typed helpers. */
async function read(path: string): Promise<Document> { … }

// The run itself last, at the top level (top-level await is fine).
```

- **Paths come from the script's own place** (`new URL('../src/…', import.meta.url)`), so it
  works from any folder. A path the user gives is taken as given (`resolve(arg)`).
- **Arguments are checked first**, with a usage line that shows the exact command:
  `fail('Usage: node scripts/take-animation.mts <from.glb> <animation> <character> <file>')`,
  where `fail(message: string): never` prints to stderr and exits with 1.
- **Exit codes mean something**: 0 when all went well, 1 when anything failed or was refused.
  Prefer `process.exitCode = 1` at the end over `process.exit(1)` midway, so the output is all
  printed first.
- **It says what it did**: one line a file (`player/model.glb: 5.5 MB → 1.0 MB`), warnings to
  stderr, a last line with the result.

## How it behaves

- **Safe to run again.** A file already done is left alone and reported as such
  (`pack-characters.mts`). A file it did not make is never written over without being asked
  (`take-animation.mts` refuses when its output is already there).
- **The same input gives the same bytes.** Randomness is seeded (`make-laser-sounds.mts`), keys
  are written in a fixed order, nothing depends on the clock. Then `git diff` shows only real
  changes.
- **A file rewritten in place is written whole or not at all**: write `<path>.packing`, then
  `renameSync` over the original.
- **It knows nothing of the browser**: no `window`, no DOM. Whatever it produces the game finds
  by itself (globs in `infra/`), so a missing output never breaks the build.

## Wiring it in

- **One that is run routinely gets a pnpm script** in `package.json`:
  `"assets": "node scripts/report-assets.mts"`. A one-off keeps its `node scripts/….mts` command
  in its header comment.
- **Document it**: a line in `docs/commands.md` (pnpm scripts; in `CLAUDE.md`'s Commands too if
  most tasks need it), and a section in the
  README of the folder it writes into (`assets/characters/README.md`,
  `assets/sounds/README.md`), with the exact command.
- **Check its output in the suite when that output ships**: `infra/characterModels.test.ts`
  fails on an animation file that was never packed; `infra/assetFacts.test.ts` on a file over
  budget.

## Changing a script

Run the version before and the version after on the same input and compare the output bytes
(`shasum`): a refactor must give the same files. For a script that writes into the repo, point
it at a copy (most take a folder or a path as an argument), or move the file it writes aside
first and put the original back after. Then run `pnpm typecheck`, `pnpm lint` and
`pnpm fmt:check`.

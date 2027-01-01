# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

It keeps the rules most tasks need. **Everything else is in `docs/`, word for word as it was here:
read the file for the part a task touches before starting it** (a "see X" in one of them names a
section listed below).

- [docs/commands.md](docs/commands.md): every command with its flags, the pre-push hook, CI
- [docs/hosting.md](docs/hosting.md): Hosting (AWS Amplify, the domain, the rewrite rule, headers)
- [docs/auth.md](docs/auth.md): Firebase, Auth, admins, deleting an account
- [docs/api.md](docs/api.md): the videogame API, the account, Settings, Runs, the leaderboard
- [docs/theming-and-languages.md](docs/theming-and-languages.md): Theming, Languages
- [docs/studio.md](docs/studio.md): the physics debug view, Editor, Saved tuning, the readout
- [docs/workbench.md](docs/workbench.md): the workbench's tabs (Assets, Fit, Camera, Level, Arena,
  Cuts, Benchmark)
- [docs/game-server.md](docs/game-server.md): the game server, Deploying (the workflow, nginx's
  `/play`), Runs against the droplet
- [docs/online-matches.md](docs/online-matches.md): online matches at `/play`: the entry, the
  lobby, the connection, the view, what the players see, the two versions
- [docs/loadout.md](docs/loadout.md): the loadout screen (`src/modules/loadout/`): the generic
  picker, her weapons' catalog and numbers, the pick kept in the browser
- [docs/game/layout.md](docs/game/layout.md): every file of the game and the studio, and what it
  holds
- [docs/game/step.md](docs/game/step.md): the clock, slow motion, the step, Pause menu, Help,
  Engine → React
- [docs/game/physics.md](docs/game/physics.md): Rapier, the level, the map, movement, jumps,
  collision
- [docs/game/controls-and-camera.md](docs/game/controls-and-camera.md): Input, Controls, Camera,
  Shooting
- [docs/game/enemies-and-drones.md](docs/game/enemies-and-drones.md): Enemies, Player health,
  Drones
- [docs/game/laser.md](docs/game/laser.md): Laser, the slicer, the pieces, what cuts cost
- [docs/game/sound.md](docs/game/sound.md): Sound
- [docs/game/models.md](docs/game/models.md): the character's model, the enemies' models, the
  manifest
- [docs/game/weapons.md](docs/game/weapons.md): Weapons, the projectile engine, the hitscan
  engine, the damage resolver, switching her weapons, the registry of weapons, Rocket launcher
- [docs/game/grenades-and-explosions.md](docs/game/grenades-and-explosions.md): Explosions,
  Grenade launcher, its salvo, the frag grenade (thrown by hand, its shrapnel), the C4 (planted by
  hand, set off with F)
- [docs/game/content.md](docs/game/content.md): Content, the look of the picture (what a game
  holds on the graphics card with it), Levels, Props, Surfaces, Tuning

A change to something one of them describes updates that file, as it updated this one.

## Commands

**pnpm** (pinned in `packageManager`) on **Node 26** (`.nvmrc`). `engines` takes 22.18 or later,
but not 23. On an older Node the `.mts` scripts fail with `ERR_UNKNOWN_FILE_EXTENSION`.

- `pnpm dev`: the dev server on port 3000. `pnpm dev:local`: the same, calling a videogame API run
  on this machine (port 4001). With the game server beside it, `/play` plays online: README.md's
  "Playing online on this machine".
- `pnpm build`: a client pass, a server pass and a prerender of the SPA shell, then
  `scripts/check-build.mts`. Config and CSS errors often show only in the server pass.
- `pnpm typecheck`: **`vite build` does not type-check**, so this is the only thing that catches
  type errors. Keep it green.
- `pnpm lint` / `pnpm lint:fix` (**oxlint**, `.oxlintrc.json`) and `pnpm fmt` / `pnpm fmt:check`
  (**oxfmt**, `.oxfmtrc.json`): not ESLint, not Prettier.
- `pnpm test:unit run`: Vitest once (watch mode without `run`); add a file to run one, or
  `-t "name"`.
- `pnpm check`: `api:types:check`, typecheck, lint, `fmt:check` and the tests: **the gate**. A
  pre-push hook runs it, so a push needs `../videogame-api` beside this repo, on a branch whose
  specs match the committed types. CI runs the same but `api:types:check` on every pull request
  and on `main` after each merge ([docs/commands.md](docs/commands.md)).
- `pnpm api:types`: write the API's types again from its specs after the API changes, and commit
  them.
- Assets (`pnpm asset:add`, `pnpm characters`, `pnpm assets`), the cut bench
  (`pnpm bench:cuts`) and the game server (`pnpm server:build`, `server:start`, `server:client`,
  `server:load`, `server:lag`): see [docs/commands.md](docs/commands.md).
- **Deploying is a push to `main`**: `.github/workflows/play.yml` deploys the game server to the
  droplet when what it runs changed, then has AWS Amplify build the site from the same commit
  (`amplify.yml`), and builds no site when the server's deploy fails. Until that job can sign in
  to AWS and Amplify's auto-build is off for `main`, Amplify also builds every push itself. See
  [docs/game-server.md](docs/game-server.md)'s "Deploying" and [docs/hosting.md](docs/hosting.md).

## Architecture

A React **single-page app** built on **TanStack Start** (Vite-based) in **SPA mode**, deployed to
**AWS Amplify Hosting** as static files (see "Hosting").

**The site has no server of its own at runtime.** The build prerenders one shell
(`dist/client/index.html`: the root layout with an empty outlet; Start's default name,
`_shell.html`, is changed in `vite.config.mts`) and Amplify serves it for every path
(the Amplify app's rewrite rule); the browser does the rest. The one server it calls is the
**videogame API** (another repo), from the browser, on another origin (see "The videogame
API"). The **game server** (`server/`, see "The game server") is a second program built from this
repo, for matches online: it runs in a container of its own and shares the game's rules, not the
site's pages. The page `/play` opens a WebSocket to it, at the address a ticket from the API names
(see [docs/online-matches.md](docs/online-matches.md)). So, for the site:

- **No `createServerFn`, no server routes (`src/routes/api.*.ts`), no cookies.** They would build,
  then fail on Amplify (nothing answers them: the site is static files). Keep data in the browser
  (localStorage), in Firebase, or in the videogame API.
- A route that reads browser state (localStorage, Firebase) sets **`ssr: false`**, so its loader
  and component never run in the build's prerender. `/` and the catch-all `$.tsx` both do.
- Unknown paths go to **`src/routes/$.tsx`** (the 404 page), not only the root's
  `notFoundComponent`: a root-level not-found replaces the whole document, which no longer matches
  the shell, and React fails to hydrate (error #418).
- Code that touches `window`/`localStorage` at render must have a default for the prerender
  (see `readTheme`), or run in an effect.

**Routing** is file-based via TanStack Router. Routes live in `src/routes/` (`__root.tsx` is the
root layout/document). `src/routeTree.gen.ts` is **auto-generated**: never edit it by hand; it
regenerates on dev/build.

**Data layer**: TanStack React Query is wired into the router via `routerWithQueryClient` in
`src/router.tsx`, so the `QueryClient` is available through router context
(`RouterContext.queryClient`). `defaultPreload: 'intent'` preloads routes on hover/focus.

- **Theming**: `system`, `light` or `dark`, kept in localStorage and put on `<html>` before the
  first paint; change it only through `useUpdateTheme`. **Any new stored preference** follows the
  same pattern: read and **parse** on load (the default when missing or invalid), save on change.
- **Languages**: English, Spanish and Russian (react-i18next). Every word a person reads is a key
  in `src/locales/{en,es,ru}.json`, read with `t()`; what only an admin sees is in the studio's own
  files (`src/modules/studio/locales/`, read with `useStudioTranslation()`). Keys are typed. Text
  kept as data holds keys. Content and the checks' reports are not translated. How the code
  writes it: [docs/theming-and-languages.md](docs/theming-and-languages.md). The locale files are
  written by the `i18n-text` skill: give it each key, its English, and who sees it.
- **Auth** is Google sign-in only, through Firebase (`src/lib/firebase.ts`, loaded with
  `import()`, never at import). Only signed-in players play. **Admins** are the account's `role`,
  from the API (`useAdminStatus`): with no API, nobody is an admin.
- **The videogame API** (Rust, `../videogame-api`) is called at `VITE_API_URL` with the player's
  Firebase token; unset, it is not called. Its types come from its specs (`pnpm api:types`): three
  files per API module in the UI module's `infra/` (`<m>.generated.ts`, `<m>.api.ts`,
  `<m>.types.ts`). Tests never reach it: they mock `infra/<m>.api.ts` or a call.

**Contexts** are created with `createStableContext` (`src/lib/createStableContext.ts`), not bare
`createContext`, so a provider survives Vite HMR without consumers reading `null`.

## Project layout

```
src/
  routes/                 # file-based routes ($.tsx is the 404 for every unknown path)
  components/
    ui/                   # shadcn/ui generated components (don't hand-edit unless necessary)
    core/                 # app chrome: Shell, Header, ToggleTheme, NotFound
    providers/            # context providers (ThemeProvider, …)
  hooks/                  # cross-cutting hooks (useMediaQuery, useStoredLocale)
  lib/                    # utilities (firebase.ts, apiClient.ts, apiConfig.ts, theme.ts, i18n.ts, locale.ts, utils.ts)
  locales/                # en.json, es.json, ru.json: every word the UI shows, by key
  modules/<module>/       # feature modules
    components/           # the module's components
    hooks/                # the module's hooks (React Query keys live in <module>Keys.ts)
    lib/                  # pure logic, unit-tested
    infra/                # schemas, types, transport (Firebase, storage, the API's <m>.{generated,api,types}.ts)
```

Modules so far: `game` (below), `auth` (Google sign-in, above), `settings` (a player's theme and
language, kept on their account, above), `home` (`/`: the landing page, or once signed in the
loadout screen and then the game, a visit a page load: `lib/visit.ts`), `loadout` (the screen a
player picks her character, weapons and drones on before a game, shown by `home`: see
[docs/loadout.md](docs/loadout.md); `game` never imports it, and the lint holds that line:
`GameView` is given the pick and `onChangeLoadout`) and
`studio` (the admin's tools: the editor beside the game, and the `/workbench` page, see "The
studio" and "The workbench").

Feature code goes into a module, not into `components/` or `hooks/` at the top level. Keep pure
logic in `lib/` so it can be tested without rendering.

### The studio: the admin's tools, never in a player's page

**The game ships; the studio does not reach players.** `src/modules/studio/` holds every tool
only an admin uses: the editor (its sidebar, sliders, model previews, Export and Save to project),
its draft (kept in this browser and on the admin's account), what frames cost, and the
workbench's page. The game (`src/modules/game/`) knows none of it.

- **The studio wraps the game; the game never imports the studio.** `GameView` takes its tuning
  as a prop, and has places for tools (`GameTools`: in its toolbar, over the game, beside it,
  `inUse`, which keeps letting go of the mouse from pausing, and `debug`, something drawn in the
  game's own scene: see Physics debug view). The studio's `EditableGame` fills them:
  `EditorButton`, `PhysicsDebugButton`, `StatsReadout`, `EditorSidebar`. `AdminGame` reads the
  admin's draft first (`useStartingTuning`), keeps it (`useTuningDraftSaver`), then shows
  `EditableGame`.
- **One way in, loaded for an admin only**: `Home` imports `AdminGame` with `import()` (a
  `lazy` component under `Suspense`), and the `/workbench` route imports the workbench (a route of
  its own, split by the router). So the studio is in chunks of its own, which a player's page
  never fetches. Measured on 2026-12-15: the shell preloaded 356 KB gzipped (the editor and the
  draft's code with it), and 315 KB with the studio split off.
- **The lint holds the line** (`.oxlintrc.json`'s `overrides`, `no-restricted-imports`): nothing
  in `src/` imports `@/modules/studio/**` but the studio itself and `src/routes/workbench.tsx`,
  dynamic `import()` included, so `Home`'s one door says so with an `oxlint-disable-next-line`
  comment. `modules/game/lib/` imports no project code from outside itself, and no three.js or
  React; of packages it imports zod alone (`lib/online/protocol.ts` reads messages with it, on the
  site and on the game server), and an `engine/` never imports React. Tests may cross these
  lines: they never ship. A static import of the studio from the game would put it back in every
  player's download.
- **Still deployed**: the studio's chunks are on the site (an admin uses the editor there, and
  their draft follows them through their account), so anyone who asks for one by name gets it.
  What keeps the tools to admins is the page's role check, and the API's on the draft's routes.
- **What stays in the game though only tools use it**: the cut bench (`engine/cutBench.ts`, its
  test shapes and mesh checks), which the slicer's own tests use, and the Node-only asset
  pipeline in `game/infra/` (`assetShrink`, `assetFacts`, `assetIntake`, `photoBox`,
  `photoTile`), which the scripts and tests use and the browser never loads.

Files must not be named `*.client.ts` or `*.server.ts`: TanStack Start reserves those patterns and
its import protection refuses them in the other environment, breaking the build's prerender.

## The game (`src/modules/game/`)

A 3D game rendered with **three.js**, driven by plain TypeScript. **React owns the page and the HUD;
the engine owns everything inside the canvas.** They are separate on purpose:

Every file of `src/modules/game/` and `src/modules/studio/`, and what it holds:
[docs/game/layout.md](docs/game/layout.md).

- **One boundary.** `GameView` creates the game in a `useEffect` and calls `dispose()` on unmount.
  The engine must never import React, and components never reach into the scene. When the HUD
  needs game state (health, score…), add a small subscribe API on the `Game` handle; don't share
  three.js objects with React.
- **The engine is client-only.** `GameView` loads `createGame` with a dynamic `import()` inside the
  effect, so three.js stays out of the prerender and out of the initial bundle. Never import `engine/*` at the
  top of a route or component.
- **`dispose()` must release everything** (animation loop, listeners, observers, geometries,
  materials, the GL context or the GPU's device). React StrictMode mounts twice in dev, and
  browsers cap live WebGL contexts.
- **Logic is pure, rendering is not.** Rules of the game (movement, collisions, jumping) go in
  `lib/` as functions of `(state, input, dt)`, with tests. The engine only calls them and draws the
  result. It draws a match (`MatchFrame`, `lib/matchFrame.ts`) whoever steps it
  (`engine/matchEngine.ts`): single-player's source steps the rules on the page
  (`engine/localSource.ts`), an online match's has the server's states
  (`engine/remoteSource.ts`).
- **Physics runs at a fixed 60 Hz** (`tick`, `lib/clock.ts`); rendering interpolates between the
  last two steps. Don't put `dt`-dependent game rules in the render path.
- **The step is one pure function**: `stepGame(state, { input, dt, setup, ports })` →
  `{ state, events, cameraYaw }` (`lib/game.ts`): a game as the match of one it is, stepped by
  `stepMatch` (`lib/match.ts`: the order of its parts alone; what it steps, reads and causes is
  in `lib/step/`, each part's rules in `lib/step/parts/`, and what a setup gives is kept once a
  setup in `lib/step/tables.ts`, never made again each step), and what it caused heard for her
  after it (`hearMatch`, `lib/step/hearing.ts`, which the match's step never imports). The whole
  game is one plain object
  (`GameState`), which goes through JSON and back unchanged (a test holds it: no `Infinity`, no
  key left `undefined`); what it is played on is not state (`GameSetup`); what it causes outside
  itself is
  a list of events, which `createGame` plays and decides nothing. Its order is fixed and pinned by
  tests: move a part only with a test that says why. The laser's work on meshes and the physics
  engine are ports (`LaserPort`, `BodiesPort`), so a whole game replays without WebGL.
- **Content is data** (`content/`: enemies, weapons, levels, props, the player, drones, camera,
  sounds):
  - **A definition is data**: no functions, no three.js types; a colour is a `#rrggbb` string.
  - **`lib/` names no content**: the rules get what they need as arguments.
  - **Kinds are code, instances are data.**
  - **One check, three users**: the schemas and `contentProblems`, called by the tests, the
    scripts and the editor.
  - **The editor writes what the game reads**: the same shape, the same schema, the same file.
- **To make a value tunable**: move it into the tuning interface and every definition's `tuning`,
  read it from the tuning where it is used, and add a row to `TUNING_FIELDS`. The sliders and the
  zod schema are both built from that table.
- **The look of the picture is neither content nor tuning** (`content/look.json`, `lib/look.ts`,
  `infra/look.ts`; the editor's Look section): the tone curve, the exposure, the surroundings,
  the two lights' strengths, and the high tier's bloom, ambient occlusion and grading. No rule
  reads it, so it stays out of `Content` and `Tuning`:
  retuning it moves no level's content version and redeploys no game server. A number that is
  only seen goes there (a row of `LOOK_FIELDS`), not into `TUNING_FIELDS`. See
  [docs/game/content.md](docs/game/content.md).
- **How much of the picture is drawn is a tier, and a player's own choice** (`lib/quality.ts`:
  `low`, `medium`, `high`, each a `Quality`: its render scale, shadows and their map, the
  lights thrown at once and passes; data, no three.js). It is kept in this browser alone (`infra/quality.storage.ts`, read
  and parsed as the theme is; the Preferences page at `/settings`), never on the account. Low is
  the default on a device whose main pointer is a finger, medium everywhere else: a new tier
  or pass changes no default. A game takes its tier as it is made (`CreateGameParams.quality`),
  and another tier makes the game again. The engines ask the `Quality` (no shadows, no lights,
  `classicOnly`), never the device.
- **A view never makes a light of its own.** What throws light (a beam, a flame, a blast)
  offers it to the game's one pool (`engine/lightPool.ts`: as many `PointLight`s as the tier
  has, made with the game and dark until used, since adding one makes every lit program
  again, and each costs every lit pixel dark or lit). Which sources are lit is a rule
  (`pickLights`, `lib/lightPool.ts`). The sun's shadows are one map of the whole level
  (`engine/world.ts`, fitted by `fitSun`, `lib/sunFit.ts`, on the high tier). See
  [docs/game/content.md](docs/game/content.md)'s "Light and shadow are a tier's".
- **The shade takes the light the level reflects from one grid of light probes, baked once a
  game** (`engine/probes.ts`, three.js's `LightProbeGridWebGL`; its spacing and the tiers that
  have one are data, `Quality.probes`, laid out by `probeLayout`, `lib/probes.ts`; low has
  none). It is in the level's group from the first frame, dark, since a grid makes every lit
  program again; it is baked once the level's props are in, at the share of its light the
  look keeps (`Look.bounce`), and a game never bakes it again (the editor does, as the look
  changes): the sun and its shadows stay drawn each frame. On today's renderer alone: a node
  material does not read it there, nor does three.js's new renderer get one. `dispose()` lets
  go of it and of what three.js made for the bake. See
  [docs/game/content.md](docs/game/content.md)'s "Light that bounces".
- **What there are many of is drawn in copies, and the copies are the game's.** A drone, a
  shot in flight, a tracer, an impact and a planted charge are each a copy of one shape (`engine/copies.ts`: an
  `InstancedMesh` of a fixed capacity, a place and a colour a copy), one draw call a shape for
  every player's. The shapes are made with the game beside the pool of lights
  (`engine/crowd.ts`) and given to every `createGameViews` of that game. A view adds what it
  draws each frame and keeps nothing; the game shows them once every view has (`Crowd.show`).
  A view makes no instanced mesh of its own for these, and a level's plain blocks are one mesh
  (`blocksMesh`, `engine/world.ts`). See [docs/game/content.md](docs/game/content.md)'s "What
  there are many of is drawn in copies".
- **A file's maps are on the graphics card once a game, and what a game holds is counted.**
  Whatever parses a copy of a model's file calls `shareMaps` (`engine/sharedMaps.ts`) with the
  bytes the store gave it, once the copy's textures are set up: the first copy's pictures are
  kept for the file and every later copy draws with them (`loadModel`, `loadPropShape`,
  `loadSurface`). They are kept in the engine, by the file's bytes: **the store
  (`infra/assetStore.ts`) gains nothing**, it is on every player's first page. `Game.held()`
  (`engine/census.ts`) counts what the game holds from three.js's own objects, and the
  benchmark's record keeps it; a target a drawer makes for its frames is in `Drawer.targets`,
  or the count misses it. See [docs/game/content.md](docs/game/content.md)'s "What a game
  holds on the graphics card is counted".
- **What a level's floor and plain blocks are drawn with is neither content nor tuning**
  (`content/surfaces/`, `content/dress/`, `lib/surface.ts`, `infra/surfaces.ts`,
  `engine/surfaces.ts`): a surface is maps that tile by the metre, a dress names one for a
  level's floor and each kind of its blocks. No rule reads either, so they stay out of
  `Content`: dressing a level moves no content version and redeploys no game server. Their
  check is `dressProblems`, with the users `contentProblems` has. A surface's maps tile by
  where each corner is in the world (`mapPlace`), worked out as the mesh is made: no shader
  of ours. None ships yet. See [docs/game/content.md](docs/game/content.md)'s "Surfaces".
- **Only the high tier has a pipeline** (`engine/pipeline.ts`, three.js's `EffectComposer` on
  today's renderer: the world as light, anti-aliased, bloomed, then graded and put through the
  look's own curve by one pass written as nodes). A game's frame is drawn by `Drawer.draw`, never
  `renderer.render`. **What is interface, not world, says so** (`asInterface`,
  `engine/layers.ts`: health bars, markers, the aim's aids, the debug view's lines): it is
  drawn after the passes, as it always was. What glows is drawn brighter only where its light
  is spread (`glowOf`, `engine/glow.ts`). Every program a pass needs is made at load. See
  [docs/game/content.md](docs/game/content.md)'s "The pipeline".
- **A suit's lights are a mask in the model's file, never a material's emissive map**
  (`engine/suitLights.ts`): the emissive colour is the flashes' (her body red as she is hurt,
  an enemy's white as it is hit), and a map there would keep a flash to the lights. A file's
  emissive map is made a grey mask of 512 px by the intake, taken off the material as the
  file is loaded, and lit through the paint as a light map only where a bloom is
  (`Drawer.glows`); everywhere else the lights are paint and the mask never goes up to the
  card. A body lit so is drawn with programs of its own, which whoever draws its copies has
  made at load and keeps (`keepFades`). No shipped model has one yet. See
  [docs/game/models.md](docs/game/models.md)'s "A suit's lights are a mask in the file".
- **The engine draws through a `Drawer`, and a player's is today's `WebGLRenderer`**
  (`engine/drawer.ts`, `lib/renderer.ts`): the engine asks the drawer, never a renderer by its
  class. three.js's `WebGPURenderer` is the admin's to try (the editor's Renderer section, the
  Benchmark tab), and a player's page never fetches it: only `engine/nodeDrawer.ts` imports it,
  only `infra/loadDrawer.ts` imports that file, with `import()`, and `pnpm build` fails if its
  chunk is asked for by the page or comes with the engine. A material written for the game is a
  node material that serves both renderers (`drawn`, `displayOf` in `engine/nodes.ts`): no
  `ShaderMaterial`, no `onBeforeCompile`. See [docs/game/content.md](docs/game/content.md)'s
  "Which renderer draws is a choice".
- **Engine → React**: the `Game` handle and the `GameEvents` callbacks. What the game reports goes
  into a `createLatest` store, read with `useLatest` by the component that shows it, never into
  `GameView`'s state. React never touches three.js objects.

## The game server (`server/`)

A Node program built from this repo for online matches (`pnpm server:build`). It steps the same
match single-player does (`lib/match.ts`), and shares the rules, `engine/physicsWorld.ts` and the
content, and nothing else of the engine, nor React, three.js or the browser. So a change to most of
`lib/`, a comment too, deploys it, which ends every match being played:
`server/imports.test.ts` holds the line. See [docs/game-server.md](docs/game-server.md).

## Styling & UI

- **Tailwind CSS v4** via the `@tailwindcss/vite` plugin (configured in `vite.config.mts`). There is
  no `tailwind.config.js` and **no PostCSS config**: do not reintroduce
  `@tailwindcss/postcss`/`postcss.config.*` (it breaks the build's server pass). All Tailwind setup lives in
  `src/styles.css` (`@import 'tailwindcss'`, `@theme`, CSS-variable design tokens for light/dark).
- New design tokens go in `src/styles.css`: define the variable in both `:root` and the dark block
  (`:root`'s `@variant dark`, which `.dark` and a dark device under `.system` both get), then map
  it under `@theme inline` (`--color-<name>: var(--<name>)`) so it becomes a Tailwind utility. Use
  tokens (`bg-background`, `text-muted-foreground`), not raw palette colors.
- **shadcn/ui** is configured (`components.json`, style `base-vega`, base color `mist`, lucide
  icons). Add components with `pnpm dlx shadcn@latest add <name>`; they go to `@/components/ui`. Use
  the `cn` helper from `@/lib/utils` for class merging.
- `base-vega` is built on **Base UI**, not Radix: compose with the `render` prop
  (`<DropdownMenuTrigger render={<Button />} />`), not `asChild`.
- **Check what `shadcn add` writes.** It has generated `import { cn } from "cn"` and installed an
  unrelated npm package called `cn`: point the import at `@/lib/utils` and `pnpm remove cn`. It
  also stops to ask before overwriting an existing file (answer no), which can skip the rest of
  the components in the same command.
- The `Slider` wrapper takes a **list** of values: `value={[n]}` for one thumb. A bare number
  draws a two-thumb range. In jsdom its thumbs stay `visibility: hidden` (Base UI waits to
  measure the track), so tests find a slider through its label's id, not by role and name.
- Font: Inter Variable (`@fontsource-variable/inter`), set as `--font-sans`.
- oxfmt auto-sorts imports and Tailwind classes (incl. in `clsx`/`cn`), so let the formatter own
  ordering.

## Forms (react-hook-form + zod, never hand-rolled state)

Every form uses **React Hook Form** with a **Zod** resolver (`@hookform/resolvers/zod`). No
`useState` per field, no hand-written `isValid` booleans: validation is a schema, and the schema is
the only definition of what a valid input is.

The schema lives in the module's `infra/<module>.schema.ts`, **not** in the component, because the
data usually has another consumer that must not disagree: whatever reads it back (stored settings
via `parseSavedTuning`) or, later, Firebase security rules or a backend.

```
src/modules/<module>/infra/<module>.schema.ts   # zod schemas: one definition
src/modules/<module>/infra/<module>.storage.ts  # what saves or sends it parses the SAME schema
src/modules/<module>/components/<X>Form.tsx      # the form validates with it
```

- Keep a **wire schema** (what is stored or sent) separate from a **form schema** (the strings a
  human types), and add a test that the form's output parses against the wire schema.
- If the form schema is a factory (e.g. for translated messages), memoise it (`useMemo`), or RHF
  gets a new resolver every render.
- Model numeric inputs as `string → number` (`z.string().transform(Number).refine(...)`) rather than
  `z.coerce.number()`: an `<input>` yields a string, and coercion quietly turns `''` into `0`.

There is no shadcn `form` component in this style. Use the **`field`** primitives instead:
`Field` / `FieldLabel` / `FieldDescription` / `FieldError`, which already take RHF's error shape:
`<FieldError errors={[errors.name]} />`.

## Testing

- Vitest + jsdom + Testing Library; setup in `config/vitest/setup.ts` (jest-dom matchers, cleanup,
  and a fix for Node's own `localStorage` shadowing jsdom's).
- Tests live next to the code: `Foo.tsx` → `Foo.test.tsx`.
- Test behaviour through the DOM (`@testing-library/user-event`), not implementation details.
- **In a large component (the editor's sidebar, a workbench tab), look inside the section a test
  acts on, and keep an element while it stays.** A query by role and name over the whole page reads
  the computed style of every candidate and of its ancestors, which jsdom works out again after
  every change. A test that asks the whole sidebar again and again runs past Vitest's 5 s on a slow
  runner, and fails the game server's deploy. `EditorSidebar.test.tsx` shows how. It and
  `FitTab.test.tsx` also take sonner's stylesheet out of their page: jsdom matched its 97 rules
  against every element a query read, a fifth to a quarter of each file's time, and no test there
  looks at a toast.
- **Keep a first import out of a wait.** `findBy*`, `waitFor` and `vi.waitFor` give up after 1 s.
  A component loaded with `lazy()` imports its modules at its first render, which can take most
  of that second on a slow runner. Load it in a `beforeAll`, as `Home.test.tsx` does.
- **Rule tests never read the shipped tuning.** They take their numbers from `TEST_TUNING`
  (`lib/fixtures.ts`): the game's tuning as it was, frozen (her numbers at
  `TEST_TUNING.characters['test-player']`). The editor exists to change the
  shipped defaults, and a test about how enemies take cover must not fail because the game was
  retuned. Only tests about the defaults themselves (the schema, saved settings, the editor)
  read `DEFAULT_TUNING`, and they read it rather than repeat its numbers. The lib functions take
  their tuning as an argument with no default, so a test cannot fall back on the shipped one
  unseen. Change a fixture only to change what a test exercises, never to follow the game.
- **Nor the shipped content.** Rule and view tests take `TEST_ROSTER` (the two types as the rules
  see them, each firing a single shot as the enemies did before they fired bursts: a `burst` of
  1, a `spread` of 0, a `damageShare` of 1 and no magazine, `EnemyKind.magazine` `null`),
  `everyKind(tuning)` (every type tuned alike, and armed alike: the first kind's
  weapon unless given one), `TEST_CONTENT` (definitions, with
  `TEST_BRUTE`, a third type made only of fixture data, to show a new type needs no table, and
  carrying `TEST_CANNON`, a weapon made only of fixture data; its `characters` are one, the
  test player: her `id` is `test-player`, her
  `arsenal` is her four weapons, she `carries` 2 weapons, 4 drones and 1 charge planted, and her own `loadout` is
  her first two, `TEST_GUN` on 1 and `TEST_LAUNCHER` on 2, held to her cap as the shipped one is,
  and four `TEST_DRONE`, the squad the tests played on before drones were a loadout's;
  `TEST_HER_FOUR` is a loadout of all four on keys 1 to 4 and the same four drones, for the tests
  that press 3 and 4), the weapons `TEST_RIFLE`,
  `TEST_LIGHT_RIFLE` and `TEST_GUN`, `TEST_HOLD`, `TEST_PLAYER_HOLD`, `TEST_SOUNDS`,
  `TEST_WIELDERS` (each character's `carriedBy`: hold and design; `launcher`, hers on key 2, on
  her shoulder; `laser`, hers on key 4 in `TEST_HER_FOUR`),
  `TEST_LEVEL` (a small level that passes every check, to break one at a time), `TEST_PROP`,
  `TEST_DRONE` (the one type of drone in `TEST_CONTENT`, the shipped drone as it was: an
  `orbit`, the `nearest` enemy, the `lift`, carrying `TEST_DRONE_GUN`: 60 m/s, 25 damage,
  `TEST_DRONE_GUN_FIRE` at 25 a minute, the old shot look, last in `TEST_CONTENT.weapons` so no
  weapon taken by its place changed; its `repairRate` 0, no interceptor and an ammo of 0) and `TEST_SQUAD` (four of it, as
  `TEST_TUNING` tunes them and their gun, as `DroneKind`s), `TEST_MEDIC` (a second type of
  drone, in no content: `follow`, `none`, `repair`, no weapon, 4 a second within 6 m, as the
  shipped Medic) and `TEST_MEDIC_CONTENT` (`TEST_CONTENT` with both types of drone, for the tests
  that fly a Medic; `TEST_CONTENT` keeps one), `TEST_INTERCEPTOR` (a third type of drone, in
  no content: `orbit`, `none`, the two interceptors `bullets` and `projectiles`, no ability, no
  weapon; it stops within 6 m, 3 bullets, one back every 2 s, and 1 rocket or grenade, back in
  5 s) and `TEST_INTERCEPTOR_CONTENT` (`TEST_CONTENT` with `TEST_DRONE` and it, for the tests
  that fly an Interceptor), `TEST_MISSILE` (a rod for the cuttables' tests), `TEST_LAUNCHER` (a launcher, hers in
  `TEST_CONTENT`) with `TEST_ROCKETS` (its rockets as tuned: a fuze armed at once, a backblast
  that hurts no one) and, for the tests of those, `TEST_ARMED_ROCKETS` (a fuze that arms 5 m
  out) and `TEST_BACKBLAST_ROCKETS` (a backblast of 30, throwing at 6 m/s); the rules see a
  launcher's rockets as `EnemyKind.rocket` (`null` in `TEST_ROSTER`).
  `TEST_GRENADE_LAUNCHER` (hers on key 3 in `TEST_HER_FOUR`) with `TEST_GRENADES` (its grenades), `TEST_MAGAZINE` and `TEST_RECOIL` (its
  magazine, of 3 rounds, and its recoil), `TEST_SALVO_LAUNCHER`, the same with a salvo
  (`TEST_SALVO`), and `TEST_LASER` (hers on key 4 there), each weapon firing as its `fire` says
  (`TEST_GUN_FIRE`, automatic; `TEST_ROCKET_FIRE`, single; `TEST_GRENADE_FIRE`, automatic;
  `TEST_SALVO_FIRE`, charged; `TEST_LASER_FIRE`, continuous), and, in no content until a test
  puts them in, `TEST_BURST_RIFLE`, her gun firing in bursts (`TEST_BURST_FIRE`, 3 shots a
  press), `TEST_HOT_LASER`, her laser with a heat (`TEST_HEAT`: a second of beam, half a second
  to cool), `TEST_RESERVE`, the grenade launcher's magazine with 4 spare rounds,
  `TEST_HITSCAN_GUN`, her gun with shots that hit at once (`TEST_HITSCAN`: out to 30 m),
  `TEST_HANDLING_GUN`, her gun climbing and spreading as it fires (`TEST_HANDLING`: a 1° cone,
  a degree up a shot, back at 10° a second), `TEST_ASSAULT_RIFLE`, her gun with all three and
  `TEST_MAGAZINE` (every part of the shipped assault rifle but its switch),
  `TEST_FRAG_GRENADE`, a grenade she throws by hand (`TEST_THROW`: 20° up, not cooking;
  `TEST_FRAG`: timed, a 2 s fuse, all of its blast within 1 m of 5, then by the quadratic curve;
  `TEST_SHRAPNEL`: 40 pieces of 10 out to 10 m; `TEST_FRAG_ROUNDS`: one in hand, 3 spare),
  `TEST_C4`, a charge she plants by hand (`TEST_PLANT`: within 3 m, placed in 0.2 s and armed 0.3 s
  later, never expiring, 100 at its full within 1 m of 4, then by the quadratic curve;
  `TEST_C4_ROUNDS`: one in hand, a cooldown of half a second), with `TEST_SAPPER`, a
  character who may have two planted (it on key 1, her gun on 2, no drones), and
  `TEST_SAPPER_CONTENT`, the content that has both,
  `TEST_CHARGED_RIFLE`, her gun fired on a charge as the PTR41 is (`TEST_CHARGE_FIRE`; its
  charge `TEST_CHARGE`: half a second, no aim area, a red laser; hitscan as `TEST_HITSCAN`; a magazine of one,
  `TEST_ONE_ROUND`, reloaded in a second; 100 damage), `TEST_SCOPED_GUN`, her gun with a scope
  (`TEST_SCOPE`: 4×, up in 0.2 s), and
  `TEST_SWITCHING_CONTENT`, `TEST_CONTENT` with
  her weapons taking time to switch (`TEST_SWITCH`: up in 15 steps, away in 10; her launcher
  `TEST_HEAVY_SWITCH`: 30 and 20). The step's tests play on them
  with `createBoxLaserPort` (`lib/testLaserPort.ts`) for the laser, and the grenades' on a real
  Rapier world (`createPhysicsWorld`, Rapier's WASM running in Node). Tests of the
  editor, the schema and saved settings read the shipped definitions (`CONTENT`) and
  `DEFAULT_TUNING`, ids and labels included, rather than repeat them; they still pass with a
  third file in `content/enemies/`. Outside the game's fixtures, `loadout/lib/testCharacters.ts`
  holds `TEST_HIM`, a second character made of fixture data (125 health, 5.4 and 2.7 m/s, 2
  drones' slots, his own loadout her gun and her grenade launcher and two `TEST_DRONE`), and
  `TEST_TWO_CHARACTERS` (`TEST_CONTENT` with
  both): the character picker, its catalog, `startingCharacter` and `useLoadoutPick` each need
  two, while the game's fixtures stay as they are (`TEST_CONTENT` keeps one).
- **Budgets** (`lib/budgets.ts`): every model's size, triangles and texture side, and all of
  `assets/` together (what a new player downloads besides the code). `infra/assetFacts.test.ts`
  reads the files on disk and fails on any budget gone over; `pnpm assets` prints the same
  report with every file's cost. A file over budget is shrunk (`pnpm characters`), or the budget
  is changed on purpose, in that file. A model may be 3.5 MB (the largest, shrunk and
  quantized, is 2.88 MB); a prop or a weapon 0.5 MB, 5,000 triangles and a 1,024 px texture;
  a character's portrait (`portraits/<id>.webp`) 32 KB; `assets/` is 9.42 MB of 12.
  **Video memory has budgets beside the download's** (`BUDGETS.video`, `BUDGETS.game`,
  worked out from each file by `modelVideoBytes`, `lib/videoMemory.ts`): a character may take
  70 MB on the graphics card (each takes 67.6 to 67.9: three maps of 2,048 px with their mipmaps; the
  mask of a suit's lights, 512 px and 1.4 MB, fits beside them, a fourth map of 2,048 px does
  not), a prop, a weapon and a surface 18 MB, and the models of the heaviest game 384 MB (214
  today).
  The same test and the same report hold them, and the intake refuses a file over its line.
  `PIECE_DRAW_CALLS` is what drawing the pieces of cuts may take a frame; what the rules hold the
  pieces to (`PIECE_BUDGET`: the triangles held, a cut a step) is in `lib/fragments.ts`, so no
  part of the step reads the asset budgets (see Laser).

## Skills

Vendored agent skills live in `.agents/skills/` and are symlinked into `.claude/skills/`; versions
are pinned in `skills-lock.json`:

- `vercel-react-best-practices`: React performance and patterns
- `vercel-composition-patterns`: component composition / API design
- `vercel-react-view-transitions`: View Transition API in React
- `web-design-guidelines`: UI / accessibility review
- `writing-guidelines`: UI copy and prose

Project-owned skills live directly in `.claude/skills/` (not vendored, not in `skills-lock.json`):

- `functional-style`: the no-classes rule (pure transitions + `createX` factories), the
  at-most-3-parameters rule and the no-inline-object-types rule (named interfaces in signatures)
- `scripts`: how the Node scripts in `scripts/` are written: TypeScript as `.mts`, run with plain
  `node` (which strips the types), only erasable syntax, project code imported by relative path
  with its `.ts` extension (never `@/`), thin shells over tested code in `src/`
- `i18n-text`: writes visible text into the three locale files (Spanish and Russian
  translated), on Haiku in a subagent of its own: call it with each key, its English and who
  sees it

`.agents/` is excluded from oxlint and oxfmt.

## Code style: no classes

**Classes are forbidden.** No `class` declarations or expressions, no `extends`. Use pure
functions for logic (`(state, event) → state`, never mutating the input) and `createX()` factory
functions that close over the latest state for side effects (listeners, DOM, three.js), returning
an object of functions plus `dispose()`. Using a library's classes (`new THREE.Mesh()`,
`new Map()`) is fine. Enforced by oxlint (`max-classes-per-file: 0`). The `functional-style` skill
has the full pattern; `lib/keyboard.ts` + `engine/input.ts` is the reference example.

**At most 3 parameters.** A function that needs more takes one object of named parameters,
destructured in its signature, with defaults there (`targets = []`). A transition keeps the state
it changes first and takes the rest as the object: `stepPlayer(state, { input, level, dt })`.
Anything else takes just the object: `aimPoint({ origin, direction, level, minDistance })`. A
point stays a `Vec3`, not `x, y, z`. Enforced by oxlint (`max-params: 3`) for every function,
test helpers included.

**No inline object types in a signature.** A parameter or return type is never a `{ … }` spelled
out in place: the shape is a named `interface` declared above the function, and the signature
uses it (`aimPoint({ … }: AimPointParams): Vec3`, `readIntent(state): IntentRead`). An object of
named parameters is `<FunctionName>Params`, a component's props `<Component>Props`, a return value
a noun for what it is (or `<FunctionName>Result`). This covers callbacks, test helpers and
interface methods too; not `src/components/ui/` (generated). Not enforced by a linter: the
`functional-style` skill has the details.

## Conventions

- Path alias `@/*` → `src/*` (resolved via Vite's `resolve.tsconfigPaths`).
- Vite plugin order in `vite.config.mts` matters: `tailwindcss()` → `tanstackStart({ spa: { enabled: true } })`
  → `viteReact()` (React's plugin must come **after** the Start plugin).
- TypeScript runs with `strictNullChecks` (not full `strict`); module resolution is `Bundler`.
- **Scripts are TypeScript**: `scripts/<name>.mts`, run with plain `node`, checked by
  `scripts/tsconfig.json` (full `strict`, `NodeNext`, erasable syntax only). They import project
  code by relative path with its `.ts` extension, never through `@/`. The `scripts` skill has the
  rules. No exception: what could be done in Blender's Python (the wall) is done in Node.
- Generated files (`src/routeTree.gen.ts`) are excluded from oxlint and oxfmt via `ignorePatterns`
  in `.oxlintrc.json` / `.oxfmtrc.json`.
- **Line endings are LF on every machine** (`.gitattributes`: `* text=auto eol=lf`), whatever
  git's `core.autocrlf` says (Git for Windows sets it to true): oxfmt and the API types' check
  compare bytes, and a checkout with CRLF failed both. `scripts/generate-api-types.test.mts`
  checks out with `core.autocrlf=true` and finds none.

## Graphify

The code is in a graph (symbols, calls, imports, tests). For questions about structure, callers
and impact ("what calls `pickSpot`?", "what breaks if `Level` changes?"), ask the graph before
grep. Use grep for exact strings. If a Graphify tool fails, fall back to grep. Two graphs:

- **Local** (MCP server `graphify-local`, from `graphify-out/graph.json`): the code on this
  machine, uncommitted work included. **Prefer it while working.** Tools: `query_graph`,
  `get_node`, `get_neighbors`, `affected` (what a change reaches), `shortest_path`, `god_nodes`,
  `import_cycles`. The same from a shell: `graphify query "…"`, `graphify explain "X"`,
  `graphify affected "X"`, `graphify path "A" "B"`.
- **Hosted** (MCP server `graphify`, workspace `my-shit`): `main` as of the last push. For
  reviews (`review_status`), shared memory (`recall`, `remember`), and tests linked to a symbol
  (`graphify_tests_for`).

**Keeping the local graph current** (code only, no model, about 3 s): git hooks rebuild it after
every commit, checkout, merge and rebase (`graphify hook install`; `graphify hook status` to
check), and a `SessionStart` hook in `.claude/settings.json` rebuilds it in the background as a
session starts. The server reloads `graph.json` when it changes. By hand: `graphify update .`.
A rebuild that finds no code changes leaves the files alone, so "built at" can name an older
commit than HEAD without the graph being stale.

`graphify-out/` is ignored by git: each machine builds its own. **The working tree wins** over
either graph, and over the docs.

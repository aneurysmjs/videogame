# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

This project uses **pnpm** (pinned via `packageManager` in package.json).

- `pnpm dev` — start the dev server on port 3000
- `pnpm build` — production build into `dist/client` (a **client** pass, a **server** pass used only
  at build time, then a prerender of the SPA shell; config/CSS issues often surface only in the
  server pass)
- `pnpm preview:hosting` — build, then serve `dist/client` with the Firebase Hosting emulator on
  http://localhost:5000 (use `localhost`, not `127.0.0.1`: only `localhost` is an authorized
  sign-in domain)
- `pnpm deploy:hosting` — build and deploy to Firebase Hosting (project `lady-drones`, from
  `.firebaserc`). Needs `pnpm exec firebase login` once. (Not `pnpm deploy`: that is a pnpm
  built-in.) The site is then at https://lady-drones.web.app
- `pnpm lint` / `pnpm lint:fix` — lint with **oxlint** (Rust-based; config in `.oxlintrc.json`, not ESLint)
- `pnpm fmt` / `pnpm fmt:check` — format with **oxfmt** (Rust-based; config in `.oxfmtrc.json`, not Prettier)
- `pnpm test:unit` — run Vitest (watch mode by default)
  - single run (CI-style): `pnpm test:unit run`
  - single file: `pnpm test:unit run src/path/to/file.test.tsx`
  - by test name: `pnpm test:unit run -t "test name"`
- `pnpm typecheck` — `tsc --noEmit`. **`vite build` transpiles but does not type-check**, so this is
  the only thing that catches type errors. Keep it green and gate CI on it.

## Architecture

A React **single-page app** built on **TanStack Start** (Vite-based) in **SPA mode**, deployed to
**Firebase Hosting** as static files (free Spark plan).

**There is no server at runtime.** The build prerenders one shell (`dist/client/_shell.html`: the
root layout with an empty outlet) and `firebase.json` serves it for every path; the browser does
the rest. So:

- **No `createServerFn`, no server routes (`src/routes/api.*.ts`), no cookies.** They would build,
  then fail on Firebase Hosting (nothing answers them). Keep data in the browser (localStorage) or
  in Firebase.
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

**Theming** is kept in localStorage, with no flash of the wrong theme:

- Theme (`'light' | 'dark'`, default `'dark'`) is stored under `preferred-theme`
  (`src/lib/theme.ts`). It is **parsed, not cast** (`parseTheme`): it lands as the class on
  `<html>`, and `hidden` would blank the page.
- The shell is built with the default. `THEME_BOOT_SCRIPT`, inline in `<head>` (the root's
  `head().scripts`), puts the saved theme on `<html>` before the first paint. React then reads it
  with `useStoredTheme` (`useSyncExternalStore`: the default while hydrating, then the saved one),
  and `<html>` has `suppressHydrationWarning` because the script may have changed its class.
- Exposed via `ThemeProvider` / `useTheme` (`src/components/providers/ThemeProvider.tsx`);
  `setTheme` saves it, and other tabs follow through the `storage` event.
- Any new stored preference follows the same pattern: read and **parse** on load (default when
  missing or invalid, or with no storage), save on change. One that only a module uses lives in
  its `infra/` (e.g. `modules/game/infra/tuning.storage.ts`).

**Firebase** (`src/lib/firebase.ts`) is configured from `VITE_FIREBASE_*` variables in
`.env.local` (not committed; `.env.example` lists them). The values are inlined into the bundle:
Firebase's web config is public by design, and Auth, its authorized domains and security rules
are what protect the project. `readFirebaseConfig` validates them with zod (pure, tested);
`getFirebaseApp()` / `getFirebaseAuth()` create the app on first use, never at import. Add other
Firebase products (Firestore…) there the same way. The project is `lady-drones`.

**Auth** (`src/modules/auth/`) is **Google sign-in only**: signing in with Google the first time
creates the account, so there is no separate sign-up. What enforces "Google only" is the Firebase
console (Authentication → Sign-in method: only Google enabled), not the code.

- `infra/auth.ts` wraps Firebase (`watchUser`, `signInWithGoogle` with a popup and
  `prompt: select_account`, `signOut`) and hands out plain `AuthUser` data (`lib/user.ts`), never
  Firebase's `User`.
- `AuthProvider` (in the root) loads Firebase with `import()` in an effect, so it stays out of the
  shell and the first bundle, and exposes `useAuth()` → `{ state, isAdmin, signIn, signOut }`.
  `state` is `loading` until Firebase reports the session (kept across reloads by Firebase
  itself), and `unavailable` when Firebase isn't configured: then nobody can sign in, so nobody
  can play.
- `SignInButton` is "Sign in with Google", disabled until Firebase has loaded so the popup opens
  straight from the click (browsers block popups opened later). The header's `AccountMenu` shows
  it, then the player's menu once signed in; the landing page shows a large one. Sign-in errors become a toast (`signInErrorMessage`); closing the popup is not
  an error and says nothing.
- New sign-in domains (a custom domain) must be added under Authentication → Settings →
  Authorized domains. `localhost`, `lady-drones.web.app` and `lady-drones.firebaseapp.com` are
  there by default.
- **Only signed-in players play.** `/` renders `Home` (`src/modules/home/`): a spinner while
  `loading` (so a signed-in player never sees the landing page flash past), the game once
  signed in (keyed by `uid`: another player gets a new game), and `Landing` otherwise. Signing
  out unmounts the game.
- **Admin, for now one email**: `VITE_ADMIN_EMAIL`. `isAdmin` (`lib/user.ts`) is true only for a
  signed-in player whose **verified** email matches it, ignoring case; unset or not an email
  means nobody. The admin gets the editor (`GameView canEdit`) and their saved settings; everyone
  else gets only the Menu button and plays with `DEFAULT_TUNING`. It is a UI decision made in
  the browser, and the email ends up in the bundle: anything that must really be protected needs
  roles (custom claims) checked by Firebase security rules or a server. Replace it with roles
  when they exist.

**Hosting** (`firebase.json`, `.firebaserc`): serves `dist/client`, rewrites every path to
`/_shell.html`, and sends `Cache-Control: no-cache` for everything except `/assets/**` (hashed
file names, cached for a year, `immutable`). The later rule wins where both match, so a deploy is
picked up at once while assets are never fetched twice. `firebase-tools` is a dev dependency:
run it as `pnpm exec firebase …`.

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
  hooks/                  # cross-cutting hooks (useMediaQuery)
  lib/                    # utilities (firebase.ts, theme.ts, utils.ts)
  modules/<module>/       # feature modules
    components/           # the module's components
    hooks/                # the module's hooks (React Query keys live in <module>Keys.ts)
    lib/                  # pure logic, unit-tested
    infra/                # schemas, types, transport (Firebase, storage) for the module
```

Modules so far: `game` (below), `auth` (Google sign-in, above) and `home` (`/`: the landing page,
or the game once signed in).

Feature code goes into a module, not into `components/` or `hooks/` at the top level. Keep pure
logic in `lib/` so it can be tested without rendering.

Files must not be named `*.client.ts` or `*.server.ts`: TanStack Start reserves those patterns and
its import protection refuses them in the other environment, breaking the build's prerender.

## The game (`src/modules/game/`)

A 3D game rendered with **three.js**, driven by plain TypeScript. **React owns the page and the HUD;
the engine owns everything inside the canvas.** They are separate on purpose:

```
src/modules/game/
  lib/          # pure game logic: no three.js, no DOM, no React — unit-tested
    level.ts    # the level as data (floor size, spawn, blocks, enemy patrols)
    physics.ts  # stepPlayer(state, input, level, dt) → next state
    controls.ts # intent + camera → camera yaw, heading and MoveInput
    orbit.ts    # third-person camera math: look, zoom, offset
    keyboard.ts # keyboard state + pure transitions (keyDown, keyUp, readIntent)
    mouse.ts    # mouse aiming: cursor height → tilt, movement → turn, edges → keep turning
    cameraCollision.ts # keeps the camera in front of blocks; fades the character up close
    ray.ts      # ray vs box (slab test) and clear lines of sight, shared by camera collision,
                #   shooting, enemies and drones
    shooting.ts # aim, projectiles in flight (stepFlight, launch) and the player's weapon
    enemies.ts  # enemy moods, perception, fighting, hits, respawning: stepEnemies, hitEnemies
    navigation.ts # walkable grid + A* + path smoothing, for enemies finding their way
    drones.ts   # the player's drones: routes round the player, targeting, taking turns to fire
    vitals.ts   # the player's health: damage, regen, going down, respawning
    hud.ts      # folds health reports into what the HUD shows (and counts hits for the flash)
    sound.ts    # hear(): how loud and on which side a sound is for the player; per-sound volumes
    tuning.ts   # what the editor can change (Tuning, DEFAULT_TUNING) and its slider table
  engine/       # three.js + DOM, no React
    createGame.ts  # renderer, scene, fixed-timestep loop, follow camera; returns { dispose }
    world.ts       # draws a Level
    character.ts   # the player's mesh
    input.ts       # createKeyboardInput: DOM key events → lib/keyboard
    mouseLook.ts   # createMouseLook: DOM pointer events → lib/mouse (look + trigger)
    shots.ts       # createShotView: draws projectiles (tracers) and impacts
    enemies.ts     # createEnemyView: enemies, mood-colored eye, wind-up flare, health bars
    drones.ts      # createDroneView: drones, with an eye and a band lit by what they are doing
    sound.ts       # createSoundPlayer: loads the recordings and plays cues with Web Audio
  assets/
    sounds/        # the recordings (.wav), with a README saying where each came from
  infra/
    tuning.schema.ts # zod schema for a Tuning, built from the slider table; parseSavedTuning
    tuning.storage.ts # loadTuning / saveTuning: the editor's settings in localStorage
  components/   # React: GameView mounts the engine; HealthBar, Scoreboard, DamageFlash,
                #   ControlsHint are HUD; EditorToolbar + TuningPanel are the editor;
                #   PauseMenu is the Esc menu
```

- **One boundary.** `GameView` creates the game in a `useEffect` and calls `dispose()` on unmount.
  The engine must never import React, and components never reach into the scene. When the HUD
  needs game state (health, score…), add a small subscribe API on the `Game` handle; don't share
  three.js objects with React.
- **The engine is client-only.** `GameView` loads `createGame` with a dynamic `import()` inside the
  effect, so three.js stays out of the prerender and out of the initial bundle. Never import `engine/*` at the
  top of a route or component.
- **`dispose()` must release everything** (animation loop, listeners, observers, geometries,
  materials, the GL context). React StrictMode mounts twice in dev, and browsers cap live WebGL
  contexts.
- **Logic is pure, rendering is not.** Rules of the game (movement, collisions, jumping) go in
  `lib/` as functions of `(state, input, dt)`, with tests. The engine only calls them and draws the
  result.
- **Physics runs at a fixed 60 Hz** (accumulator loop in `createGame.ts`); rendering interpolates
  between the last two steps. Don't put `dt`-dependent game rules in the render path.
- **The level is shared data**: `world.ts` draws `level.blocks` and `physics.ts` collides against
  the same boxes. Add a block once, in `level.ts`. Enemy patrols live there too, and
  `level.test.ts` checks that no route crosses a block: move a block and that test says which
  patrol it now blocks.
- **Movement has a little weight**: horizontal velocity accelerates toward what the keys ask for
  (`groundAcceleration`, full speed in ~0.1 s) and much more slowly in the air
  (`airAcceleration`), so a jump keeps its momentum. Hitting a wall zeroes the velocity into it.
- **Collision** is axis-aligned boxes resolved one axis at a time (x, z, then y). There is no swept
  test: it relies on one step's travel (≤ 0.67 units at max fall speed) being smaller than the
  player. Raise `maxFallSpeed` or speeds a lot and that stops holding.
- **Input** is read from the game's own focusable element, not `window`, so keys only move the
  character while the game has focus. Bindings use `KeyboardEvent.code` (physical keys:
  WASD stays put on AZERTY). Jump presses are queued until a physics step consumes them, and
  `physics.ts` adds a jump buffer and coyote time.
- **Controls are third-person style: the camera's direction is the aim.** The mouse turns the
  camera, and A/D (←/→) turn it too, so the keyboard alone is enough. While any movement key is
  held, the character faces where the camera looks and walks relative to it: W forward, S back
  (slower), Q/E strafe. Standing still, the camera orbits freely and the character keeps its
  heading. `applyControls` (`lib/controls.ts`) turns intent + camera into the new camera yaw,
  heading and a world-space `MoveInput`; the physics stays in world space and knows nothing about
  cameras.
- **Camera** is a third-person orbit around the player (`createMouseLook`, rules in `lib/mouse.ts`),
  aimed with a free (never locked) cursor:
  - **Tilt follows where the cursor is, not how far it has moved.** Middle of the game area = the
    normal view, top = toward the horizon, bottom = looking down; eased (`tickMouse`, per frame).
    Never accumulate vertical mouse movement into pitch: a free cursor is boxed in, so the
    total drifts and "cursor in the middle" stops meaning "normal view" (it ended up overhead).
  - **Turning follows mouse movement** (move right, turn right), and **near the left/right edges
    the camera keeps turning** (`edgeTurnRate`), faster closer to the edge, so a full turn never
    runs out of room. Each event's movement is capped (`maxMovement`) against browser glitches.
  - Nothing moves while the game has no focus or the cursor is outside it (`pointerLeave` on
    leave and blur), so the camera is never left spinning and the mouse can always leave.
  - **Mouse buttons never move the camera.** The left button shoots; the wheel zooms.
  - **The camera never passes through blocks** (`lib/cameraCollision.ts`): a ray from the
    character toward the camera stops it in front of the first block, pulling in at once and
    easing back out. Backed against a wall it comes right up behind the head, and the character
    fades out (`characterOpacity`) rather than filling the screen.
- **Shooting** (`lib/shooting.ts`): the left button is a trigger (`held` + a `pressed` edge,
  `lib/mouse.ts`), read once per physics step. Shots aim where the cursor points: a camera ray
  through the cursor finds the first block or the floor beyond the character (`aimPoint`), and the
  projectile leaves the chest (`muzzleFor`) toward that point. Holding fires every
  `fireInterval`; a click during the cooldown is kept (`pending`) so a quick tap is never lost.
  Projectiles are swept along their whole step against blocks and the floor (they are far too
  fast for the player's no-sweep collision) and leave a short-lived impact. Firing turns the
  character to face the shot. The click that focuses the game does not fire, and the trigger is
  released on pointer cancel, lost capture and blur, so it can never stay held.
- **Enemies** (`lib/enemies.ts`) have three moods, shown by their eye's color:
  - **patrol** (yellow): walk a loop of points from `level.ts`. They notice the player only in
    a cone in front (`fieldOfView`), within `sightRange`, with nothing in between, or very
    close by (`hearingRange`).
  - **chase** (red): close in to fighting range, back off when too close, strafe in between,
    and fire bolts after a visible wind-up (the eye flares white).
  - **search** (orange): go to where the player was last seen, look around, give up after
    `memory` seconds. Spotting the player alerts allies within `alertRange`; being shot sends
    an enemy looking for the shooter.
  - **They take turns to shoot**: only one winds up at a time, with `volleyGap` after each
    bolt, so a crowd stays fair. Keep that rule if you add enemies or weapons.
  - **They find their way** with `lib/navigation.ts`: a walkable grid built once from the
    level (`createEnemyWorld`), A* on it, and the route pulled straight wherever a straight
    line is clear. They go straight when the line is clear and re-plan every
    `repathInterval`.
  - Each step they move first, then the player (who collides with them like blocks), then the
    shots (`Target`s, reporting the ids hit), then `hitEnemies`: 3 hits to go down, then a
    respawn at the patrol start 5 s later. Enemies **never move into the player** or closer
    into each other, so nobody is shoved and nobody gets stuck. The aim (`aimPoint`) counts
    them too.
- **Player health** (`lib/vitals.ts`): bolts (`stepFlight` with the player as the only target)
  take `boltDamage`; health comes back after `regenDelay` without a hit. At 0 the player is
  down: input is ignored except looking around, enemies forget them, and after
  `respawnDelay` they come back at the spawn with a short `spawnShield`. Enemy bolts and the
  player's shots are the same `Flight` data (`lib/shooting.ts`), drawn by two `createShotView`s
  with different styles.
- **Drones** (`lib/drones.ts`): four fly round the player the whole time, each on its own route
  from `DRONE_ROUTES` (how far out, how high, how fast and which way round, how much it rises and
  falls). A drone eases toward its place on its route (`follow`), so they trail a little when the
  player runs and never move in step. Add or change a drone by editing a route.
  - **Route radii stay at least half a unit apart**, more than a drone is wide, so two drones can
    cross paths without touching. A test checks that they never do.
  - **They shoot the nearest enemy within `range`** that they have a clear line to (`clearLine`,
    `lib/ray.ts`), patrolling or not, and **take turns** like the enemies do: one shot at a time,
    `volleyGap` apart. `range` is a little under `ENEMY.farRange` on purpose: an enemy holding
    back is only reached by the drones passing on its side, and all four join in once the player
    closes in. At `farRange` or more the drones do most of the fighting by themselves.
  - Next to a block a drone tucks in over the player's head rather than fly through it. While
    the player is down the drones hold fire and sink to the floor; they come back with the
    player at the spawn.
  - Each step, after the player's weapon: drone shots in flight move, `stepDrones` runs and its
    shots are launched, and their hits go to `hitEnemies` together with the player's. Drone shots
    are a third `Flight`, drawn by a third `createShotView`.
  - Drones can't be hit and block nothing: enemies, bolts and the player's aim ignore them.
- **Sound** (`lib/sound.ts`, `engine/sound.ts`): six sounds, one recording each: the player's
  shot, a drone's shot, an enemy's bolt, an enemy going down, the player going down, a jump.
  - **Sounds come from what happened in a physics step**, never from the render path: the loop
    calls `sound.play(hear(name, where, ears))` where the thing happens (a bolt is launched,
    `jumped()` in `lib/physics.ts`, `newlyDown()` in `lib/enemies.ts`, the player's health
    reaching 0). To add a sound: a name in `SoundName`, a recording, and one such call.
  - **`hear` decides, the player only plays.** `hear` (pure, tested) makes a sound quieter with
    distance (silent beyond `earshot`) and puts it on the side it comes from as the camera sees
    it; the player's own sounds pass `null` for the place. Loudness and pitch variation per
    sound are in `SOUNDS`: tune there.
  - **Audio starts on the first key or click** on the game's element (browsers don't allow it
    earlier). Before that, and for a recording that failed to load, `play` does nothing: sound
    must never break or delay the game. Sounds asked for while suspended are dropped, not queued,
    except the one made by that first key or click.
  - Recordings are imported with `?url` in `engine/sound.ts`, so the build fails on a missing
    file. They are all CC0 (real firearm recordings, an explosion, foley); `assets/sounds/README.md`
    lists the source of each. Keep that list current, trim leading silence from any new recording
    and bring its peak to about -1 dB, so the volumes in `SOUNDS` keep their meaning.
  - There is no mute or volume control yet (`SOUND.master` is the overall level).
- **Tuning** (`lib/tuning.ts`): what the editor can change while the game runs, `DroneTuning`
  (`lib/drones.ts`, defaults `DRONE_TUNING`) and `EnemyTuning` (`lib/enemies.ts`, defaults
  `ENEMY_TUNING`). Those values live **only** there, not in `DRONE`/`ENEMY`, which keep what
  stays fixed. The step functions read them from what they are given (`stepDrones(…, tuning)`,
  `EnemyWorld.tuning`), so a change applies on the next step.
  - **To make a value tunable**: move it into the tuning interface and its defaults, read it from
    the tuning where it is used, and add a row to `TUNING_FIELDS` (label, hint, min, max, step,
    unit). The sliders and the zod schema (`infra/tuning.schema.ts`) are both built from that
    table, and a test checks every setting has a row with its default in range.
  - Prefer state that stays right when the tuning changes under it: a drone keeps `sinceShot`
    (not a cooldown), so a new fire rate applies at once; `retuneEnemies` shifts the health of
    enemies already up when "hits to take down" changes; bolt and drone shot lifetimes are
    derived from their speed and range (`boltLifetime`, `droneShotLifetime`).
  - **Drone count**: there are four routes; drone `id` flies `routeOf(id)`, and drones sharing a
    route are spread evenly round it (`resizeDrones`, which also adds new ones over the player's
    head). A test checks that up to 12 never touch.
- **Editor** (`components/EditorToolbar.tsx`): a toolbar at the top centre with a popover of
  sliders for drones and one for enemies, **for the admin only** (`canEdit`, see Auth); other
  players see just its Menu button. It is a react-hook-form form checked by
  `tuningSchema`, but it never submits: every valid change goes to `Game.setTuning` as the
  slider moves, so you watch the change happen. The game keeps running while you edit.
  `GameView` keeps the latest tuning, so Restart and Play again start with it.
- **Saved tuning**: the editor's settings survive a reload in localStorage (`game-tuning`,
  `infra/tuning.storage.ts`). The `/` route (`ssr: false`) loads them (`loadTuning`) and `Home`
  passes them to the admin's `GameView` as `savedTuning`; every change is saved as it is applied (`saveTuning`, a
  cheap synchronous write). They are read with `parseSavedTuning`, **setting by setting**: a
  missing, out-of-range or unknown value falls back to its default alone, so old saved settings
  still work after a setting is added or its range changes, and garbage gives the defaults.
- **Pause menu** (`components/PauseMenu.tsx`): Esc on the game (or the toolbar's Menu button)
  opens it and `Game.setPaused(true)` freezes everything: no time passes, so cooldowns, timers
  and bolts in flight all wait. Esc or Resume carries on with focus back on the game; Restart
  starts a new game; Exit disposes it and shows a "Play again" screen.
- **Engine → React**: the `Game` handle (`setTuning()`, `setPaused()`, `dispose()`) plus the
  `GameEvents` callbacks passed to `createGame` (`onEnemiesDown(total)` feeds the Scoreboard,
  `onPlayerHealth(health)` the HealthBar and DamageFlash via `lib/hud.ts`). When the HUD needs more
  game state, add a callback there; React never touches three.js objects.

## Styling & UI

- **Tailwind CSS v4** via the `@tailwindcss/vite` plugin (configured in `vite.config.mts`). There is
  no `tailwind.config.js` and **no PostCSS config**: do not reintroduce
  `@tailwindcss/postcss`/`postcss.config.*` (it breaks the build's server pass). All Tailwind setup lives in
  `src/styles.css` (`@import 'tailwindcss'`, `@theme`, CSS-variable design tokens for light/dark).
- New design tokens go in `src/styles.css`: define the variable in both `:root` and `.dark`, then map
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

## Skills

Vendored agent skills live in `.agents/skills/` and are symlinked into `.claude/skills/`; versions
are pinned in `skills-lock.json`:

- `vercel-react-best-practices`: React performance and patterns
- `vercel-composition-patterns`: component composition / API design
- `vercel-react-view-transitions`: View Transition API in React
- `web-design-guidelines`: UI / accessibility review
- `writing-guidelines`: UI copy and prose

Project-owned skills live directly in `.claude/skills/` (not vendored, not in `skills-lock.json`):

- `functional-style`: the no-classes rule: pure transitions + `createX` factories

`.agents/` is excluded from oxlint and oxfmt.

## Code style: no classes

**Classes are forbidden.** No `class` declarations or expressions, no `extends`. Use pure
functions for logic (`(state, event) → state`, never mutating the input) and `createX()` factory
functions that close over the latest state for side effects (listeners, DOM, three.js), returning
an object of functions plus `dispose()`. Using a library's classes (`new THREE.Mesh()`,
`new Map()`) is fine. Enforced by oxlint (`max-classes-per-file: 0`). The `functional-style` skill
has the full pattern; `lib/keyboard.ts` + `engine/input.ts` is the reference example.

## Conventions

- Path alias `@/*` → `src/*` (resolved via Vite's `resolve.tsconfigPaths`).
- Vite plugin order in `vite.config.mts` matters: `tailwindcss()` → `tanstackStart({ spa: { enabled: true } })`
  → `viteReact()` (React's plugin must come **after** the Start plugin).
- TypeScript runs with `strictNullChecks` (not full `strict`); module resolution is `Bundler`.
- Generated files (`src/routeTree.gen.ts`) are excluded from oxlint and oxfmt via `ignorePatterns`
  in `.oxlintrc.json` / `.oxfmtrc.json`.

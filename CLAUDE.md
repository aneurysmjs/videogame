# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

This project uses **pnpm** (pinned via `packageManager` in package.json) and **Node 26**
(`.nvmrc`, which CI reads; `nvm use` in a shell that starts on another). package.json's
`engines` takes 22.18 or later, but not 23: the scripts are `.mts` that plain `node` must strip
the types of, which it does from 22.18 (and 23.6), and Vitest supports no Node 23. pnpm only
warns about `engines`, at `pnpm install`, and stops nothing. On an older Node the scripts fail
with `ERR_UNKNOWN_FILE_EXTENSION`, and `pnpm check` with them, so the pre-push hook checks the
Node first (below).

- `pnpm dev` — start the dev server on port 3000
- `pnpm dev:local` — the same, calling a videogame API run on this machine: Vite's mode
  `local-api`, whose committed `.env.local-api` sets `VITE_API_URL=http://localhost:4001` (see
  "The videogame API"). With the game server beside it, `/play` plays online: README.md's
  "Playing online on this machine"
- `pnpm build` — production build into `dist/client` (a **client** pass, a **server** pass used only
  at build time, then a prerender of the SPA shell; config/CSS issues often surface only in the
  server pass), then `scripts/check-build.mts`, which fails the build if the dev server's
  `/__content` route (the editor's Save to project) is anywhere in `dist/client`
- **Deploying is a push to `main`**: the `videogame` app on AWS Amplify Hosting builds it
  (`amplify.yml`) and serves it at https://main.d24byiwzgxjifk.amplifyapp.com. There is no deploy
  script. See "Hosting".
- `pnpm lint` / `pnpm lint:fix` — lint with **oxlint** (Rust-based; config in `.oxlintrc.json`, not ESLint)
- `pnpm fmt` / `pnpm fmt:check` — format with **oxfmt** (Rust-based; config in `.oxfmtrc.json`, not Prettier)
- `pnpm test:unit` — run Vitest (watch mode by default)
  - single run (CI-style): `pnpm test:unit run`
  - single file: `pnpm test:unit run src/path/to/file.test.tsx`
  - by test name: `pnpm test:unit run -t "test name"`
- `pnpm asset:add <download.glb> --as <id> --kind enemy|player|prop|weapon` — bring a model from
  Meshy into the game in one command (`scripts/add-asset.mts`): checks it, shrinks it, writes
  `assets/characters/<id>/model.glb`, its manifest entry and its definition's `clips` (a new
  type of enemy gets a definition). A prop (`--fit stretch|contain|tile`) goes to
  `assets/props/<id>.glb` with a definition in `content/props/`; a weapon, laid along its
  barrel first, to `assets/weapons/<id>.glb`, its definition in `content/weapons/` given the
  model (a new one copied from the first weapon's). `--dry` writes nothing; see "The
  character's model", "Props" and "Weapons".
- `pnpm characters` — make the characters' files small enough to ship
  (`scripts/pack-characters.mts`), and write `assets/manifest.json` again from them and the
  props: run it after adding an animation from Meshy, or changing a file in
  `assets/characters/` or `assets/props/` by hand (see "The character's model"). A test fails
  while an animation's file still has a mesh in it, and while the manifest no longer says what
  the files are.
- `pnpm assets` — what each file in `src/modules/game/assets/` costs (size, triangles, texture
  size) against its budget (`scripts/report-assets.mts`, see Testing). Exits with 1 over budget.
- `pnpm bench:cuts` — what the laser's cuts cost and what they leave (`scripts/bench-cuts.mts`,
  over `engine/cutBench.ts`): a cut of the soldier and each of its stages, rays, posing, the
  split on more and more triangles, the pieces a cut leaves, then every character's, test
  shape's and weapon's flaws.
  Seeded (`--seed <n>`, 1 by default): the same cuts every run, so only the times change. Its
  heap is V8's, weighed over a run of nothing but cuts: a typed array's numbers are not on it.
  The workbench's Cuts tab runs the same bench in a browser (see Laser).
- `pnpm server:build` — the game server's two bundles into `dist/play/` (`server.mjs`, the server;
  `client.mjs`, its scripted client), each one file that plain `node` runs with no
  `node_modules` (see "The game server")
- `pnpm server:start` — run `dist/play/server.mjs` on port 4002, with its settings from
  `server/.env` (copied from `server/.env.example`; the shell's win)
- `pnpm server:client` — two scripted players against it: one makes a room on yard, the other
  joins by its code, both walk at random, a line a second (`--url`, `--seconds`, `--origin`)
- `pnpm server:load` — the load test (`scripts/play-load.mts`, Docker): the server's image in a
  container the droplet's size, rooms of two filled step by step until ticks run late or memory
  nears its cap; a JSON line a step. `--steps 1 --hold 1800` is the long run
- `pnpm typecheck` — `tsc --noEmit`, then `tsc -p scripts` for the scripts (their own config:
  Node's module resolution, `strict`). **`vite build` transpiles but does not type-check**, so
  this is the only thing that catches type errors. Keep it green.
- `pnpm api:types` — write the API's types again from its OpenAPI specs
  (`scripts/generate-api-types.mts`; `pnpm api:types users` for one module). Run it after the API
  changes, and commit what it writes.
- `pnpm api:types:check` — fails, writing nothing, when a committed `*.generated.ts` is not what
  the API's spec gives now.
- `pnpm check` — `api:types:check`, typecheck, lint, `fmt:check` and the tests, one after the
  other: the gate.
- **A pre-push git hook runs `pnpm check`**, and a push goes only if it passes
  (`git push --no-verify` skips it). `pnpm install` installs the hook (`prepare` →
  `scripts/install-hooks.mts`; `pnpm hooks` does it again). It writes `.git/hooks/pre-push` and
  never replaces a pre-push hook it did not write; Graphify's hooks there are other files. It
  first checks that `node` is one `engines` takes, and stops saying which it is and to switch to
  `.nvmrc`'s when it is not; the range is written in the hook too, and
  `scripts/install-hooks.test.mts` (the hook run with a fake `node`) holds the two together. A
  change to the hook reaches `.git/hooks/` with `pnpm hooks`.
- **CI** (`.github/workflows/ci.yml`) would run the same checks on every push and pull request,
  but its job is **disabled** for now (`if: false`): the pre-push hook is the gate. Deleting
  that line is not enough to turn it on any more. `pnpm check` begins with `api:types:check`,
  which needs the API's specs, so the job must first check out `videogame-api` beside this repo
  (or point `VIDEOGAME_API_SPECS` at its `openapi/`).
- **So a push needs the API too**: `../videogame-api`, on a branch whose specs match the committed
  types, and the registry (or pnpm's cache) for `pnpm dlx openapi-typescript`.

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
(see "Online matches"). So, for the site:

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

**Theming** is kept in localStorage (and, signed in with an API, on the player's account: see
"Settings"), with no flash of the wrong theme:

- Theme (`'system' | 'light' | 'dark'`, default `'system'`: follow the device's light or dark
  mode) is stored under `preferred-theme` (`src/lib/theme.ts`); `system` is stored as no key at
  all (`saveTheme` removes it). It is **parsed, not cast** (`parseTheme`): it lands as the class
  on `<html>`, and `hidden` would blank the page.
- **`system` is resolved by the stylesheet**: the `dark` variant in `src/styles.css` holds for
  `.dark`, and for `.system` under `prefers-color-scheme: dark`, and the dark tokens are set in
  `:root`'s `@variant dark` block. Pure CSS, so the shell, built with `system`, is right before
  any script runs.
- A theme chosen needs `THEME_BOOT_SCRIPT`, inline in `<head>` (the root's `head().scripts`): it
  puts the saved theme on `<html>` before the first paint. React then reads it with
  `useStoredTheme` (`useSyncExternalStore`: the default while hydrating, then the saved one), and
  `<html>` has `suppressHydrationWarning` because the script may have changed its class.
- Exposed via `ThemeProvider` / `useTheme` (`src/components/providers/ThemeProvider.tsx`) as
  `{ theme, appearance }`: `appearance` is what the page looks like, the device's mode under
  `system` (`useMediaQuery(DARK_SCHEME_QUERY)`), which the header's toggle and the toaster read.
  It only reads: **the one way to change the theme is `useUpdateTheme`** (the settings module),
  which the header's `ToggleTheme` and the settings page both use. Other tabs follow through the
  `storage` event.
- Any new stored preference follows the same pattern: read and **parse** on load (default when
  missing or invalid, or with no storage), save on change. One that only a module uses lives in
  its `infra/` (e.g. `modules/studio/infra/tuning.storage.ts`).

**Languages**: English, Spanish and Russian, with **react-i18next**. The `i18n-text` skill has the
rules for adding text; in short:

- Every word a person reads comes from `src/locales/{en,es,ru}.json` (flat keys, sorted) through
  `t()`, or, if only an admin sees it, from the studio's files (below). **Keys are typed** (`src/i18next.d.ts`, from `en.json`): a key not in English fails
  `pnpm typecheck`. `src/lib/i18n.test.ts` holds Spanish and Russian to English's keys, each
  language's plural forms (`ru`: `_one`, `_few`, `_many`, `_other`) and the same `{{names}}`.
- **One instance per language** (`getI18n(locale)`, `src/lib/i18n.ts`, the files bundled and
  ready at once); the root hands the player's to `I18nextProvider` and sets `<html lang>`.
  Changing language hands down another instance: no global is changed.
- **Text that ships with a chunk of its own** is a namespace in its own files, never in
  `src/locales/`. The studio's is `studio` (`src/modules/studio/locales/{en,es,ru}.json`):
  everything only an admin sees (the editor, the workbench, the physics debug view, what frames
  cost, the slider rows and their units), about 480 keys a language. A key a player's page uses
  too stays in `src/locales/` (`common.none`, `game.pause.title`).
  - `addMessages(namespace, messages)` (`src/lib/i18n.ts`) adds it to every language's
    instance, made already or to come, as its chunk loads. Each instance has a store of its
    own, so it never reaches `RESOURCES`.
  - The studio reads it with `useStudioTranslation()` (in a component), `studioT(locale)`
    (outside one: tests, checks over a table) and `<Trans ns={STUDIO_NAMESPACE}>`. Its `t`
    reads `src/locales/` too for a key the studio's files lack (`fallbackNS`); the files' `t`
    never reads the studio's. Keys are typed in `src/i18next.d.ts` (a type import only,
    erased); keys as data are `StudioMessageKey`.
  - The same test holds it to the same rules, keeps its keys out of `src/locales/`, and pins
    the fallback both ways.
- **The choice is a stored preference**, like the theme (`src/lib/locale.ts`): picked on the
  settings page or in the account menu (both through the settings module's `useUpdateLanguage`),
  kept in localStorage (`preferred-locale`), parsed, followed by other tabs. A player picks a
  language or `device` (`LanguageChoice`), which forgets the choice (`saveLanguage` removes the
  key). With none, the browser's languages (`navigator.languages`: `es-CO` is `es`), else
  English. `useStoredLocale` reads the language to show; the prerendered shell and the first
  render are English.
- **Text kept as data holds keys**: a slider row's `label` and `hint` (`TUNING_FIELDS`,
  `HOLD_FIELDS`, `WEAPON_FIELDS`, `CAMERA_FIELDS`) are keys of the studio's text that
  `SettingSlider` translates, with the unit (`units.*`); a test holds every row to the studio's
  files. Maps of options are `Record<…, MessageKey>` (`StudioMessageKey` in the studio).
- **Not translated**: content (a definition's `label`, file, clip and sound names), and the
  checks' reports (`checkModel`, `contentProblems`, `clipProblems`), which the Node scripts print
  and the tests read.
- Tests render English (`config/vitest/setup.ts` registers that instance) and assert English
  text; another language is tested inside `<I18nextProvider i18n={getI18n('ru')}>`.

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
  `prompt: select_account`, `signOut`, and for deleting an account `reauthenticate` and
  `deleteSignedInUser`) and hands out plain `AuthUser` data (`lib/user.ts`), never Firebase's
  `User`.
- `AuthProvider` (in the root) loads Firebase with `import()` in an effect, so it stays out of the
  shell and the first bundle, and exposes `useAuth()` →
  `{ state, signIn, signOut, reauthenticate, deleteUser, accountSyncHeld, holdAccountSync }`.
  `signOut` says whether the player is signed out now (false when Firebase failed, in a toast).
  `infra/auth.ts` rejects as Firebase does, with a `code`, even with nobody signed in
  (`auth/null-user`).
  `state` is `loading` until Firebase reports the session (kept across reloads by Firebase
  itself), and `unavailable` when Firebase isn't configured: then nobody can sign in, so nobody
  can play.
- `SignInButton` is "Sign in with Google", disabled until Firebase has loaded so the popup opens
  straight from the click (browsers block popups opened later). The header's `AccountMenu` shows
  it, then the player's menu once signed in (the language, the leaderboard with an API,
  Settings, Sign out, and Delete account); the
  landing page shows a large one. Sign-in errors become a toast (`signInErrorMessage` gives the
  message's key); closing the popup is not an error and says nothing.
- **Firebase is still the sign-in, though the site is on Amplify** (see Hosting): the popup is
  Firebase's, on `lady-drones.firebaseapp.com`. Every domain the site is served on must be under
  Authentication → Settings → Authorized domains, or sign-in fails there
  (`auth/unauthorized-domain`, "Sign-in isn’t enabled for this address yet."). `localhost` and
  `lady-drones.firebaseapp.com` are there by default. `videogame.jero.dev` was added by hand, and
  lets in `www.videogame.jero.dev` too: Firebase takes a listed domain's subdomains. An Amplify
  branch's URL (`main.d24byiwzgxjifk.amplifyapp.com`, or `<branch>.d24byiwzgxjifk.amplifyapp.com`
  for another branch connected) is not on the list, so add it by hand to sign in there.
  `lady-drones.web.app` is the old Firebase Hosting site. The list can be read without signing
  in: Google's `getProjectConfig`, with the bundle's API key, answers `authorizedDomains`.
- **Only signed-in players play.** `/` renders `Home` (`src/modules/home/`): a spinner while
  `loading` (so a signed-in player never sees the landing page flash past), the game once
  signed in (keyed by `uid` and role: another player gets a new game, and so does an admin whose
  role arrives once the game has started), and `Landing` otherwise. Signing out unmounts the game.
- **Admins: the account's role**, read with `useAdminStatus()` → `{ isAdmin, pending }`
  (`adminStatus` in `lib/user.ts`, pure and tested). An admin gets the editor and their saved
  settings (`AdminGame`, which `Home` loads with `import()` for an admin only: see "The studio"),
  and the workbench; everyone else gets only the Menu button and plays with `DEFAULT_TUNING`.
  - **With an API, the account's role decides** (`role` on `PUT /v1/users/accounts/me`: `player`
    or `admin`). The API sets it from its own `ADMIN_EMAILS`, for a Google-verified email only, and
    holds every admin's route to it, so the page agrees with what the API allows. Until the
    account's sync answers it is `pending`; a failed sync leaves nobody an admin, and so does one
    held while the account is deleted, before it was read.
  - **A player's game is never held for the account.** `Home` keys the game by uid _and_ role, so
    the admin's game, started as a player's while the sync is on its way, starts again as theirs
    when it answers (`GameView` takes its tuning and its editor when it starts). With an API,
    the admin's game then waits (a spinner) for their draft to be read from their account (see
    Saved tuning), so it still starts once, from it. The workbench shows a spinner while it is
    `pending`.
  - **With no API** (`VITE_API_URL` unset) **there is no admin**: no account says so, and the page
    never decides it alone. `pnpm dev:local` has admins, through the local API's `ADMIN_EMAILS`.
    The browser's own list of admins, `VITE_ADMIN_EMAIL`, was removed in the API plan's Phase 6:
    it put the admins' addresses in the site's JavaScript.
- **Deleting the account** (`AccountMenu` → Delete account → `DeleteAccountDialog`, run by
  `useDeleteAccount`), in the one order that leaves nothing behind: Google asks who this is in a
  popup opened from the click (`reauthenticate`: Firebase deletes a user only after a recent
  sign-in, and nothing is deleted before it says yes); then `DELETE /v1/users/accounts/me` (the
  API's own 404, its `{ "error": … }` and nothing else, counts as done: any other, a proxy's or
  a wrong `VITE_API_URL`'s, never reached it); then Firebase deletes the user, which signs them out. If Firebase fails, they
  are signed out anyway and told to sign in and delete again. Before the DELETE the account's sync
  is held (`holdAccountSync`, in `AuthProvider`: `useAccount` is then disabled, its account still
  shown, and `useAdminStatus` no longer pending on one never read), and a sync already on its way
  is waited for, or its PUT could land after the DELETE and make the account again; one with no
  answer after `SYNC_WAIT` (60 s) fails the deletion, nothing sent. The hold is released only if
  nothing was surely deleted (`deletedNothing`: not sent, the API itself said no, or a 4xx from in
  front of it, given before the request was passed on). With no answer, or a gateway's 5xx, the
  API may have deleted it, so the hold stays and the toast says it cannot tell (trying again
  finishes the job, a 404 counting as done). Otherwise it lasts while that player stays signed
  in, so a sign-out that fails too (told in its own toast) syncs nothing; their next sign-in syncs
  afresh. **Both deletions are the clicking player's alone**: `deleteAccount({ uid })` sends that
  player's own token (`idTokenOf`, which the token middleware leaves as it is) and sends nothing
  once someone else is signed in, and `deleteSignedInUser(uid)` refuses anyone else
  (`auth/user-mismatch`), who is then not signed out either. Closing the popup says nothing;
  every other ending is a toast.
  The hold lives in the page: a reload while still signed in syncs, and so does another tab or
  device still open on the game, with a token from before the delete, good for up to an hour.
  Either makes a new, empty account: an open decision in the API's plan, not handled here.

**The videogame API** is a Rust service in its own repo (`../videogame-api`; its README says how
to run it). The browser calls it at `VITE_API_URL`, sending the signed-in player's Firebase ID
token as `Authorization: Bearer …`. The API checks the token and mints no credential of its own,
so there is no cookie and no session to keep here. The API is on another origin, so it must allow
this site's origin (its `CORS_ALLOWED_ORIGINS`), or the browser hides every answer from the page.

- **`VITE_API_URL` unset means the API is not called**: the game plays as before, with no
  admin.
  `readApiConfig` (`src/lib/apiConfig.ts`, pure, tested) takes an `http(s)` URL and drops a
  trailing slash. Anything else is `invalid`: logged once, and the API is not called.
- **The types come from the API's specs.** The API commits one OpenAPI spec per module
  (`openapi/<api-module>.json`). `scripts/generate-api-types.mts` turns each into
  `src/modules/<ui-module>/infra/<api-module>.generated.ts` with `openapi-typescript` (pinned in
  the script, run through `pnpm dlx`, started as the pnpm running the script, `npm_execpath`, with
  no shell: Windows' `pnpm.cmd` cannot be started by name, so run with plain `node` there it
  needs a standalone `pnpm.exe`, and without one says to run it through pnpm). It reads
  `../videogame-api/openapi`, or `VIDEOGAME_API_SPECS` (a relative one from where it is run: the
  root, through pnpm; blank is unset). `MODULES` says which UI
  module takes which API module: `users` → `auth`, `settings` → `settings`, `workbench` (the
  editor's draft) → `studio`, and `runs` (a player's games) and `play` (the tickets an online
  match is joined with) → `game`. The generated files are committed, never edited, and skipped by oxlint and oxfmt.
  `pnpm check` generates them again into a temp folder and fails on any difference (a file that
  is missing included), so a spec that changed without `pnpm api:types` stops the push.
- **Three files per API module**, in the UI module's `infra/`: `<m>.generated.ts`; `<m>.api.ts`,
  the module's client (`createApiClient<paths>()`); and `<m>.types.ts`, a name for each schema
  the UI uses (`Account`), so `components['schemas'][…]` is spelled nowhere else. A call is a
  function in `infra/` (`account.ts`'s `syncAccount`) that `unwrap`s the result; a hook in
  `hooks/` holds it in React Query, its keys in `<module>Keys.ts`.
- **`src/lib/apiClient.ts`**: `createApiClient` (openapi-fetch) adds the token to every request,
  but one that brings its own (`idTokenOf(uid)`: that player's, or none once someone else is
  signed in, for a call made for one player, as `deleteAccount`).
  `currentIdToken` loads Firebase with `import()`, and `getIdToken()` renews a token about to
  expire. When Firebase cannot renew it (offline, a revoked session), the request goes without a
  token, and the API answers it: a 401 `ApiError` where a player is needed. With no API it
  refuses to send at all: the path would go to this site, whose hosting answers anything with the
  shell and a 200. `unwrap` decides on `response.ok` (a gateway's 502 has no body, and
  openapi-fetch then gives no `error`). It throws an `ApiError` (`status`, `body`, and the API's
  own `{ "error": "…" }` as its message), which `isApiError` tells apart.
- **The account.** The API keeps one account per Firebase uid, made or brought up to date by
  `PUT /v1/users/accounts/me` (the same answer however often it is called). `AccountSync` (in the
  root, under `AuthProvider`, showing nothing) syncs it when a player signs in, and again every
  55 minutes (`ACCOUNT_SYNC_EVERY`), so a new name or photo reaches the API as Firebase renews the
  token. A sign-out marks that player's account stale, not refetched, so signing back in at once
  shows it and syncs it (it would otherwise stay fresh, and cached for minutes). Every other
  route that acts for a player answers 403 until the account exists: read it with `useAccount()`
  and wait for its `data`, not `isSuccess`, which a re-sync that failed turns false while `data`
  stays the account. A 4xx is not tried again, but a 401, a 408 and a 429 are, as a 5xx
  or a network failure is (twice: `SYNC_RETRIES`): a 401 is what a token Firebase could not renew
  for a moment gets, and each try asks for the token again; a 408 and a 429 say to try later
  (the API sends a 429 when the player's address has sent too many requests just now: 120 at
  once, then 5 a second, every route but health; a 408 comes from whatever is in front of it). An answer about another uid (signed out
  and someone else in on the way) is refused. A failed sync is logged and the game plays on, as a
  player's: the account is what says who is an admin.
- **Running both here**: the API on port 4001, with `CORS_ALLOWED_ORIGINS` holding
  `http://localhost:3000`, and `FIREBASE_PROJECT_ID=lady-drones` with **no**
  `FIREBASE_AUTH_EMULATOR_HOST`: the browser signs in with real Google tokens, and the API's
  default `.env` takes only the emulator's (every call would be a 401). Then `pnpm dev:local`.
  With 4001 taken (another project's API), give the API another `PORT`, put
  `VITE_API_URL=http://localhost:<port>` in `.env.local`, and run `pnpm dev` (in `dev:local`,
  `.env.local-api` wins over `.env.local`).
  Tests never reach the API: they mock `infra/<m>.api.ts` or a call (`infra/account.ts`), or
  give `createApiClient` their own `fetch`.
- **Settings** (`src/modules/settings/`: `/settings/preferences` and `/settings/account`, both
  `ssr: false` and behind `SignedInOnly`; the account menu's Settings item opens them). A
  player's theme and language, kept on their account by the API's `settings` module
  (`GET` and `PATCH /v1/settings/preferences`, through `infra/preferencesRepository.ts`, the one
  place that calls it, each call with that player's own token, `idTokenOf`). Who wins:
  - **localStorage stays the first paint**, and signed out, or with no API, it alone decides.
  - **Signed in, the account is the truth.** `PreferencesSync` (in the root, beside
    `AccountSync`, showing nothing) reads the settings once the account is ready
    (`usePreferencesOwner`: signed in, an API, the account synced and not being deleted; the
    API answers 403 before), and again as the page comes back into focus. A saved set (an
    `updated_at`), even `system` and `device`, is written into localStorage, which redraws the
    page. An account with nothing saved (`updated_at: null`) gets this browser's choices instead
    (`choicesToSendUp`: only what is not a default; none, and nothing is sent), once per answer.
    Nothing is written while a save is on its way (`useIsMutating` on
    `settingsKeys.savePreferences()`). A player's settings are dropped from the cache as they
    go (sign out, or their account being deleted). Their entry is there from sign-in (keyed by
    uid, the read held by `ready`), so a save can wait on it.
  - **A change** goes through `useUpdateTheme` / `useUpdateLanguage` (`usePreferenceSetting`):
    applied here at once, then `PATCH`ed with that field alone. A save first waits for the
    account's settings to be read (`whenRead`: the account's sync, then `PreferencesSync`'s read;
    a read that failed is made again, once), so a pick made just after sign-in shows as being
    saved, is sent once they are in, and the read does not undo it. What a save sends is worked
    out from that read: while the account has nothing saved, it carries the browser's other
    choices with it. Saves run one at a time, in the order they were made (one mutation
    `scope`), so the API applies them in that order. A save calls off a read on its way, and its
    answer is kept unless a later save's already is (`laterOf`, by `updated_at`). One that fails
    (the read or the sync it waited for included, or no read in `READ_WAIT`) puts the value
    back: on an account with a saved set, the account's, at once, or, while another save is on
    its way, as `PreferencesSync` writes the saved set once every save is in; with none, the
    browser's from before the pick, at once. One whose player went while it waited is abandoned
    (`wasAbandoned`): nothing is sent, the pick stays here, and nothing is said. A control shows
    the value being saved while it saves (the mutation's `variables`), and `SaveStatus` says
    saving, saved, or not saved.
  - `/settings/account` shows the Google account read-only (Google keeps the name and email),
    with Sign out and Delete account (`DeleteAccountDialog`). Deleting the account deletes its
    settings too, in the API (a foreign key's cascade).
  - **The name on the leaderboard** (its Leaderboard group, `HandleSetting`, only with an API):
    the one name a player picks to be shown by on the board, never their Google name. Picked,
    changed or let go of with `PUT` and `DELETE /v1/users/accounts/me/handle` (`setHandle`,
    `clearHandle` in `infra/account.ts`, each with the player's own token, through `useHandle`).
    It is checked here first against the API's shape (`lib/handle.ts`: 3 to 20 of `A–Z`, `a–z`,
    `0–9`, `_` and `-`, starting with a letter or a digit, trimmed), and kept as typed. The
    answer is the account, written into `useAccount`'s entry, so the name shows at once. A 409
    (another player holds it, in any case) and a 400 (a reserved name) show under the field.
    Deleting the account frees the name, and takes its places off the board.
- **Runs** (`src/modules/game/`): a signed-in player's games, kept on their account by the API's
  `runs` module (`POST /v1/runs`, `PUT /v1/runs/{id}/result`, `GET /v1/runs/leaderboards/{level}`;
  `GET /v1/runs` and `GET /v1/runs/stats` are there too, and nothing here reads them yet), through
  `infra/runsRepository.ts`, the one place that calls it, each call with that player's own token
  (`idTokenOf`). The API decides whether a result ranks, and keeps the player's best of each level
  and content version; the exit screen shows it.
  - **Whose:** `useRunOwner`: signed in, an API, the account synced (the API answers 403 before),
    and not being deleted. Admins too: the API keeps their runs and never ranks them.
  - **`Home` holds them** (`useGameRuns`, handed to `GameView` as `runs`; none by default, so a
    game anywhere else keeps none). The game never waits for the API: a start or a result goes out
    in the background, and one that fails is logged.
  - **A run begins as the game does**: as the mouse is first taken (until then the game stands
    still, so no game time passes). A game begun with no owner has no run, and so does one whose
    start would go out after `LATE_START_SECONDS` of game time (`lib/run.ts`): the API measures a
    run from its start's arrival, and does not rank a game time more than 30 s past it. A start
    is never tried again, for the same reason.
  - **It ends as the game does**, in one place: `GameView`'s game effect's cleanup, before
    `dispose()`, with the ending Exit or Restart set (`exit`, `restart`), else `left` (the view
    went: another page, signing out). What it sends is the engine's own count (`Game.played`:
    enemies down, deaths counted as she falls, and steps × `STEP` of game time), never the HUD's,
    which a Restart has already reset.
  - **Starts and results go one at a time, in order** (one mutation `scope`), so a Restart's
    result reaches the API before the next game's start, which would otherwise close that run
    unranked. A result waits for its start, and is sent only if the start answered; it is tried
    again twice on a failure that may pass (the API keeps the first result, so a resend is safe):
    a network's, a 5xx, or a 429 (the address sent too many requests just now), never another
    4xx.
    One sent as the player signs out goes with a token held from before.
  - **Closing the page** (`pagehide`; not hiding it, after which the game goes on) sends the open
    run's result with `fetch(…, { keepalive: true })` (`finishRunOnClose`), ending `left`, with a
    token held from before and renewed every `TOKEN_HOLD_EVERY` (4 min). A run whose start has not
    answered is left open; the next game's start closes it.
  - **The content version** (`lib/contentVersion.ts`) is a hash of the content the build ships,
    as the rules read it on the level played: every definition and that level, leaving out names,
    notes and decor. A change the rules read starts new bests; a typo fixed in a name does not.
  - **The exit screen** shows the player's best of the level after the game (`runs.exited`), and
    says when this game is it. The answer names its run, and `GameView` shows it only for the run
    of the game just exited, so a game that kept none never shows an earlier game's. With no
    answer, or no API, it is as before.
  - **The exit screen's rank** is the best's place on its board (`place`: `{ rank, players }`),
    with a link to the board. It comes in the same answer as the best, so it follows the same
    rule, and costs no second call that another player's result could land between. It is the
    best's place, not this game's: a game that did not beat the best is answered with the place
    the best holds, so the line says "Your best ranks". No best (an admin's game, or none
    ranked), no place and no line.
  - **The leaderboard** (`/leaderboard`, `src/routes/leaderboard.tsx`: `ssr: false`, behind
    `SignedInOnly`, and sent to `/` with no API; opened from the account menu and the exit
    screen). `LeaderboardPage` shows `GAME_LEVEL`'s board for this build's content version
    (`readLeaderboard`, held by `useLeaderboard`), read once the account is synced and afresh
    each time it is shown (`gcTime: 0`, so a changed name never shows stale first): the top 10
    by enemies down, then by game time, ties sharing a rank; each player by their name or
    Anonymous; the player's own row marked (`is_you`, which the API sets from their token) and
    shown under the top when it is not in it; and how many players there are. A player with no
    name is told where to pick one. Admins' games are never on it. It imports
    `infra/content.ts`, so it stays in the route's own chunk, never in `__root`.
- **The deployed site's API is `https://videogame-api.jero.dev`**, the Amplify app's
  `VITE_API_URL` (see Hosting). Vite reads it at build time, so `main` is built again after it
  changes. The API lists the site's origins, `https://videogame.jero.dev` and
  `https://www.videogame.jero.dev`, in its `CORS_ALLOWED_ORIGINS` (a GitHub variable on
  videogame-api, taken at its next deploy). An origin missing there has every call blocked by
  the browser. **It held end to end on 2026-12-15:** a player signed in with Google on the site,
  played, and the exit screen showed their best, which only the API's answer for the run shows.

**Hosting** is **AWS Amplify Hosting**: the `videogame` app (`d24byiwzgxjifk`, us-east-1),
connected to this GitHub repository, at **https://videogame.jero.dev**. Firebase stays for sign-in
only (see Auth).

- **The domain** is the app's, for `main`: `videogame.jero.dev` and `www.videogame.jero.dev`.
  Its DNS is at name.com: both are CNAMEs to the app's CloudFront
  (`d117qtp3p4o72i.cloudfront.net`), and a third is the certificate's validation record, which
  has to stay there for the certificate to be renewed. All three, and the domain's status, come
  from `aws amplify get-domain-association --app-id d24byiwzgxjifk --domain-name <domain>`.
  It was verified on 2026-12-15. Until a domain is, it serves CloudFront's own certificate,
  which browsers refuse.
- **A push deploys.** A push to `main` builds the site and serves it at
  https://videogame.jero.dev and https://main.d24byiwzgxjifk.amplifyapp.com. Another branch is
  built once it is connected to the app, then on each push, at
  `https://<branch>.d24byiwzgxjifk.amplifyapp.com` (a `/` written `-`: `chore/amplify` is
  `chore-amplify`). There is no deploy script, and the pre-push hook stays the gate: Amplify only
  builds. To connect a branch, and to build one again:

  ```sh
  aws amplify create-branch --app-id d24byiwzgxjifk --branch-name <branch> --stage DEVELOPMENT --enable-auto-build
  aws amplify start-job --app-id d24byiwzgxjifk --branch-name <branch> --job-type RELEASE
  ```

- **The build is `amplify.yml`**, which wins over the console's build settings. On Amazon Linux
  2023, as a user with `sudo`: `libatomic` (Node 26 does not start without it), `.nvmrc`'s Node
  through nvm (without the image's default global packages, 45 s a build), the pnpm that
  `packageManager` pins through npm (Node 25 and later ship no corepack),
  `pnpm install --frozen-lockfile` (pnpm's store cached), then `pnpm build`; `dist/client` is
  served. About two minutes.
- **Its `VITE_*` are the app's environment variables**, never `.env.local`, which is not in git:
  each of `.env.example`'s that is set, and `VITE_API_URL` (`https://videogame-api.jero.dev`) for a
  site that calls the API. The code reads each `VITE_*` by name, never `import.meta.env` whole, so
  Vite writes into the bundle only the variables it reads; a variable set here and read by nothing
  stays out of the site. Set them in the console, or
  with `aws amplify update-app --environment-variables`, which replaces them all. Without them the
  build passes and nobody can sign in. A change shows at the next build.
- **A page is the shell, a file is a file.** The rewrite rule lives on the app, not in the repo
  (`aws amplify update-app --app-id d24byiwzgxjifk --custom-rules file://<file>`):

  ```json
  [{ "source": "</^[^.]+$/>", "target": "/index.html", "status": "200" }]
  ```

  A path with no dot gets the shell with a 200 (`/workbench`, `/workbench/`, `/no-such-page`,
  where the app's own 404 page shows, `src/routes/$.tsx`). A path with a dot is a file, or
  Amplify's 404, so a file missing under `/assets/` (one a page left open from before a deploy
  asks for) never comes back as the shell: on Firebase it once did, with a 200, and the game
  failed with a MIME error. It replaced Amplify's default rule (`/<*>` → `/index.html`,
  `404-200`), under which `/workbench` was a 301 to `/workbench/`, and that a 404. Don't take the
  rewrite example in Amplify's docs either: it lists the extensions to leave alone, without
  `.glb`, `.wav` or `.mp3`, so the game's models and sounds would be the shell. A client route
  with a dot in it would be a 404: don't make one.

- **The headers are `customHttp.yml`**, which wins over the console's. Amplify's CDN honours its
  `Cache-Control`, and each deploy clears the CDN's cache. `no-cache` on every page, so a deploy
  is picked up at once, and `public, max-age=31536000, immutable` on `/assets/*`, whose names
  change with their content. Both patterns match an asset, and `/assets/*`'s is the one sent.
- **Done when it held**: `chore/amplify` was connected and built (Node 26.15.0, pnpm 10.13.1). On
  its URL, `/`, `/workbench`, `/workbench/`, `/settings/account` and `/no-such-page` were the
  shell with a 200 and `no-cache`; a `.js`, a `.glb` and a `.wav` under `/assets/` came back as
  themselves, for a year and `immutable`; `/assets/no-such-file.js` was a 404 with no HTML; and
  the bundle carried the Firebase config. Sign-in was not tried there: that URL is not among
  Firebase's authorized domains (see Auth). On `https://videogame.jero.dev` it was, on
  2026-12-15: Google sign-in, a game, and the best on the exit screen.
- The old Firebase site (`lady-drones.web.app`) still serves its last deploy. Taking it down is
  undecided, and whatever is done must leave Firebase's sign-in page
  (`lady-drones.firebaseapp.com/__/auth/handler`, where the popup opens) answering.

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
language, kept on their account, above), `home` (`/`: the landing page, or the game once signed
in) and `studio` (the admin's tools: the editor beside the game, and the `/workbench` page, see
"The studio" and "The workbench").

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
  pipeline in `game/infra/` (`assetShrink`, `assetFacts`, `assetIntake`, `photoBox`), which the
  scripts and tests use and the browser never loads.
- **The physics debug view** (phase 6 of the grenade launcher's spec; `studio/lib/physicsDebug.ts`,
  `studio/engine/physicsDebug.ts`): what the physics engine holds and what the blasts saw, drawn
  over the game. Switched on from the admin's toolbar at `/` (`PhysicsDebugButton`, then its
  legend under what frames cost, `PhysicsDebugLegend`) and in the workbench's Arena (its Debug
  switch); off as either opens.
  - **What it draws**: every collider as Rapier draws it (`PhysicsWorld.debugLines`: the level,
    each grenade, her and the enemies as the boxes they are to it, each body's axes; dark while
    asleep), hidden by what stands in front; and over everything, each grenade's path flown
    (kept 2 s after it goes), the arc it would fly with nothing in its way (to the first block
    or the floor), its velocity (an arrow as long as a tenth of a second of it), where bodies
    touched and the surface's normal there (from the world's steps, `PhysicsWorld.watch`,
    fading over 1.5 s of game time), and each blast while it is drawn: its centre, its reach (a
    sphere as three circles), rings where its damage is down to ¾, ½ and ¼ (`radiusAtShare`),
    and the lines it saw everyone in reach along, green clear and red blocked (`sightLinesOf`
    over `Explosion.among`). Two draw calls (`LineSegments`, colours by vertex).
  - **How it reaches the game without the game knowing it**: `Game.setOverlay(make)` takes a
    `MakeOverlay` (`engine/frame.ts`), given the scene, the setup and the world as they are when
    asked, and syncs what it makes after the game's views each frame; `null` takes it away, and
    `dispose()` releases it before the world. `GameView` passes `GameTools.debug` on (a game
    never given one is never asked); `EditableGame` and `ArenaTab` get it from
    `usePhysicsDebug(on)`, which loads `studio/engine/physicsDebug.ts` with `import()` the first
    time it is switched on. A player's page has no button, no switch and none of its code.
  - **Off, it costs the frame nothing**: no overlay is one `null` check a frame, and nothing of
    it is loaded. On, it is the admin's: Rapier's debug lines are worked out each frame.
  - **Tested**: the pure part (`physicsDebug.test.ts`: paths, contacts on game time, the arc
    and where it stops, the falloff rings against `blastShare`, the sight lines over a
    barricade, the arrows), the world's two answers (`physicsWorld.test.ts`), and the switches
    (`EditableGame.test.tsx`, `ArenaTab.test.tsx`: the game given it, a new game too, and
    `null` when switched off).
- **Its text is its own** (`src/modules/studio/locales/`, see Languages): about 480 keys in
  three languages, in its chunks alone. Measured on 2026-12-16, what every page preloads went
  from 327 KB to 298 KB gzipped (105 KB less before gzip); the studio's text is in the one chunk
  its pages share.

Files must not be named `*.client.ts` or `*.server.ts`: TanStack Start reserves those patterns and
its import protection refuses them in the other environment, breaking the build's prerender.

## The game (`src/modules/game/`)

A 3D game rendered with **three.js**, driven by plain TypeScript. **React owns the page and the HUD;
the engine owns everything inside the canvas.** They are separate on purpose:

```
src/modules/game/
  content/      # what the game is made of, as JSON (see "Content" below): checked, never code
    enemies/    #   a type of enemy a file (soldier.json, runner.json, rocketeer.json): drop one
                #   in, a new type
    player.json #   the player: model folder, tuning defaults, hold, the weapon she carries,
                #   her launcher (on key 2), held on her shoulder (launcherHold), and her
                #   grenade launcher (on key 3)
    weapons/    #   a weapon a file (rifle.json, light-rifle.json, compact-gun.json,
                #   iron-reaper.json, rocket-launcher.json, grenade-launcher.json), named for
                #   its id: its look (and model, if it has one), its three points, its shots'
                #   look and what they do; a launcher's rockets (`launcher`), a grenade
                #   launcher's grenades (`grenade`)
    drones.json #   the drones: tuning defaults, shot look
    camera.json #   the camera behind the player: where it sits and looks, over her shoulder,
                #   how fast the mouse turns it and how far it tilts, how it follows, when a
                #   drone in its way fades
    sounds.json #   each named sound's recording, volume and pitch variation; the loops' files
    levels/     #   a level a file (yard.json: the game's; courtyard.json; arena.json: the
                #   workbench's), named for its id: floor, spawn, blocks, patrols, decor
    props/      #   a prop a file: its model in assets/props/ and how it fits a box (wall.json)
  lib/          # pure game logic: no three.js, no DOM, no React — unit-tested
    content.ts  # the definitions' types (EnemyDefinition, WeaponDefinition, Content…), carriedBy
                #   (a character's weapon as it carries it; carriedLauncher, her launcher),
                #   rosterOf, defaultTuning,
                #   contentProblems (what the schema can't see: sounds exist, numbers fit the rules)
    level.ts    # what a level is to the rules (Level, Block and its BlockKind, EnemySpawn), and
                #   COVER: the sizes of a wall, a pillar and a barricade
    levelChecks.ts # validateLevel(level): the rules every level is held to, as LevelProblems
                #   (check, message, and the blocks, patrols and places it is about)
    propFit.ts  # propPlacements: where a prop's model goes in a box (stretch, contain, tile)
    weaponModel.ts # weaponFrame: how to lay a weapon's model (butt at 0, barrel along +z, its
                #   thinner end the muzzle, on the axis); handPlaces: where the hands go on it
    photoBox.ts # a box that wears a photo: straighten (the face seen at an angle, made
                #   straight), reliefOf and normalMap (height from its shading), the faces laid
                #   out on one texture, boxMesh; photoBox does it all (scripts/make-wall.mts)
    clock.ts    # tick(): the fixed step as a pure function of frame time, time scale and
                #   single steps (stepOnce); STEP, MAX_FRAME_TIME, TIME_SCALE; beatScale: the
                #   beat of slow motion after a kill, on real time
    game.ts     # the step (see "The step"): stepGame(state, { input, dt, setup, ports }) →
                #   { state, events, cameraYaw }; GameState (the whole game as plain data),
                #   GameSetup (what it is played on), GameInput, GameEvent; ENEMY_CUTTABLE,
                #   ROCKET_CUTTABLE; inHand (the weapon on the key she picked)
    physics.ts  # stepPlayer(state, { input, level, dt }) → next state; a jump, and one more in
                #   the air (risingOnAirJump); knock (a blast throws her)
    controls.ts # intent + camera + pointer → camera yaw, heading (to the pointer) and MoveInput
    orbit.ts    # third-person camera math: look, offset (no zoom: the distance is a setting)
    camera.ts   # the camera's settings (CameraSettings) and their rows (CAMERA_FIELDS), which
                #   the workbench's sliders and the content's schema are built from; orbitOf (the
                #   normal view), catchUp (how it follows), droneOpacity, cameraProblems
    keyboard.ts # keyboard state + pure transitions (keyDown, keyUp, readIntent; readLaserKey,
                #   readWeaponKey: 1 her gun, 2 her launcher, 3 her grenade launcher;
                #   readReloadKey: R)
    mouse.ts    # mouse aiming with a locked pointer: movement → turn and tilt (pointerMove, at
                #   the camera's mouseSpeed, between its tilts), the buttons; retuneMouse (new
                #   settings under a game), lookFrom (put it at a view)
    cameraCollision.ts # keeps the camera in front of blocks and over the floor, and over her
                #   shoulder short of a block (clearShoulder); fades the character up close
    ray.ts      # ray vs box (slab test) and clear lines of sight, shared by camera collision,
                #   shooting, enemies and drones
    shooting.ts # aim, projectiles in flight (stepFlight, launch, sweepProjectile) and the
                #   player's weapon
    magazine.ts # her weapons' magazines, the weapon's behaviour apart from what it fires
                #   (MagazineTuning, Magazine): canFire, handleMagazine (a round spent, a reload
                #   begun, a dry click), loadMagazine, putAway, callOffReloads
    rockets.ts  # a launcher's rockets (LauncherTuning): fireRocket, stepRockets (nose first,
                #   bursting where they hit or at their range), motorBurns (a cut rocket's
                #   halves: duds, the motor's burning on a moment)
    explosions.ts # what a blast does, whatever burst (see Explosions): BlastTuning, Burst,
                #   blastShare (linear falloff), exposureOf (how much of someone it sees),
                #   blastWounds (hurt and thrown), blastShoves (an impulse over each thing's
                #   mass), blastSafe; the explosions drawn (addExplosion, ageExplosions)
    salvo.ts    # a grenade launcher's salvo (SalvoTuning): stepSalvo (idle, charging, firing),
                #   rangeAt (how far it has charged), targetAhead (the circle's middle),
                #   impactPoints (a point in it for each grenade); Targeting, what is drawn of it
    grenades.ts # a grenade launcher's grenades (GrenadeTuning): lobVelocity and lobShot (the
                #   arc that lands one on a point), arcAhead (that arc, to draw), launchGrenade,
                #   flyGrenades (into the
                #   physics engine's world, stepped there, burst as their detonation says,
                #   taken out once), burstsOn, grenadeMembership; GRENADE_SETTINGS (what of
                #   them the editor tunes: grenadeSettingsOf)
    explosionLook.ts # how a grenade's blast looks, from its id and age (blastLook: flash,
                #   flames, sparks, smoke, shockwave, light; BLAST_LOOK), groundBelow
    trail.ts    # a grenade's smoke trail: dropsAlong (a puff every so far), trails (only
                #   flying fast), trailPuff (a puff as it ages, and as its grenade goes)
    shake.ts    # the camera shaken by a blast, on real time: feltAt, jolt, settle, shakeTurn
    recoil.ts   # a weapon's recoil, only seen (RecoilTuning): kickOf (the weapon back and its
                #   muzzle up, on game time), viewKickOf (the view up, on real time), kickedPose
    weapon.ts   # the weapon each character holds: where (HoldPlace; Hold, with the weapon's
                #   muzzle: weaponHold), how it is aimed and carried (aimWeapon, holdWeapon), and
                #   its muzzle (muzzleOf), where every shot leaves; HOLD_FIELDS, BULK_FIELDS and
                #   POINT_FIELDS (WEAPON_FIELDS), the rows the workbench's sliders and the
                #   definitions' schemas are built from; POINT_MARKS, the points' colours;
                #   reloadPose (a reload as it is drawn: the weapon let down, the hand back)
    arm.ts      # an arm as two bones: where the elbow goes for a hand to be somewhere (bendArm)
    laser.ts    # the laser: on/off and the cuts waiting their turn (LaserWeapon), the beam
                #   (castBeam, sweepBeams), the cut a stroke of the beam across a solid makes
                #   (traceStroke), and which of the faces it makes the cut goes through
                #   (facesCut); ShownBeam, the beam to draw
    cuttables.ts # what the laser cuts, as a table of kinds (Cuttable: its things, being cut,
                #   a graze; the pieces always one, PIECE_KIND), the port (LaserPort), and the
                #   cutting whatever is cut: solidsOf, sweepLaser (in each thing's frame, a cut
                #   a step, the rest queued), makeCut
    bodies.ts   # the physics engine as the step sees it (see The physics engine): BodiesPort
                #   (push: an impulse), BallSpec, Mover (who a body can hit, placed each step),
                #   BodyState, Touch;
                #   PHYSICS (gravity, timestep, the edge); LAYERS and interactionGroups;
                #   levelSolids (the level as cuboids)
    fragments.ts # rigid bodies for the pieces of what was cut: stepFragments (in parts while a
                #   piece is fast; the step's knocks, Knock), bodiesAfterCut, addFragments
                #   (crumbs burn, lasting ones count against the limit and the triangles held);
                #   a piece's thrust;
                #   heftOf and shoveFragments (a blast pushes them, by their weight); how
                #   easily one turns, from its mesh (Inertia, invInertiaOf)
    vec3.ts     # vector and quaternion helpers on plain { x, y, z } data
    enemies.ts  # enemy types (EnemyKind, Roster, rollType), moods, perception, fighting, searching,
                #   hearing, hits (woundEnemies: parts of one, from a blast), throws
                #   (throwEnemies, offItsFeet: a blast's), respawning: stepEnemies, hitEnemies
    tactics.ts  # the thinking behind a fight, as geometry: leadAim (aim ahead of a mover),
                #   pickSpot (where to shoot from), isHidden and pickShelter (where to get out
                #   of sight), pickBound and wayInShadow (the hidden place on the way somewhere,
                #   and how to come at it unseen), searchPoints (where to look for someone)
    navigation.ts # walkable grid + A* + path smoothing, for enemies finding their way
    drones.ts   # the player's drones: routes round the player, targeting, taking turns to fire,
                #   and two under her feet while she rises on a jump made in the air
    vitals.ts   # the player's health: damage, regen, going down, respawning
    hud.ts      # folds health reports into what the HUD shows (and counts hits for the flash);
                #   weaponHud (which weapon is in her hand, how far her launcher has reloaded,
                #   her magazines: magazineHud), sameWeaponHud, and weaponSlots (her weapons
                #   on their keys)
    sound.ts    # hear(): how loud and on which side a sound is for the player; per-sound volumes;
                #   hum(): the laser's loop, louder and higher as the beam swings; sizzle(): its
                #   other loop, where it lands; clankLoudness, paceClatter: the pieces' knocks
    enemySounds.ts # the enemies' sounds the editor gives (on animations, now and then) and
                #   stepEnemySounds(): which of them play this step, and where
    hash.ts     # chance(): a number in [0, 1) from a few integers, for pure "random" rolls
    stableJson.ts # a definition as its file's text: keys in the file's order, numbers tidied,
                #   laid out as oxfmt lays it out (so a saved file passes `pnpm fmt:check`)
    fixtures.ts # TEST_TUNING: the numbers rule tests play with, frozen (see Testing)
    testLaserPort.ts # createBoxLaserPort({ boxes }): a LaserPort of boxes (an enemy's hit box,
                #   another kind's from boxes), for tests of the step and of the cuttables (no
                #   meshes, no WebGL), which records what it was asked (calls, added)
    budgets.ts  # BUDGETS: what the game's files may cost; overBudget() names what goes over;
                #   PIECE_BUDGET: what the pieces of cuts may cost a frame (triangles held, cuts
                #   a step, draw calls)
    assetChecks.ts # checkModel: what makes a model one the game can use (errors, warnings,
                #   notes), over what was read from its file (ModelInspection); CUTTING: how
                #   the laser takes each kind, so what an open mesh is (an error, a warning)
    quantization.ts # how a quantized skinned mesh is put back (Quantization, in its extras)
    stats.ts    # frame times for the admin's readout: recordFrame, frameTimes, GameStats;
                #   meterLaser (the laser's port, its rays and cuts timed), RayCost
    tuning.ts   # what the editor can change (Tuning, DEFAULT_TUNING) and its slider table
    run.ts      # a game as the API keeps it (see Runs): tallyAfter (enemies down, deaths as she
                #   falls), PlayedGame, runResult, startsTooLate, clockTime
    contentVersion.ts # contentVersion(content, level): the hash a run's bests are kept by
    character.ts # the main character's tuning (speed, height, strides, turn, the beat of slow
                #   motion); gaitOf(): walk, run, back up, stand or jump, and how fast to play
                #   it; the jump's timing;
                #   liftedAir(): how far through the jump she is shown while drones lift her
    online/     # a match online, the rules the site and the game server share (`server/`):
                #   protocol.ts (every message, read with zod: readClientMessage,
                #   readServerMessage, encodeMessage, CLOSE_CODES), room.ts (a room's seats
                #   and its step: takeSeat, dropSeat, returnToSeat, leaveSeat, queueSeatInput,
                #   stepRoom, rosterOf, welcomeOf; TICK_RATE), inputQueue.ts, spawns.ts,
                #   roomCodes.ts (freshRoomCode, isServerCharacter), versions.ts (the rules and
                #   content hashes a hello carries: rulesFiles, rulesHash, contentHash,
                #   isServerEntry), interpolation.ts (the site's alone: CLIENT_ONLY)
    onlineClient/ # the site's side of a match, outside online/ so the rules hash never covers
                #   it: inputs.ts (inputFor: the keys and angles a step sends, each angle
                #   wrapped to within a turn, sentAngle; NOTHING_PRESSED), session.ts (the
                #   connection's rules: afterClose, from a close and what came before it to a
                #   retry or an Ending; RECONNECT, retryDelay, ticketEnding, offersOf),
                #   roster.ts (rosterNews: who joined, dropped, came back or left; seatLabels),
                #   roomLink.ts (typedRoomCode, roomLink), meter.ts (metered, rateAt: a
                #   second's count and bytes, for the readout)
  engine/       # three.js + DOM, no React
    createGame.ts  # single-player: the loop (input → stepGame → events played → views
                   #   synced), the laser's port over the views, the shake and the kick of the
                   #   view; the Game handle
    createOnlineGame.ts # a match online: no rules of its own, every seat drawn from the
                   #   server's states through the interpolation buffer; the keys and angles
                   #   sent 60 times a second; name tags over the others' heads; the OnlineGame
                   #   handle (welcome, state, setLabels, setActive, play, bufferDepth, dispose)
    stage.ts       # createStage: the renderer (no shadows on a low tier) and its canvas, the
                   #   scene with its sky, fog and the level (createWorld); fit (the canvas and a
                   #   camera's aspect to the container, as it resizes); dispose
    followCamera.ts # createFollowCamera: the camera behind a character, over her shoulder and
                   #   in front of blocks, turned by the mouse (place, aimRay, distance, lens,
                   #   setLens); what both engines look through
    frame.ts       # GameFrame (what a frame draws from) and FrameView (sync, dispose);
                   #   MakeOverlay and OverlayParams: what a game lends something drawn over it
                   #   from outside (the studio's physics debug view, Game.setOverlay)
    world.ts       # createWorld: draws a level's floor and blocks, a block with a prop as its
                   #   model once loaded (its box until then), decor; ready, dispose
    props.ts       # propShape (a prop's model, its meshes merged), createPropMeshes
                   #   (one InstancedMesh a part for every box sharing it), loadPropShape
    character.ts   # createCharacterView: the player's model (a .glb) and its walk/idle, or the
                   #   capsule stand-in, weapon in hand (wield: another one); fitModel sizes and
                   #   places a loaded model; createAnimator plays its clips (on the player, or
                   #   on each enemy's cloneBody)
    weapon.ts      # createWeapon: a weapon drawn from boxes and a barrel (a WeaponDesign) as
                   #   one mesh, its parts hidden for the laser, or from its model (a
                   #   PropShape); createWeaponShapes: the weapons' models a
                   #   view draws, each loaded once; createMuzzleFlash
    hold.ts        # createArmament: a character's weapon and its arms on it (findArms, the bones
                   #   bent each frame after the clips), its muzzle and its three points drawn,
                   #   its kick (fire(recoil)) and its reload drawn; closeHands: the fingers,
                   #   closed at load
    pose.ts        # createPosedMesh: a skinned mesh as a plain one, in the pose it is drawn in
    dequantize.ts  # dequantize: a loaded model's mesh back in 32-bit metres, as before shrinking
    input.ts       # createKeyboardInput: DOM key events → lib/keyboard
    mouseLook.ts   # createMouseLook: DOM pointer events → lib/mouse (look + trigger); a click
                   #   locks the pointer to the game (Pointer Lock), Escape lets go
    shots.ts       # createShotView: draws projectiles (tracers) and impacts
    rockets.ts     # createRocketView: rockets (closed solids, the laser cuts them: solid) with
                   #   a flame
    explosions.ts  # createExplosionView: a grenade's blast as blastLook says, in three layers
                   #   of particles and a pool of lights; a rocket's as its fireball, as before
    grenades.ts    # createGrenadeView: grenades where the physics engine's world has them,
                   #   between its last two steps, a light blinking quicker as the fuse runs out,
                   #   and their smoke trails; a launcher's grenades are copies of three
                   #   instanced meshes, four draw calls however many fly
    targeting.ts   # createTargetingView: the salvo's circle, flat on the floor and on the tops of
                   #   the blocks it reaches, and the arc to it, as dots
    particles.ts   # createParticles: a layer of particles in one draw call (an instanced quad,
                   #   shaped in its shader), facing the camera or lying flat, added or mixed
    laserBeam.ts   # createLaserBeam: where a ray meets the actual meshes (firstHit), the beam
                   #   drawn, and a cut's burst (burst: sparks and a bright line along its edge)
    meshRay.ts     # firstHit: where a ray first meets a mesh, as THREE.Raycaster says, in a plain
                   #   loop over its arrays
    geometrySlicer.ts # sliceGeometry: one BufferGeometry and a plane → two closed geometries,
                   #   and the faces it closed them with
    lumps.ts       # what a cut leaves, lump by lump: lumpsOf (triangles that hang together,
                   #   one again across a face not cut, measured to their second moments),
                   #   piecesOf (lumps that touch), gather
    physicsWorld.ts # loadPhysics (Rapier, loaded and started once a page), createPhysicsWorld:
                   #   a world a game on its level, the BodiesPort the step moves bodies by
                   #   (balls, and the people they can hit as kinematic boxes: place); its
                   #   colliders as Rapier draws them (debugLines) and its steps heard (watch)
    fragments.ts   # sliceSolid: cut what is on screen into its pieces, one mesh each (and the
                   #   outline of the faces cut, for the burst); createFragmentView draws them
    scars.ts       # where a cut marked a piece: SCAR, a vertex's distance to a cut, the cut's
                   #   time and its face (addScar; markSplit spreads it over the surface)
    cutLook.ts     # createCutLook: one material for every cut face, one variant of each
                   #   surface with the rim; CUT_LOOK, PLAIN_CUT, CutMarks
    meshChecks.ts  # what a mesh is, measured: openingOf, areaOf, lumpsOf, openEdgesOf,
                   #   zeroAreaTriangles, triangleCount (for the bench and the slicer's tests)
    testShapes.ts  # the slicer's test shapes: TEST_SOLIDS, legs (an arch), stemWithCap (F2),
                   #   sphereWithGap (F3), prismOn a STAR or a FOLD (F4), tee (a T, R2)
    cutBench.ts    # the cut bench (`pnpm bench:cuts`): runCutBench, runShapeChecks, crossCuts,
                   #   cutAgainAndAgain, loadBenchBody, and their lines; seeded (randomPlane).
                   #   The engine's measuring tool: the slicer's tests use it too
    cutBenchPage.ts # benchInPage: the bench on the soldier from the page's store (the Cuts tab)
    enemies.ts     # createEnemyView: enemies (their type's model, or robots), mood light,
                   #   wind-up flare, health bars
    drones.ts      # createDroneView: drones, with an eye and a band lit by what they are doing,
                   #   and a jet under one that lifts her
    sound.ts       # createSoundPlayer: loads the recordings, plays cues (by name, or any file
                   #   of the folder with playFile) and keeps loops going with Web Audio
  assets/
    sounds/        # the recordings (.wav, .mp3), with a README saying where each came from, and
                   #   the laser's sounds, the pieces' clank and a weapon's reload, made by
                   #   scripts/make-laser-sounds.mts
    characters/    # a folder a character (player/, enemy-type-1/, enemy-type-2/), from
                   #   Meshy.ai: model.glb (the rigged mesh, with or without clips) and
                   #   animations/<part>.glb (a clip a file, named for what it plays); README:
                   #   how to export
    props/         # a prop's model a file (<id>.glb), from `pnpm asset:add --kind prop`: wall.glb,
                   #   made from a photo (scripts/make-wall.mts); README
    weapons/       # a weapon's model a file (<id>.glb), from `pnpm asset:add --kind weapon`,
                   #   laid along its barrel: iron-reaper.glb, from Meshy.ai; README
    manifest.json  # every character, prop and weapon file: kind, bytes, triangles, texture, clips,
                   #   source, licence (written by `pnpm characters` and `pnpm asset:add`, never
                   #   by hand)
  infra/
    content.ts     # CONTENT: every file in content/, parsed (enemies, props and levels by a
                   #   glob); DEFAULT_TUNING; GAME_LEVEL ('yard'), ARENA_LEVEL ('arena')
    content.schema.ts # zod schemas for each definition, built from the slider table; readContent
    characterModels.ts # characterModel(name), enemyModelsOf(definitions): find each character's
                   #   model.glb and its animations/ by its folder (a glob, so none is fine)
    propModels.ts  # propModelsOf(props): each prop's assets/props/<model>.glb (a glob, so none
                   #   is fine); weaponModelsOf(weapons), each weapon's assets/weapons/<model>.glb;
                   #   modelFileSize, a character's, a prop's or a weapon's size from the manifest
    weaponModel.ts # layWeapon: a weapon's .glb laid in a weapon's frame (lib/weaponModel.ts),
                   #   before it is shrunk: Node only, for `pnpm asset:add --kind weapon`
    photoBox.ts    # readRaster (a photo, with sharp), photoBoxModel (lib/photoBox.ts's box as a
                   #   .glb): Node only, for scripts/make-wall.mts
    levels.test.ts # every level file passes validateLevel; the yard as it was as code, and its
                   #   fights replayed with and without props
    soundFiles.ts  # SOUND_FILES: every recording in assets/sounds/ by file name (a glob)
    tuning.schema.ts # zod schema for a Tuning, for the content's types of enemy; parseSavedTuning
    runs.generated.ts # the API's runs module's types (pnpm api:types; never edited); runs.api.ts
                   #   (its client), runs.types.ts (Run, PersonalBest, FinishedRunAnswer,
                   #   BoardPlace, Leaderboard, LeaderboardEntry)
    runsRepository.ts # a player's runs: startRun, finishRun, finishRunOnClose (keepalive);
                   #   readLeaderboard (a level's board, as the player sees it)
    play.generated.ts # the API's play module's types (pnpm api:types; never edited); play.api.ts
                   #   (its client), play.types.ts (PlayTicket)
    playTickets.ts # requestPlayTicket: a ticket to join a room by its code or make one on a
                   #   level, and the game server to take it to
    playConnection.ts # createPlayConnection: a match's socket, from the ticket to its end: hello,
                   #   pings, every close code's rule (session.ts), reconnecting, leave on
                   #   pagehide; NetStats for the readout. Its browser parts (the socket, the
                   #   ticket, the clock, the page) come in as PlayConnectionDeps
    playVersions.ts # PLAY_VERSIONS: the rules and content hashes Vite writes into the bundle
    assetFacts.ts  # readAssetFacts: what each file in assets/ costs, read from disk (Node only:
                   #   the budgets' test and `pnpm assets`, never the bundle); inspectModel (what
                   #   is in a .glb, for the checks); the manifest (refreshManifest,
                   #   manifestProblems)
    assetShrink.ts # shrinkModel: prune, weld, quantize, WebP textures (Node only)
    assetIntake.ts # intakeDefinitions: what `pnpm asset:add` writes into content/ (pure)
    assetManifest.ts # MANIFEST: assets/manifest.json, parsed (assetManifest.schema.ts: its zod
                   #   schema, on its own so a script can import the types)
    assetStore.ts  # createAssetStore: each file fetched once, held while used, with progress
    testModel.ts   # testModel, testProp, testWeapon (a rifle of boxes lying as Meshy's do;
                   #   shippedTestWeapon, laid and shrunk): small .glb files made by hand, for the
                   #   asset tests
  hooks/        # React Query: gameKeys; useGameRuns + useRunOwner (each game's run: see Runs);
                #   useLeaderboard (the board, as the signed-in player sees it)
  components/   # React: GameView mounts the engine (and has places for the studio's tools:
                #   GameTools); PlayerHud (HealthBar, Scoreboard, DamageFlash), WeaponBar (her
                #   weapons, the reload), Crosshair, MouseHint and ControlsHint are HUD;
                #   GameToolbar is the menu's button (after any tools); PauseMenu is the menu over
                #   a paused game; LoadingBar shows the models coming; LeaderboardPage is
                #   /leaderboard; online (see Online matches): OnlinePage is /play, Lobby makes
                #   or joins a room, OnlineMatch runs one (OnlineMenu, NetReadout)

src/modules/studio/             # the admin's tools, never in a player's page (see "The studio")
  lib/          # pure: contentDiff.ts (tunedContent: the definitions with the editor's tuning in
                #   them; contentChanges: those that differ from the project's), tuningDraft.ts
                #   (who wins between the editor's draft here and the admin's account's:
                #   settleDraft, DraftMark: synced, unsent, closing; markAnswered), editorWidth.ts
                #   (the editor sidebar's width limits: EDITOR_WIDTH, clampEditorWidth);
                #   the workbench's: assets.ts (assetRows: each manifest file and its checks; firstDownload),
                #   fit.ts (fitFields, fitValuesOf, fitDefinition: a definition to and from the
                #   Fit tab's form; shownBy: which weapon a change is seen on), arena.ts
                #   (arenaContent: a roster of one on a level; arenaTuning), levelEditor.ts (the
                #   Level tab's edits: moveBlock, resizeBlock,
                #   addBlock, addPatrol…, snapped to SNAP; floorPointOf), camera.ts (the Camera
                #   tab: CAMERA_GROUPS, withCamera, shownView: where a change is seen from);
                #   physicsDebug.ts (the physics debug view as segments: trackPaths,
                #   markContacts, grenadesAt, blastSegments, debugSegments;
                #   DEBUG_INKS, COLLIDER_INKS)
  infra/        # tuning.storage.ts (loadTuning / saveTuning / clearTuning: the editor's draft in
                #   localStorage, and its mark: loadDraftMark, keepSettled, see Saved tuning);
                #   workbench.generated.ts (the API's workbench module's types: pnpm api:types,
                #   never edited), workbench.api.ts (its client), workbench.types.ts
                #   (SavedTuningDraft); tuningDraftRepository.ts (the admin's draft on their
                #   account: getTuningDraft, sendTuningDraft, PUT or DELETE for none,
                #   sendTuningDraftOnClose with keepalive); contentRoute.ts (CONTENT_ROUTE,
                #   /__content, dev only, what is sent to it; filesWithRoute); contentWrite.ts
                #   (contentWrites: what Save writes, and where; pure, the dev server's handler);
                #   contentSave.ts (the editor's Export, exportChanges, and Save to project,
                #   saveChanges; ENEMY_FILES, in the game's content.ts, says which file each type
                #   of enemy is in); editorWidth.storage.ts (loadEditorWidth / saveEditorWidth:
                #   how wide the admin left it); the workbench's: fit.schema.ts (fitSchemaFor),
                #   arena.schema.ts (arenaSchema, the seed), level.schema.ts (the Level tab's
                #   forms: LEVEL_FIELDS, blockFormSchema, newLevelSchemaFor)
  engine/       # modelPreview.ts: createModelPreview (the model on its own, turning, for the
                #   editor), createFitPreview (the character as the game draws it, weapon in hand,
                #   moving and aiming at a target to drag, for the workbench's Fit tab);
                #   physicsDebug.ts: createPhysicsDebug (a MakeOverlay: the debug view's lines)
  hooks/        # React Query: studioKeys; useTuningDraftOwner (the admin whose account keeps the
                #   draft); useStartingTuning (read and settled as their game opens);
                #   useSaveTuningDraft (one send at a time); useTuningDraftSaver (debounced, and
                #   sent as the page closes); usePhysicsDebug (the debug view, loaded when on);
                #   useStudioTranslation (the studio's own text, added as it loads; studioT,
                #   the same outside a component)
  locales/      # en.json, es.json, ru.json: the studio's own text (namespace `studio`), in its
                #   chunks only
  components/   # AdminGame (the admin's game as `/` shows it: their draft read, then
                #   EditableGame), EditableGame (GameView with the tools in their places),
                #   EditorButton (in the game's toolbar); EditorSidebar + TuningPanel
                #   (+ ResizeHandle, its draggable edge, EnemySoundsPanel) are the editor,
                #   ModelPreview shows the model in it; ContentActions are its Export and Save to
                #   project, DraftStatus says how saving the draft on the admin's account goes;
                #   StatsReadout is what frames cost; PhysicsDebugButton (in the game's toolbar)
                #   and PhysicsDebugLegend (its colours); SettingSlider is one number from its row
                #   (the editor's and the workbench's); the workbench: WorkbenchPage (who may
                #   open it), Workbench (tabs, its own definitions, one store), AssetsTab,
                #   FitTab + FitPreview, CameraTab, LevelTab + LevelMap, ArenaTab, CutsTab
```

The editor's Save to project has one piece outside `src/`: `config/vite/contentSave.ts`, a Vite
plugin for the dev server only (see Editor).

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
- **Physics runs at a fixed 60 Hz** (`tick` in `lib/clock.ts`: a pure accumulator, called once
  a frame by `createGame.ts`); rendering interpolates between the last two steps. Don't put
  `dt`-dependent game rules in the render path.
  - **Slow motion and single steps are the clock's, not the rules'**: `tick` takes the frame
    time, a time scale (`Game.setTimeScale`, 0 to 1) and the steps asked for while paused
    (`stepOnce`, `Game.stepOnce()`). At a quarter speed the steps come a quarter as often; each
    is still `STEP` long, so nothing in `lib/` knows. The animations, the shots and the pieces
    are drawn on the game's time (`elapsed`), the camera and the mouse on the real one (`real`),
    so looking round stays quick in slow motion. A step asked for while running is dropped.
  - **A kill by the laser is a beat of slow motion** (R7 of the slicer's plan): the step says
    `cutDown`, and `createGame` runs the clock at `beatSpeed` of the speed it is set to (the
    arena's quarter included) for 40% of `beatLength`, then eases back to full by its end
    (`beatScale`, `lib/clock.ts`). The beat goes by real seconds (`createGame` adds the clock's
    `real`), and not at all while paused; another kill starts it again, never deeper. Both
    numbers are the character's tuning (the editor's Character section, saved in
    `player.json`); `beatLength` 0 turns it off. A kill by a shot or a rocket is no beat.
- **The step** (`lib/game.ts`): one step of the whole game is one pure function,
  `stepGame(state, { input, dt, setup, ports })` → `{ state, events, cameraYaw }`. Every rule
  of the step is in it; `createGame` holds none.
  - **The game is one plain object** (`GameState`): the player, her heading, vitals, weapon and
    aim, which of her weapons is in her hand (`armed`, 1, 2 or 3), her launcher's `reload`, her
    grenade launcher's `grenadeCooldown`, her weapons' `magazines` (rounds left, and the reload
    of the one in her hand: see Grenade launcher), her `salvo` and what is drawn of it
    (`targeting`), the laser and the beam to draw (`beam`, a `ShownBeam`), the enemies, their bolts by type, their sounds, the rockets in flight
    (`rockets`), the grenades (`grenades`), the explosions going off (`explosions`), the drones
    and their shots, the pieces, the step's `noises`, the score (`enemiesDown`), and `before` (what the step began
    from, drawn between; set again on a respawn so nothing glides). `createGameState(setup)`
    starts one.
  - **What it is played on is not state** (`GameSetup`: the level, the content, her carried
    weapon, launcher and grenade launcher, the enemies' world with its roster and seed, the tuning, the mode,
    untouchable),
    made by `gameSetup({ content, level, tuning, seed })`. The handle's setters change one or
    the other: `retuneSetup` and `retuneGame` for new tuning, `respawnEnemies(state, world)`.
  - **What she asks of it** (`GameInput`): the keys' intent, the camera's yaw, the trigger, the
    laser's key and button, the weapon picked (`pick`: 1, 2 or 3, or none), the reload key
    (`reload`: R), and the aim ray from the camera through the crosshair, the middle of the
    view (`AimRay`), all read once per step before it.
  - **Its order is fixed** (its doc comment lists the eleven parts): controls, the weapon picked
    first, the weapon put away no longer reloading; enemies, hearing the last step's noises;
    the player; her weapon, launcher or grenade launcher, as its magazine allows (it reloads
    first, then fires, then spends the round; a launcher with a salvo charges and sends it here,
    a grenade a step at most); the drones; hits; the rockets, then the grenades (the physics engine's
    world, stepped once, there), and every burst an explosion; the pieces; the laser, a cut a step at most;
    bolts, health and respawn; the enemies' own sounds. **Tests pin it by its
    effects** (`game.test.ts`): enemies see her where the step found her (they move first), a
    noise is heard in the step after it was made, and a cut's pieces are what the rest of the
    step's beam meets. Each of them fails with its part moved. Move a part only with a test
    that says why.
  - **What it causes outside itself is a list of events** (`GameEvent`, in the order they
    happened): `sound` (a named sound, already heard from where she stood), `file` (an enemy's
    own sound), `loop` (the laser's hum and its sizzle, each every step, `null` to stop),
    `playerFired` (a muzzle flash, and the weapon's `recoil` to draw, or `null`) and
    `enemyFired` (muzzle flashes), `enemiesDown` (the score), `cutDown` (the
    laser killed: a beat of slow motion), `health` (whole points, when they change),
    `respawned`, `armed` (she took up the weapon on a key), `reloading` (her launcher fired:
    it is ready in `seconds`) and `exploded` (a blast went off: where, how far it reaches,
    whose; the camera shakes). `createGame` plays them and decides nothing.
  - **The laser's work on meshes is a port** (`LaserPort<S, P>`, `lib/cuttables.ts`, in
    `GamePorts`): a thing to cut as a solid, put at its pose (`solid(target, at)`), where a ray
    meets it (`meet`), the contact in the solid's frame, the cut (`slice`) and drawing a piece
    (`addPiece`). The step hands the solids back and never sees a mesh. `createGame` gives one
    over its views (`Sliceable`, `sliceSolid`); tests give `createBoxLaserPort`
    (`lib/testLaserPort.ts`), boxes and no WebGL. **A whole game replays without WebGL**:
    `game.test.ts` plays a scripted player on the fixtures twice and gets the same game, cuts
    included.
  - **The physics engine's world is a port too** (`GamePorts.bodies`, a `BodiesPort`, see The
    physics engine), and optional: none until Rapier has loaded, none in a test that needs none.
  - **The engine around it** (`createGame.ts`): each step, read the input, call `stepGame`,
    give the mouse its yaw, play the events. Each frame, one `GameFrame` (the state, the
    tuning, `alpha`, `elapsed`, `real`, `owed`, whether she respawned, the camera;
    `engine/frame.ts`) to every view in `views`, each a `FrameView` (`sync(frame)`,
    `dispose()`) adapting a `createXView` whose own `sync` keeps its parameters. The player
    comes first (she places the camera), the laser last (it is drawn from her muzzle as drawn).
    A new thing to draw is a view in that list.
- **The physics engine is Rapier** (`@dimforge/rapier3d-compat`, pinned at 0.21.0), behind a
  port like the laser's: `GamePorts.bodies`, a `BodiesPort` (`lib/bodies.ts`, pure: put a ball
  in, take a body out, push one, step; a step tells where every body is, `BodyState`, and what
  came against what, `Touch`, with how fast). `engine/physicsWorld.ts` is that port over a Rapier
  world. It moves the grenades (see Grenade launcher): balls that fly, bounce, roll and come to
  rest. The pieces of a cut keep their own solver (`lib/fragments.ts`).
  - **One world a game, stepped by the step**: `createPhysicsWorld(rapier, { level })` lays the
    level as fixed cuboids (`levelSolids`: a floor whose top is y = 0, a wall past each edge,
    each block), with `PHYSICS.gravity` (the game's own 25, so everything falls alike, not
    9.81) and `PHYSICS.timestep` (`STEP`). `stepGame` steps it once a step, in part 7 after the
    rockets (`flyGrenades` does, with or without grenades), so slow motion and single steps
    stay the clock's. `createGame` holds no rule of it.
  - **The people in it are movers** (`Mover`, `BodiesPort.place`): her (while up) and every
    enemy up, each as the box it is hit as, placed where the step has them before the world
    steps: a kinematic body each, moved there (or set there, for a jump over
    `PHYSICS.teleport`, a respawn), built again when its box changes, taken out when not given.
    They meet only what flies (`projectiles`), and a body touching one is told which
    (`Touched`: `level`, a `mover` by id, or another `body`).
  - **Rapier has no rolling resistance**: a ball keeps five sevenths of its speed as it starts
    to roll, so a grenade landing at 20 m/s rolled 15 m whatever its spin's damping.
    `BallSpec.rollingDrag` is its linear damping from its first touch on (none before, so its
    flight stays a true arc, and a lob lands within a few centimetres of where it was aimed).
  - **The step never asks the world about the level**: rays, sight, shots and blasts stay
    `lib/ray.ts`'s, exact on boxes and in 64 bits. The world answers only for the bodies it
    moves: one owner for each question.
  - **Loaded apart, never waited for**: `loadPhysics()` imports Rapier with `import()` and
    starts it once a page. The `-compat` build carries its WASM inside its script, so Vite needs
    no plugin; it is a chunk of its own (4.34 MB, 1.65 MB gzipped), fetched by `createGame` and
    never by the shell. A game starts without it and is given the port once it is in; one
    disposed meanwhile builds none; one that fails to load is a warning, and the game plays on.
    `dispose()` frees the world and its event queue (WebAssembly's memory is freed by hand).
  - **Collision layers** (`LAYERS`, `interactionGroups`, `interacts`): what a collider is and
    what it meets, as Rapier's 32 bits; two touch only if each meets the other. A body's own
    `restitution` and `friction` decide how it bounces and grips on the level, whose are 0 and
    1 (combined by Max and Multiply).
  - **Tested on the real world**: Rapier's WASM runs in Node, so `physicsWorld.test.ts` steps
    real worlds: the ballistic curve, rest and sleep on the floor and on a block, a touch told
    once with how fast it came in, a bounce by restitution, a ball at 120 m/s stopped by a wall
    10 cm thin, the map's edge, membership, taking out, the same steps twice giving the same
    world, freeing, the drag from the first touch on, a push (an impulse over the mass, waking a
    body asleep), and the movers (one met and named, one not met, moved, set across the map,
    built again, taken out). Rapier 0.21 stopped a ball at 1,500 m/s at that wall with CCD off too; it
    is on for what flies fast anyway (`BallSpec.ccd`). And what the debug view reads: its
    colliders drawn, back to the level's once 30 balls are taken out (`debugLines`), and every
    step heard until the hearing stops (`watch`).
  - **What it costs** (a browser, M1 Pro): started in 142 ms once fetched; an empty world on the
    yard steps in 0.013 ms. A ball with grip and no damping rolls on for ever: a body that must
    come to rest needs damping (`angularDamping`, `rollingDrag`). With grenades (phase 6 of the
    grenade launcher's spec, headless Chrome on the yard, 20 s with the trigger held): the
    world's step took 0.14 ms a step with the shipped launcher (one at a time), 0.19 ms at the
    editor's fastest (rounds 30, cooldown 0.1 s, reload 0.2 s: 9 at once), and 0.35 ms with
    them set to burst on a 4 s fuse (39 at once, 45 bodies with the people); in Node, 100 in
    flight on the yard stepped in 0.23 ms (median), and putting one in or taking it out cost 5
    to 13 µs. Nothing is pooled: a body is cheap to make and to free, and Rapier keeps its own.
  - **Nothing is left behind**: every grenade is taken out of the world in the step it bursts
    or is lost (`flyGrenades`), and a world is freed with its game. Measured on 2026-12-16: three
    minutes at the editor's fastest kept the heap at 33 to 34 MB, Rapier's memory at 1.31 MB,
    its bodies and colliders back to the level's and the people's at the end, and the scene's
    objects back to what they were; twenty games started and disposed made 21 worlds and freed
    20 (the one playing). Rapier's memory grows once to hold the most bodies it ever had (1.51
    MB for 45) and never shrinks: WebAssembly's memory cannot.
- **The level is shared data**: `world.ts` draws `level.blocks` and `physics.ts` collides against
  the same boxes. A level is a file (see Levels): add a block once, there, or in the
  workbench's Level tab. Enemy patrols live there too, and `validateLevel` says which patrol a
  moved block now blocks.
- **The map is laid out for fights** (`COVER` in `level.ts`, and the rows of cover in
  `content/levels/yard.json`): **walls** (too tall to see or shoot over, two ends to come
  round), **pillars** (hide one) and **barricades** (low enough to shoot over), about nine units
  apart in rows shifted against each other, so no long line of sight runs through and something
  to get behind is near wherever a fight happens. Enemies only take cover where there is some:
  thin the cover out and they stand in the open again. `validateLevel` checks that nowhere on
  the floor is further from something to hide behind than `ENEMY.farRange`, that a walker gets
  everywhere from the spawn, and that any two blocks either touch or leave a gap the enemies'
  grid has a cell in (a gap the player squeezes through and they cannot is a way out of every
  fight).
- **Movement has a little weight**: horizontal velocity accelerates toward what the keys ask for
  (`groundAcceleration`, full speed in ~0.1 s) and much more slowly in the air
  (`airAcceleration`), so a jump keeps its momentum. Hitting a wall zeroes the velocity into it.
- **She jumps, and once more in the air** (`MOVEMENT.airJumps`, 1; `stepPlayer`,
  `PlayerState.airJumps`): Space again before she lands is a second jump, on that step, whether
  she is rising or falling. It needs no drones: they are how it looks (see Drones), never what
  allows it.
  - **It is weaker than the first** (`airJumpSpeed` 7 against `jumpSpeed` 8.5): the two from the
    floor reach 2.43 units, under a wall's 2.6 (`COVER.wall.height`), so walls stay cover. A
    test holds the two numbers to each other: raise one and it says so. From a barricade she
    does get onto a wall.
  - **One a flight**: the count goes back to 0 when she stands on something. Walking off a ledge
    leaves it whole: a press within the coyote time is the ground jump, and the one in the air
    is still to come. With none left, a press is buffered for the landing, as before.
  - `jumped` is true for either jump (both sound the same), and `risingOnAirJump(player)` is
    true while she goes up on the second: the drones' cue.
- **Collision** is axis-aligned boxes resolved one axis at a time (x, z, then y). There is no swept
  test: it relies on one step's travel (≤ 0.67 units at max fall speed) being smaller than the
  player. Raise `maxFallSpeed` or speeds a lot and that stops holding.
- **Input** is read from the game's own focusable element, not `window`, so keys only move the
  character while the game has focus. Bindings use `KeyboardEvent.code` (physical keys:
  WASD stays put on AZERTY). Jump presses are queued until a physics step consumes them, and
  `physics.ts` adds a jump buffer and coyote time.
- **Controls are third-person shooter style: the crosshair in the middle of the view is the
  aim.** A click on the game locks the pointer to it (see Camera); the mouse then turns the
  camera and tilts it, and ←/→ turn it too. She walks relative to the camera: W forward, S back
  (slower), A/D sideways (↑/↓ as W/S). 1, 2 and 3 put her gun, her launcher or her grenade
  launcher in her hand (`readWeaponKey`; see Rocket launcher, Grenade launcher). R reloads the
  weapon in her hand, if it has a magazine that is not full (`readReloadKey`, once a press, key
  repeat ignored; with Cmd or Ctrl it is the browser's). Q and E are not the game's.
  - **She faces what the crosshair is on, walking or standing**: turn the camera and she turns
    with it. Each step, the step takes the point under the crosshair (`aimPoint` along the aim
    ray through the middle of the view: an enemy where it stood, else a block or the floor) and
    turns her to it over the floor (`headingToward`), so she faces where her shots and the beam
    go, before and while she fires. A point almost under her (`CONTROLS.nearestPoint`) turns her
    nowhere; nor does anything while she is down. The rules set her facing at once; the view
    turns the model to it in about a tenth of a second.
  - **Stepping sideways slides her feet**: her model has no clips for it, so A/D play the walk
    or the run (`gaitOf`) while she moves to the side. Sidestep clips (a file each in
    `animations/`) and a part for them in `gaitOf` would fix it.
  - `applyControls` (`lib/controls.ts`) turns intent, the camera and that heading (`pointing`)
    into the new camera yaw, heading and a world-space `MoveInput`; the physics stays in world
    space and knows nothing about cameras. `game.test.ts` (her heading) fails with her turning
    only as she walks, as she used to, or toward the floor behind an enemy the crosshair is on.
- **Camera** is a third-person orbit around the player, over her right shoulder, aimed with a
  locked pointer as in any third-person shooter (`createMouseLook`, rules in `lib/mouse.ts`):
  - **A click on the game locks the pointer to it** (the Pointer Lock API): the cursor goes, a
    crosshair (`components/Crosshair.tsx`) marks the middle of the view, and the mouse turns
    and tilts the camera however far it moves. That click does not fire. Escape lets go (the
    browser's own rule; the page may not get that Escape at all), and so does another window;
    the mouse then does nothing to the game. `GameEvents.onPointerLock` tells the page, and
    `Game.play()` locks it from a button (Click to play, Resume). In the game, letting go opens
    the pause menu, unless the admin's editor is open (they let go of the mouse to use it); in
    the workbench's tabs it pauses nothing, and Escape on the game with the mouse free pauses.
    While it is locked, `MouseHint` says Escape frees it (in the game, in place of the toolbar,
    which can't be clicked then). A new game stands still until the mouse is first taken: until
    then she cannot aim, and enemies shot her where she stood.
  - **How it is set up is content, not constants** (`content/camera.json`, a `CameraDefinition`:
    `notes` and `settings`, a `CameraSettings`, `lib/camera.ts`): thirteen numbers, angles in
    degrees and trails in seconds, as a person sets them. `CAMERA_FIELDS` has a row for each;
    the content's schema (`cameraSettingsSchema`) and the workbench's Camera tab's sliders are
    both built from it. The rules take what they need of it as an argument
    (`initialMouse(camera)`, `pointerMove(state, movement, camera)`,
    `droneOpacity(distance, fade)`), and `createGame` reads `content.camera.settings`.
    `cameraProblems` (part of `contentProblems`) says what a row cannot: the normal view's tilt
    is between how far up and down the mouse tilts it, and a drone fades from further off than
    where it is hidden. **Change the camera in the Camera tab** (see The workbench), or in the
    file: never by a constant in the engine.
  - **Close behind her and above** (`distance` 3.2, `tilt` 25°, `fieldOfView` 60°). It orbits,
    and looks at, **the top of her head** (`lookHeight` 1.75), not her middle: she stands in
    the lower half of the view, some two fifths of it tall, and what she aims at is seen over
    her head at every tilt. A camera this near aimed at her chest hides whoever stands in front
    of her behind her own back. `lookHeight` is never above her collider (its row's `max`), so
    the point it looks at is never inside a block.
  - **Over her right shoulder** (`shoulder` 0.6 m): the point it orbits and looks at is moved
    to her right as the camera faces, so she stands left of the middle of the view and the
    crosshair is clear of her. Beside a block on her right that point comes in toward her head
    (`clearShoulder`: down to 0, unlike the camera's own distance), easing back out as
    `approachDistance` does.
  - **There is no zoom: the wheel does nothing.** The camera stays at `distance`, and only a
    block in its way brings it nearer (below). Its row starts where a camera would fade her
    (`CAMERA_COLLISION.fadeStart`), so no setting hides her. The game's element still takes
    the wheel (`preventDefault` in `createMouseLook`), so it does not scroll the page under the
    game instead, nor zoom it with Ctrl or a pinch; `mouseLook.test.ts` holds the orbit still
    through wheel events, and fails with a zoom put back. Never add a wheel zoom back without
    being asked: it was taken out on purpose.
  - **It follows her closely along the floor and slowly up and down** (`trail` 0.06 s,
    `trailUp` 0.2 s; `catchUp`): she is `speed × trail` ahead of the point it looks at, about a
    third of a metre at a run (with a long trail she ran off toward the edge of the view), and
    a jump is seen as her leaving the floor, not as the world dropping.
  - **A game running takes new settings** (`Game.setCamera`: it sits at their distance, facing
    and tilted as it was, `retuneMouse`), and is put at a view to show one (`Game.lookFrom`, a
    `CameraView`: a tilt and a distance, kept until the mouse tilts it). Both are for the
    workbench's Camera tab; the game itself never calls them.
  - **The mouse turns and tilts it at `mouseSpeed`** (degrees for 100 pixels, 17): right turns
    right, up looks up, and the movement adds up, between `tiltAtTop` and `tiltAtBottom` (60°,
    at the floor). **She can look up**: `tiltAtTop` is −50°, below her head (`ORBIT_LIMITS`
    allow −71°), so the camera drops behind her and looks up, and she aims at what is above
    her; the floor brings it in (below). With `tiltAtTop` at 3° the crosshair never rose above
    the horizon. Each event's movement is capped (`MOUSE.maxMovement`) against
    browser glitches. Before the lock, with a free cursor, the tilt followed where the cursor
    was and the edges kept turning, because a free cursor is boxed in; a locked one is not, so
    neither has a place under the lock.
  - Nothing moves while the pointer is not locked: movement and buttons are fed in only while
    it is, and both are let go of when the lock is lost or the game loses focus.
  - **Mouse buttons never move the camera**, and neither does the wheel. The left button
    shoots, the right one fires the laser (so the game's element shows no context menu).
  - **The camera never passes through blocks nor the floor** (`lib/cameraCollision.ts`): a ray
    from the point it turns about toward the camera stops it in front of the first block, and
    looking up no lower than `floorClearance` over the floor, pulling in at once and easing back
    out. Backed against a wall it comes right up behind the head, and the character
    fades out (`characterOpacity`) rather than filling the screen.
  - **A drone between the camera and her fades out** (`droneOpacity`, `lib/camera.ts`: solid
    from `droneFadeStart`, 3 units off, gone at `droneFadeEnd`, 1.6). The camera sits among the
    drones' routes, so one is always passing the lens, as large on screen as she is; those
    beside and ahead of her are far enough to stay solid.
  - **A grenade bursting near her shakes the view, never the aim** (`lib/shake.ts`; phase 4 of
    the grenade launcher's spec). The step says `exploded`; `createGame` adds to how shaken the
    view is (`jolt`: all of a blast felt within its radius, less to nothing at `SHAKE.reach`, 3,
    radii off), which dies away in `SHAKE.settles` (0.5 s) of real time, as the camera goes. The
    view turns by the camera's `shake` (1.5°) at most, times that squared, along a smooth noise
    (`shakeTurn`): pitch, yaw and a little roll, never a move, which could take it into a block
    its collision kept it out of. **Only what is drawn turns**: the frame is rendered from a
    second camera (`seen`), copied from the camera each frame and turned; the aim ray, the views
    and the camera's own rules read the camera. Measured in a browser: the drawn view shook up
    to 0.89° for 0.45 s while the aim camera moved 0.000002° (float noise). A rocket's blast
    shakes nothing yet: the owner keeps the rockets as they were for now (`shaking` in
    `createGame`, the weapons that fire grenades).
  - **A weapon's recoil tips the view up, never the aim** (`viewKickOf`, `lib/recoil.ts`; see
    Grenade launcher): `playerFired` carries the weapon's `recoil`, and `seen` is tipped up by
    its `view` (1.5° for the grenade launcher), easing back over its `settle` (0.25 s) of real
    time, on top of any shake. Measured in a browser: the drawn view tipped up 1.31° in the
    first frame after a grenade left, and was level again 263 ms later, with the game at a
    tenth of its speed (it goes by real time).
- **Shooting** (`lib/shooting.ts`): the left button is a trigger (`held` + a `pressed` edge,
  `lib/mouse.ts`), read once per physics step. Shots aim at the crosshair: a camera ray through
  the middle of the view finds the first block or the floor beyond the character (`aimPoint`), and the
  projectile leaves the muzzle of her weapon (`muzzleFor`, see Weapons) toward that point, at
  her weapon's `speed`, and flies `SHOOTING.reach` whatever that is (`shotLifetime`). Holding fires every
  `fireInterval`; a click during the cooldown is kept (`pending`) so a quick tap is never lost.
  Projectiles are swept along their whole step against blocks and the floor (they are far too
  fast for the player's no-sweep collision) and leave a short-lived impact. She already faces
  the shot: she faces what the crosshair is on (see Controls). The click that locks the pointer
  does not fire, and the trigger is released on pointer cancel, the lock lost and blur, so it
  can never stay held.
- **Enemies** (`lib/enemies.ts`) have three moods, shown by the color of the light over their
  heads (a robot's eye, without the model):
  - **patrol** (yellow): walk a loop of points from the level's file, stopping at each to look round
    (`pause`, `glance`: the way they will go next, then to either side). They notice the player
    only in a cone in front (`fieldOfView`), within `sightRange`, with nothing in between, or
    very close by (`hearingRange`).
  - **chase** (red): they know where the player is, and fight from a place they chose
    (below), firing bolts after a visible wind-up (the eye flares white).
  - **search** (orange): they lost the player, were shot, or heard something. They check a
    list of places (below), looking left and right at each, and give up when it is done or
    after `memory` seconds.
  - **They fight from a place, not at a distance** (`fight`, and `pickSpot` in
    `lib/tactics.ts`): every `rethink` an enemy scores the places round the player and round
    itself, and goes to the best. A place must have a **clear line of fire for the whole
    body** (the eye and both shoulders, `bodyPoints`: an eye past the end of a wall is not a
    place to shoot from) and be between `nearRange` and `farRange`; it scores better near
    `idealRange`, for a short walk, apart from allies' places and bearings (so a group
    **spreads round the player** instead of queueing), out of the lines allies shoot along,
    behind a low block, and by the end of a wall it can step behind (`corner`). It stays while the
    place holds (`spotHolds`), and **moves on after each bolt, when it is hit**
    (`Enemy.shift`), and after `hold` seconds anyway. It runs to a far place (facing the way
    it goes) and sidesteps to a near one facing the player, as it does backing off from a
    player who came too close. Winding up, it stands still. Change how they position
    themselves by changing the weights in `TACTICS`, not by adding branches to `fight`.
  - **They aim where the player will be** (`leadAim`): the bolt is sent to where a player who
    keeps going will be when it arrives (movement over the floor only, so a jump still dodges),
    or straight at them when that point is behind a block. `EnemyTuning.aimLead` ("Aim ahead"
    in the editor) is how much of the way: 0 is the old "shoots where you are". They **zero
    in**: the first bolts at a player just spotted get only part of it (`ENEMY.zeroIn`), so
    there are a few seconds to react, and breaking out of sight buys them again. The dodge is
    to change direction once the bolt has left.
  - **A bolt leaves the muzzle of their weapon, and the weapon needs the line** (`lineOfFire`
    in `lib/enemies.ts`): the origin is `muzzleOf(aimWeapon(…))` for the enemy's type, held on
    its right. Seeing the player is not enough to wind up: the eye comes round a corner before
    the weapon does, and a bolt sent then went into the wall (some 3 in 100 did). So it winds
    up only with a clear line from the muzzle, and gives up a wind-up that loses it.
  - **They keep track round a corner**: for `intuition` seconds after losing sight, an enemy
    still knows where the player is (`notice`), so it comes round a block the right way and
    its place to shoot from follows. It cannot wind up without seeing them. Then it searches.
  - **A search is a list of places** (`hunt`, `searchPoints`): where the player was last
    known to be, then where they were heading, then places round about, hiding places first.
    It runs to the first and goes on at `searchPace`. **A group splits them up** (`splitUp`):
    a place one searcher is going to comes off the others' lists, and of two going to the same
    place the nearer keeps it.
  - **They hear, and tell each other**: `stepEnemies` takes the step's `noises` (`Noise`).
    `gunfire` (the player's shots, within `earshot`) brings patrolling and searching enemies
    to where it came from; a `cry` (one of them going down, within `alertRange`) brings those
    patrolling. `stepGame` collects them during a step (`GameState.noises`) and gives them to
    the next. An enemy
    that sees the player keeps every ally within `alertRange` informed, each step, so one
    walking up to a fight joins it. Being shot sends an enemy looking for the shooter.
  - **They take turns to shoot**: only one winds up at a time, with `volleyGap` after each
    bolt, so a crowd stays fair, and **never with an ally in the way**, nor, with a launcher,
    with itself or an ally where its rocket would burst (`clearOfBlast`: the blast's radius
    round where the player will be). Keep those rules if you add enemies or weapons.
  - **They take cover between shots, and wait their turn out of sight** (`Enemy.shelter`;
    `pickShelter`, `isHidden` in `lib/tactics.ts`). An enemy has nothing to do in the open
    while it cannot shoot yet (more than `peek` left of its cooldown) or others are ahead of
    it in the line (`aheadInLine`: the shortest cooldown first, then whoever has waited
    longest, `Enemy.waited`). If something tall is a short straight dash away
    (`TACTICS.shelterSteps`), it goes where nothing of it shows, and comes out when it is
    next. A group that used to stand round the player waiting now shows a few at a time and
    fires as many bolts. The limits, each with a test:
    - not from a player it has only just spotted (`peek` is no less than `reaction`): first it
      shoots;
    - not from a player closer than `nearRange`, who would only follow it round: it backs off,
      facing them;
    - never longer than `hideFor` without news, so it does not lose track. **An ally that sees
      the player keeps hidden ones informed** (`stepEnemies`), so only one alone has to come
      out to look;
    - it comes back out the short way, where it was (`shift` is dropped on hiding): sent
      somewhere else from behind a wall it was unseen for so long that it went searching for a
      player standing in the open;
    - with nothing to get behind, all of this does nothing: it fights in the open as before.
  - **They close in from cover to cover** (`ENEMY.advanceBeyond`; `pickBound`, `wayInShadow` in
    `lib/tactics.ts`). While the place an enemy will shoot from is further off than
    `advanceBeyond`, each `rethink` it makes for the hidden place on its way there
    (`Enemy.shelter` again): against a wall or a pillar with nothing of it showing, no further
    than `TACTICS.bound`, at least `boundGain` nearer its place, the least out of its way, and
    not where an ally stands. It comes at it **through its shadow**: what hides a place hides
    the line behind it too (from the player through the place and on), so it crosses to that
    line and comes up along it, instead of running at the place in plain view. Within
    `advanceBeyond` the rules above take over: it waits behind that wall if it cannot shoot
    yet, or steps out to its place. The limits, each with a test:
    - it winds up and shoots on the way as it would anywhere;
    - only while it would hide at all: with news of the player within `hideFor`, and not from
      one closer than `nearRange`;
    - the hidden place is chosen again each `rethink`, for where the player is now (one they
      have moved to see is given up), and so is the place to shoot from;
    - with nothing to come up behind on its way it goes straight in, and it does not turn
      aside for a wall that is not on its way.

    **On this map it is a short leg**: they notice from `sightRange` at most and shoot from
    about `idealRange`, so the first place is some 6 units off, and they are shot in the fight
    far more often than on the way in. It shows where there is ground to cover (a long line of
    sight, an enemy an ally called over), and changes little in a fight at close quarters.

  - **A hit makes them duck**: it puts off the next shot by `flinch`, which is what sends an
    enemy with cover behind it. One hit while winding up shoots first.
  - **They get out of the laser's way**: `PlayerView.beam` is the beam as it was last step
    (`stepGame` passes it). Within `beamRoom` of it an enemy gives up a shot it was winding
    up, holds its fire, and goes behind something, or straight away from the beam when there
    is nothing. One that stays put is still cut.
  - **They find their way** with `lib/navigation.ts`: a walkable grid built once from the
    level (`createEnemyWorld`), A* on it, and the route pulled straight wherever a straight
    line is clear. They go straight when the line is clear and re-plan every
    `repathInterval`.
  - Each step they move first, then the player (who collides with them like blocks), then the
    shots (`Target`s, reporting the ids hit), then `hitEnemies`: a type's `maxHealth` hits to
    go down (3 for type 1), then a respawn at the patrol start its `respawnDelay` later. Enemies **never move into the player** or closer
    into each other, so nobody is shoved and nobody gets stuck. The aim (`aimPoint`) counts
    them too.
  - **How much they do is a mode** (`EnemyMode`, `stepEnemies({ mode })`, `Game.setEnemyMode`):
    `fighting` (the game), `patrolling` (they walk their patrols and never see, hear or notice
    the player: the rules are given a player who is down and no noises) or `frozen` (each one
    up stands where it is: no step, no shot; it can still be shot, cut and go down, and comes
    back at its respawn). For the workbench's Arena; the game always fights.
  - **Everything they decide is pure and has no randomness**: what differs between enemies
    comes from their `id` (the directions each weighs, how long each holds a place). So a
    fight can be replayed in a test: `enemies.test.ts` runs whole fights (`skirmish`) and
    checks what happened. Test a new behaviour that way, and check the test fails without it.
    The fight tests tune every type the same (`everyKind`), so the types rolled change nothing.
  - **Types of enemy are content, not code** (see Content): each is a definition in
    `content/enemies/` (`soldier.json`: `enemyType1`, the armoured soldier; `runner.json`:
    `enemyType2`, the runner, quicker to move and to fire but down in two hits, and hurting half
    as much; `rocketeer.json`: `rocketeer`, the soldier with a rocket launcher, see Rocket
    launcher). **No file in `lib/` names one.** The rules get them as `EnemyWorld.roster`, a
    `Roster` of `EnemyKind`s (`{ id, tuning, hold }`: what the rules need, nothing of the look),
    in `order`; `rosterOf(definitions, tuning.enemies)` builds it, and `Game.setTuning` builds it
    again. They fight by the same rules; every rule reads the enemy's own kind (`kindOf`;
    `think` hands `fight`, `hunt` and `patrol` an `OwnWorld`, and takes the muzzle from the
    kind's `hold`). Turn-taking goes by the shooter's type: after one fires, everyone waits that
    type's `volleyGap`.
    - **The type is rolled at every spawn and respawn** (`rollType`, walking the roster in
      order), weighted by each type's `share` (0: never; every share 0: all the first type). It
      is random-looking but pure: a hash of `EnemyWorld.seed`, the enemy's `id` and its `lives`
      (respawns so far). So a test replays a game, while `createGame` draws its `seed` with
      `Math.random()` (a test page can pass one) and each game has another line-up. A new
      `share` shows at the next respawns; nobody already up changes type. A test pins the
      line-ups a few seeds rolled before the types were definitions.
    - **Bolts belong to their shooter's type**: `stepEnemies` returns `EnemyShot`s (a `Shot`
      with its `type`, and `by`: the id of who fired, for the flash at its muzzle), and
      the game keeps one `Flight` per type (`GameState.bolts`), each with the speed, lifetime
      and damage of the weapon that type carries (`EnemyKind.weapon`), and `createGame` one
      shot view per type in the look of its weapon's `shot` (the runner's light rifle's are
      thinner and pink).
    - **To add a type**: copy a file in `content/enemies/`, give it a new `id` and `order`, and
      change what makes it itself. Nothing else: the editor, the schema, saved settings, the
      rules and the views all go through the definitions. Its `model` is a folder in
      `assets/characters/` (another type's, or a new one; none: the robot). An `id` is what
      saved settings keep: never change a shipped one (`label` is the name people see).
- **Laser** (the player's only, for now): F switches it on and off (`readLaserKey`, a toggle that
  ignores key repeat), the right button fires it while held (`MouseState.laser`). It does not
  damage: **it cuts the actual mesh along the line the beam drew**, and the pieces become rigid
  bodies. Four parts, each knowing nothing of the others' insides:
  - **The weapon** (`lib/laser.ts`, pure): `switchLaser` (on or off; off when its holder is
    down), `castBeam` (a ray from the muzzle to the first block, the floor or `LASER.range`),
    `sweepBeams` (a beam that swung is checked at the places in between, so a fast flick cannot
    jump over a robot) and `traceStroke`.
  - **What it cuts is a table of kinds, not a branch for each** (`lib/cuttables.ts`, phase 4
    of the slicer's plan). A `Cuttable` says which of its things there are this step
    (`things`: each one's id, its pose now and as the step began, its motion, its reach), what
    being cut does to one (`cut`), what a graze does (`burns`), and what its pieces are given
    (`pieces`: a rocket's motor burns on). The game's table is `ENEMY_CUTTABLE` and
    `ROCKET_CUTTABLE` (`lib/game.ts`), and the pieces are always a kind (`PIECE_KIND`). The
    step gathers the solids (`solidsOf`) and sweeps the beam across them (`sweepLaser`), and
    names no kind. **To make something else cuttable**: a `Cuttable` for it (pure, tested), a
    view with `solid(id, at)` (a `SolidSource`) in `createGame`'s `cuttableViews`, and the
    kind in the table. `cuttables.test.ts` cuts a missile so, with no line of the step changed.
  - **The beam is swept in each thing's frame** (F7). The passes are spread over the step
    (the k-th of n is k/n through it), as many as the beam's swing or the furthest a thing
    moved (`travelOf`) asks. Each meets a moving thing where it was at that moment
    (`rayFor`: the ray is moved by what the thing still had to go, so the solid stays where
    the engine has it now and the contact comes out in its frame). So a thing quicker than
    its own thickness a step no longer crosses a still beam unmet: a missile 1.2 m long at
    40 m/s is cut lengthwise from every one of 100 starting offsets, where one met only at
    the steps' ends missed 20. An enemy is swept by its travel only, keeping its drawn turn.
  - **A cut is a plane, and the stroke decides it.** While the beam is on a solid, `traceStroke`
    follows the point it touches **in the solid's own frame** (so a robot walking under the
    beam is traced properly). When the beam leaves the solid, the cut is the plane holding the
    beam and its travel across the solid: the place and the angle the player drew. A beam that
    stays on one solid for `burnTime` cuts through anyway: along the stroke so far, or, held
    still, on a slant (`restingSlant`, steeper than the pieces' grip, so the top slides off). A
    beam that only brushed past (less than `minSweep`) cuts nothing.
  - **The beam** (`engine/laserBeam.ts`): `meet` finds where a ray first meets the meshes
    themselves, not their boxes, and it is used twice: for the aim (the camera ray through the
    crosshair lands on the very surface under it, `aimLaser`) and for where the beam touches
    (`meetBeam`, whose ray starts behind the muzzle so a robot right against it is met from
    outside). Each mesh is met by `firstHit` (`engine/meshRay.ts`): what `THREE.Raycaster`
    gives, to the last bit (`meshRay.test.ts` holds it to that), in a plain loop over the
    mesh's arrays: the nearest hit only, no uv, normal or face worked out for every triangle
    met, no sort, and the branches of three's watertight test folded into one (a ray is about
    six times cheaper). A mesh it cannot read as it is (skinned, instanced, morphed, places
    packed or interleaved) goes to three's Raycaster. It only finds points; it cuts nothing.
    `sync` draws the beam: a white
    core in a glow, a flare at each end, sparks and a light where it lands. It is drawn from
    the muzzle as it is drawn this frame (`CharacterView.muzzle()`), so it never leaves the
    weapon while the weapon comes up. The light stays in
    the scene at intensity 0 while the beam is off: adding or removing a light recompiles every
    material.
  - **The slicer** (`engine/geometrySlicer.ts`): `sliceGeometry(geometry, plane)` splits every
    triangle the plane crosses, keeps every attribute (normals and UVs interpolated along the
    cut), the winding and the material slots, and closes both pieces with a face in a slot of
    its own. It never changes the geometry it is given, and it knows nothing about the game: it
    works on any closed mesh, and closes every cut of one (phase 2 of its plan). New vertices on
    an edge are always computed from the vertex in front to the one behind, so the two
    triangles sharing the edge agree exactly.
    - **The outline is what the front piece leaves open on the plane.** A crossed triangle's
      segment runs the way its front part winds, from where it leaves the front to where it
      comes back (no arithmetic: a triangle with no area is no different, F9), and an edge of a
      front triangle lying on the plane is a segment too, the way it runs. An edge two such
      triangles share comes both ways and cancels, so a face lying in the plane (F2) leaves
      only where the piece is open. The back piece's face is the same the other way round, its
      corners copied from the source where it keeps no vertex (`unkept`).
    - **The walk** joins the segments by position (the weld, `tolerance`: 1e-5 of the radius),
      from the ends of broken runs first, then round loops, cutting a loop off where a point
      comes round again. A gap in the mesh breaks an outline into chains: `mendChains` joins
      ends to starts, nearest first, and closes a ring only when its jumps add up to at most
      `MEND` (an eighth) of the way round (F3). What cannot be mended is left open, and counted;
      past `MOST_CHAINS` (128) chains nothing is guessed at.
    - **Each face is checked** (`closeCut`). An outer outline and its holes (each hole goes to
      the smallest outer round it) are filled by earcut, its slivers turned away (`unsliver`: a
      triangle thinner than the weld across its longest side turns that edge with the triangle
      beyond it, when both still turn the right way and the thinner of the two gets fatter).
      Its triangles must cover the area the outlines hold (`ROUGH`); when they do not (an
      outline that crosses itself, F4), each outline is filled by a fan from a corner
      (`apexOf`: one whose fan leaves no point out), each triangle as it turns, so that
      together they hold what the outline does. A hole with no outer round it is filled alone,
      facing as it runs. A triangle with no area is left out (F5).
    - **What closing took is returned** (`Sliced.closing`, a `Closing`: outlines, `mended`,
      `fanned`, `open`), for the bench and the tests; the game does not read it.
    - **So are the faces it closed** (`Sliced.faces`, a `SlicedFace` each: its outlines on the
      plane, and where its triangles are in either piece), so a cut can go through some of
      them and not others (below). A plane that misses gives none.
    - It works on typed arrays kept from one cut to the next (a cut runs to its end before
      another starts): nothing is made a vertex, a triangle or a point of the outline, and a
      source vertex's attributes are copied once as the piece is built.
  - **What can be cut is a `Sliceable`** (`engine/fragments.ts`): closed meshes hanging from one
    root, whose place and turn are the frame the cut is made in. `EnemyView.solid(id, at)` and
    `FragmentView.solid(id, at)` both give one, each first putting the root at the pose the
    rules give (`at`; an enemy keeps the turn it is drawn with), not where it is drawn (between
    steps a little behind). `sliceSolid` cuts every part,
    and gives every piece the cut left (below) about its own centre of mass, with its volume
    and a few surface points (`MAX_POINTS`) for the physics. **A piece is one mesh**
    (`PieceMesh`, phase 6), whatever parts it was cut from (`joinParts`: their triangles slot by
    slot), so it is drawn in one draw call a material: a slot for each surface it had
    (`surfaces`, drawn with its rim), then one for every cut face (see How a cut looks). A part
    drawn with a single material is taken as all surface, whatever slots its geometry came
    with; one drawn with a list is a piece, its `surfaces` each slot's but the cut faces'. A
    part's `face` is the cut face it shows. Something else to cut gives one the same way (see
    the table of kinds, above).
    `sliceSolid(solid, cut, { minVolume, marks, time })`: `marks` (`CutMarks`) is how the cut
    marks what it cuts, and `time` is a `StageTimer`, which the bench wraps round each stage of
    the cut (copy, split, marks, lumps, pieces, recentre, points); the game gives none.
    `FragmentView.triangles()` is what the pieces hold, for the admin's readout. A part is
    copied into the cut's frame, and a piece recentred, by `applyMatrix`: three's
    `applyMatrix4` to the last bit, in a loop over each attribute's array. A piece's points are
    worked out on typed arrays too (`shapeOf`: its corners hashed once each, then sorted into a
    grid, so the furthest along each direction is looked for only where it can be).
  - **A cut leaves pieces, not halves** (phase 3 of the slicer's plan; `engine/lumps.ts`).
    `sliceSolid` gives `SlicedSolid.pieces`: those in front of the plane, on both sides of it,
    then behind it, the largest first on each. So a cut at the knees drops two shins, and a
    stroke across one arm leaves the body beside it whole.
    - **A lump** is the triangles of one side of the split that share a corner, or a place (a
      seam in the mesh), the cut's own faces included (`lumpsOf`). Each lump is measured as it
      is found.
    - **A cut ends where the beam ended** (`facesCut`, `lib/laser.ts`, pure). A `Cut` carries
      where its stroke came onto the solid (`from`). Of the faces the plane makes, the cut goes
      through each the beam swept over the middle of, across the beam, and the one it ended in
      (a little down the beam from `cut.point`, else the nearest). The beam is taken to go
      through whatever lies behind its stroke: an arm cut from the side takes the chest behind
      it. A face not cut is taken out of both sides, and the lumps either side are one again.
      The port hands the rule to `sliceSolid` as `cut.through` (`createGame`); the step never
      sees a face. Without `through` every face is cut.
    - **Lumps that touch are one piece** (`piecesOf`): lumps of different shells whose boxes,
      grown by `TOUCH` (0.1% of the solid's size), meet, on the same side of the plane, the
      most overlapping first, never two lumps of one shell. So a head stays on its body and a
      weapon in its hands, while what the cut parted stays parted. A side that is one piece
      whole is kept as the slicer left it; the others are built in one pass (`gather`).
    - **Crumbs and grazes**: a piece under `FRAGMENTS.minVolume` (3 L) is a crumb
      (`CutPiece.crumb`): born burning, not counted against the limit, never cut again. A cut
      that leaves fewer than two pieces of 3 L is a graze: `sliceSolid` gives `null` and
      nothing happens. A forearm alone is 2.8 L, so a stroke that would take only a forearm
      grazes.
    - **Any cut still downs the enemy**, and what is left of it is one large piece: the
      owner's call (open decision 1 of the plan, decided so in phase 5).
  - **How a cut looks** (phase 5 of the slicer's plan, R3 to R5): **one material draws every
    cut face**, and one variant of each surface draws the rim on every piece it is on
    (`createCutLook`, `engine/cutLook.ts`), however many pieces there are. What differs is in
    the vertices: every piece carries a `scar` (`SCAR`, `engine/scars.ts`): how far each vertex
    is from the nearest cut, when that cut was made, and which cut face it shows. The look
    holds the rest: the game's time (`advance`, from the pieces' view) and a palette of up to
    16 faces (`CUT_LOOK.faces`).
    - **A cut face** (R4) glows its `glow` when fresh and cools to its `color` over
      `CUT_LOOK.cool` (2.5 s). It is content (`CutFace`, `cutFace` on a type of enemy and on a
      weapon): a type's body cut through shows the type's, its weapon the weapon's, a rocket
      its launcher's; a part with none shows `PLAIN_CUT`.
    - **The rim** (R3): a molten line (`molten`, 6 mm) where the cut meets the surface, as hot
      as the face and cooling with it, in a band of char (`charred`, 18 mm) that stays.
      `markSplit` works out each vertex's distance as the cut is made, spreading it over the
      surface from the faces the cut went through, out to `SCAR.reach` (3 cm). A face of the
      plane the cut did not go through marks nothing, so an arm cut off beside the trunk leaves
      no line round the trunk (R2's `tee`). The slicer carries the scar into every piece as it
      carries any attribute. At the arena's camera distance the rim is a pixel or two wide.
    - **The burst** (R5): as a cut is made, the port hands `SlicedSolid.outline` (the rings of
      the faces it went through, in the solid's frame) to `LaserBeamView.burst`: a spark off
      each point of the outline, or every few past 96 (at 0.7 of the beam's sparks' speed), and
      a bright line on to the next, gone in 0.15 s (`BURST`), drawn as one instanced mesh on the
      game's time. On a coarse mesh (a drawn weapon's box) the sparks fly from its corners only.
    - **Done when it held**, in a browser, in the arena at a quarter speed: three soldiers cut
      by the laser, each cut's burst running along it, the faces glowing orange as the halves
      parted with the rim along them, the sizzle under the beam and the clank as the pieces
      landed (four or five a cut); 31 pieces, three surfaces and one cut-face material. The
      beat of slow motion and the inertia were checked by tests only.
  - **An animated model is cut in the pose it is drawn in.** Skinning happens on the GPU, so a
    `SkinnedMesh`'s geometry is its rest pose; `createPosedMesh` (`engine/pose.ts`) does on the
    CPU what its shader does, into a plain mesh, and that is what the beam meets and the slicer
    cuts. Posing costs (about 1 ms for 10k vertices), so an enemy's `Sliceable` also has
    `bounds` (a box round it: a ray that misses it skips it) and `prepare()` (pose it, once a
    step); `meet` and `sliceSolid` call `prepare` only on what a ray reaches.
  - **The pieces** (`lib/fragments.ts`, pure, no physics engine: it is the game's own, against
    the same `Colliders` as the player): position, turn, velocity and spin; gravity; contacts
    at the pieces' surface points against the floor, the map's edge, the blocks and each other,
    settled together a few rounds per step (sequential impulses) with bounce and friction; they
    go to sleep when still and wake when knocked. `bodiesAfterCut` gives each piece, however
    many, the solid's own motion plus a small push from the cut (apart, along the sweep, down
    the beam); a piece on both sides of the plane (`side` 0) gets no new face and no push. A
    piece is, to the others, its box cut down by the planes that made it (`cuts`), so the two
    halves of a cut meet exactly on the cut. They last `lifetime` seconds, at most `limit` (40)
    of those not yet fading at once (`lasting`; a crumb is born fading), holding at most
    `PIECE_BUDGET.triangles` (150,000) between them (`CutPiece.triangles`, from its mesh):
    past either, the oldest go early, then the cut's own smallest.
    **A fast piece is not braked, nor lost through a block** (F8): nothing goes faster than
    `maxSpeed` (20 m/s) unless it was born faster (`Fragment.topSpeed`: a missile's halves fly
    on at its speed), and a step is taken in up to eight parts while a piece awake moves more
    than its radius in one (`subStepsOf`), so it meets a thin block it would have passed.
    Pieces block nothing: the player, enemies and shots pass through them, and enemies do not
    push them.
    **They turn as their shape says** (R8): a piece's moment of inertia is worked out from its
    mesh (`inertiaOf`, `engine/fragments.ts`, from each lump's second moments in `lumps.ts`),
    the whole tensor, and handed to the rules as `SolidShape.inertia` (`invInertiaOf`): a rod
    spins about its length, where as a box of its size it spun 45° off it. Nothing turns more
    easily than something `MIN_THICKNESS` (5 cm) thick would; a shape without one turns as a
    box of its size, as before.
    **Their knocks are heard** (R6): a contact closing faster than `FRAGMENTS.knockSpeed`
    (2 m/s) is a `Knock` (where, how fast, the lighter piece's mass), the hardest for each piece
    or pair a step, and `stepFragments` returns them with the pieces.
  - **In the step** (`stepGame`, `lib/game.ts`), after the shots: the pieces move
    (`stepFragments`); the laser is switched; what there is to cut is gathered (`solidsOf`),
    and the beam is cast and followed across it (`sweepLaser`: `sweepBeams` → `meetBeam` →
    `traceStroke`); each cut is made at once (`makeCut`: the port's `slice` → `bodiesAfterCut`,
    from the thing's own motion → its kind's `cut` → `addFragments` → the port's `addPiece`),
    and the solids the rest of the step's beam can meet are the lasting pieces from then on
    (crumbs are not). **A cut a step at most** (`PIECE_BUDGET.cutsAStep`, phase 6): the rest
    wait in `LaserWeapon.queued`, each in the frame of what it cuts, and are made first in the
    steps after, the laser let go or not (the step gathers solids while any wait); one whose
    thing is gone meanwhile (shot down, a piece cut again) is dropped. A sweep across three
    enemies cuts them a step apart. An enemy cut is marked by `sliceEnemies`
    (`ENEMY_CUTTABLE`'s `cut`: down at once, `sliced`, so the view hides the body in favour of
    its pieces, and back whole at the respawn). They count for the score like any other.
  - **A piece cut again is replaced by what the cut leaves** (`removeFragment`, then as
    above). One under `scrapVolume` (12 L) that the beam only grazes burns away under it
    (`burnFragment`): otherwise it would shield whatever is behind it.
  - **Giving the laser to someone else** (a drone, later): another `LaserWeapon` in the state,
    its own `castBeam` from its own muzzle, and another `createLaserBeam` with another
    `BeamStyle`. `sweepLaser`, the table of kinds, the slicer and the pieces are shared as
    they are.
  - **It is heard** (see Sound): `laserOn` and `laserOff` when the beam appears and goes, the
    `laserHum` loop in between (`hum(beamSwing(…))`: louder and higher the faster the beam
    swings), and `laserCut` at the place of every cut. A robot cut down still makes the usual
    `enemyDown` as well. The `laserSizzle` loop is where it lands (`sizzle`: none in the air,
    low on a block or the floor, louder and a little higher cutting into something), and
    `clank` is the pieces' knocks: louder the harder and the heavier (`clankLoudness`), at most
    five a second and three at once, the loudest first (`paceClatter`, `GameState.clatter`).
  - Nothing of it is in the editor but the beat of slow motion (see Slow motion): `LASER`,
    `FRAGMENTS`, `CUT_LOOK` and `BURST` are constants, the cut faces content.
  - **What it costs is measured, and its faults are pinned** (phase 0 of the slicer's plan).
    `pnpm bench:cuts` and the workbench's Cuts tab run one bench (`engine/cutBench.ts`) on the
    same seeded cuts, so a phone is timed on the computer's very work. Phase 1 made the same
    cuts cheaper: on an M1 Pro, the soldier (10,000 triangles) is cut in about 2.5 ms with
    0.4 MB of heap, and a ray meets it in 0.1 ms (11.5 ms, 21.8 MB and 0.6 ms before). Phase 2
    made every cut close, at the same cost. Phase 3 gave each lump a piece and ended a cut
    where the beam did, for about 1.5 ms more (4 ms median; the lumps 0.8 ms, the pieces'
    meshes 0.6 ms). Phase 4 changed no cut: the same pieces, at the same cost. Phase 5 marks
    the scars, about 0.4 ms a cut (the `marks` stage): 4.6 to 4.9 ms median, against 3.7 to
    3.9 on main the same day, for the same pieces. Phase 6 changed no cut of the bench's body
    (one mesh: nothing to join): 4.4 to 5.0 ms median, against 4.8 to 5.1 on main. The bench
    says what each cut leaves (`Pieces a cut (F1)`: pieces, on the
    far side, crumbs, lumps). The slicer's tests cut each test shape 1,000 times
    with either normal (`cutAgainAndAgain`: every piece closed, the volume kept, under one
    triangle in 200 with no area), and close a face in the plane (F2), a cut through a gap
    (F3), a star and a fold whose outlines cross themselves (F4, `prismOn`) and a face along
    straight runs (F5); the bench's tests cut every weapon's model across, leaving no more
    open edges than it came with. They record what it gives on a few shapes (`__snapshots__/`:
    a change to the slicer shows there, on purpose or not). F1 (a shin a piece, `legs`) and R2
    (a stroke across one arm of `tee` leaves the trunk whole, a sweep right across halves it)
    are ordinary tests now: no fault is held as an expected failure. A fault found later is
    pinned as an `it.fails`; **fixing it turns its test red**: make it an `it`.
  - **What a phone can carry** (phase 6 of the slicer's plan; `PIECE_BUDGET`,
    `lib/budgets.ts`): a piece is one mesh, a draw call a material (its surfaces, then the cut
    faces): a soldier's top with the rifle in its hands is four, its legs two. 40 pieces may
    take `PIECE_BUDGET.drawCalls` (120: soldiers each cut once at the chest);
    `engine/fragments.test.ts` counts them, as `props.test.ts` counts walls (83 for its 40, and
    314 on main: a mesh a part, each drawn again for its shadow). On a low tier
    (`CreateGameParams.lowTier`: unless told, a device whose main pointer is a finger,
    `(pointer: coarse)`) nothing casts a shadow: the renderer draws none
    (`renderer.shadowMap.enabled`). Elsewhere pieces do, twice the calls. Pieces
    hold at most `PIECE_BUDGET.triangles` (150,000, those not yet fading), and a step makes one
    cut (`cutsAStep`). Joining a piece's parts costs about 0.3 ms a cut of a soldier with its
    rifle. **The frame is not in the plan's budget yet** (under 150 calls with 40 pieces): in
    a browser, twelve soldiers swept at the chest left 40 pieces in 106 calls (398 on main, in
    154 meshes), and twelve soldiers alone took 150: ten draws each, its body, its mood light
    and its drawn rifle, seven meshes and a sight. Shadows were not what cost: the soldiers cast
    none, and turning them off saved 18 of 168. With the rifle drawn as one mesh (see Weapons) a
    soldier is four draws, twelve take 72, and 40 pieces leave the frame at 168: 102 the pieces,
    66 the rest. Nothing has been timed on a phone (which phone is open decision 5 of the plan), and
    `webglcontextlost` is not handled.
- **Player health** (`lib/vitals.ts`): bolts (`stepFlight` with the player as the only target)
  take the `damage` of the weapon that fired them; health comes back after `regenDelay` without a hit. At 0 the player is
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
  - **Two of them lift her on a jump made in the air** (`DroneOwner.lifted`, from
    `risingOnAirJump`; `Drone.lifting`). It is a look: the jump is the physics', made on the
    press, and never waits for them (see Movement). On that step the two lowest drones
    (`liftersOf`: the same two until it is over) leave their laps for under her feet, and are
    there within a tenth of a second: each is first carried along with her (`owner.velocity`),
    then closes at `DRONE.rush` (25 a second, against `follow`'s 8). When she stops rising they
    fly back to their laps, which went on turning meanwhile.
    - **Under her soles, either side of the middle, in line with their laps** (`underFoot` 0.25
      below, `footSpread` 0.28 out; `underFoot()`): not her left and her right foot. Each then
      darts straight in and leaves by its own side. Sent to a foot each, the two flew back
      through one another.
    - Never into the floor or a block she is over (`groundUnder`): they stay a drone's room
      above it, so a jump made just over the ground has them at her ankles.
    - **They hold fire while they lift** and face the way she does; the others go on as they
      were. One drone alone goes under the middle; with none she jumps the same.
    - Down, nobody is lifted (`liftersOf`).
    - **The limit**: with four (the game's) no two ever touch, lifting or flying back, and a
      test says so over many timings; nor do the pair with 2, 3, 8 or 12. With more than four
      (laps shared), one flying back can brush one on its lap for a frame. Only a look: drones
      block nothing.
  - **Seen, not heard**: a lifting drone burns a jet under it (`engine/drones.ts`: a cone,
    unlit and additive, fading to its point by vertex colours; never a light, which would
    recompile every material) and its eye and band flare. She **stands on them** while they
    lift (`liftedAir`, see The character's model). The second jump sounds as the first does:
    the lift has no sound of its own.
- **Sound** (`lib/sound.ts`, `engine/sound.ts`): seventeen sounds played once, one file each
  (the player's shot, a drone's shot, an enemy's bolt, an enemy going down, the player going
  down, a jump, the laser coming on, going off and cutting, a rocket launched, a rocket or a
  grenade bursting, a piece knocking against something, a grenade launched and a grenade
  bouncing, a reload begun and done, and a trigger pulled on an empty magazine), two loops,
  the laser's hum and its sizzle, and the enemies' sounds, which the editor gives from any
  file in the folder.
  - **The enemies' sounds** (`lib/enemySounds.ts`, `Tuning.enemySounds`, one `EnemyTypeSounds`
    per type) are of two kinds, both pure, both from the step:
    - **On an animation** (`animations`, one per `ANIMATION_PARTS`: idle, walk, run, walk
      backward, death; the clips enemies play, not every clip in the file): plays when the
      enemy's part changes (from `gaitOf`, as the view picks its clip; `death` while down), and
      again on every loop of a walk, run or walk backward (`speed / stride`), so a footstep
      keeps pace. Not at the start of a game or a respawn: an enemy that appears is not one
      that started to walk. Nor while a blast has it off its feet (`offItsFeet`): it keeps the
      part it had, and plays no step as it slides.
    - **Now and then** (`behaviours`, at most `SOUND_LIMITS.behaviours`): each plays at a gap
      rolled between its `min` and `max` seconds, counting only time the enemy is up and in
      the mood it is `when` for (`always`, `patrol`, `search`, `chase`). Rolled with `chance`
      (`lib/hash.ts`) from the seed, the enemy's id, its `lives`, the sound and how many times
      it has played, so a group never speaks in chorus and a test replays it. A wait is cut to
      a new, shorter `max` at once. Type 2's voice is one of these by default (20 to 45 s).
    - `stepEnemySounds(tracks, { before, after, tuning, sounds, seed, dt })` keeps one
      `EnemySoundTrack` per enemy and returns the step's `cues` (file, volume, where);
      `stepGame` hears each (`hearFrom(volume, at, listener)`) as a `file` event, and
      `createGame` plays it with `sound.playFile`.
    - **Any recording in `assets/sounds/` can be given** (`SOUND_FILES`, a glob,
      `infra/soundFiles.ts`): drop a file there and it is in the editor's lists at the next
      reload. A saved sound whose file is gone plays nothing and shows as "(missing)".
  - **Sounds come from what happened in a physics step**, never from the render path:
    `stepGame` hears each (`hear(name, where, ears)`) where the thing happens (a bolt is
    launched, `jumped()` in `lib/physics.ts`, `newlyDown()` in `lib/enemies.ts`, the player's
    health reaching 0) and returns it as a `sound` event, which `createGame` plays
    (`sound.play`). To add a sound: a name in `SOUND_NAMES` (`lib/sound.ts`), its recording,
    volume and variation in `content/sounds.json`, and one such `heard(hear(…))` in the step.
  - **`hear` decides, the player only plays.** `hear` (pure, tested) makes a sound quieter with
    distance (silent beyond `earshot`) and puts it on the side it comes from as the camera sees
    it; the player's own sounds pass `null` for the place. Which recording, loudness and pitch
    variation per sound are content (`content/sounds.json`, `HearParams.sounds`): tune there.
  - **Audio starts on the first key or click** on the game's element (browsers don't allow it
    earlier). Before that, and for a recording that failed to load, `play` does nothing: sound
    must never break or delay the game. Sounds asked for while suspended are dropped, not queued,
    except the one made by that first key or click.
  - **A loop is a state, said every step.** `sound.loop(name, tone | null)` (a `LoopName`, and a
    `LoopTone`: volume, playing rate) starts the loop if it isn't going, eases it toward
    the tone if it is, and fades it out on `null`. The step says it every time (a `loop` event
    from every `stepGame`), so nothing has to remember to stop it, and it starts by itself
    once the audio is on. Pausing calls `sound.hush()`, because no step runs to say stop; the
    first step after resuming starts it again. The page going hidden (another tab, a minimised
    window) hushes them too, by the player itself: the browser runs no frames then, so no step
    does, paused or not (the editor open, the workbench), and no loop starts until the page is
    back. Before, a latched laser hummed on in a tab nobody was looking at. To add a loop: a
    name in `LOOP_NAMES`, a file
    whose end runs into its start (named in `content/sounds.json`), a pure function for its
    tone, and its `loop` event in the step.
  - The player finds each named sound's recording by its file name in `SOUND_FILES`
    (`createSoundPlayer(target, { sounds, library })`); one that isn't there is silent and says
    so, and the content test (`contentProblems`) fails on it first. Those taken from elsewhere are all CC0 (real firearm recordings, an explosion, foley);
    `assets/sounds/README.md` lists the source of each. Keep that list current, trim leading
    silence from any new recording and bring its peak to about -1 dB, so the volumes in
    `content/sounds.json` keep their meaning.
  - **The laser's sounds, the clank and a weapon's reload are made, not recorded**:
    `node scripts/make-laser-sounds.mts` writes the nine (`laser-on`, `laser-off`, `laser-cut`,
    `laser-hum`, `laser-sizzle`, `piece-clank`, and `weapon-reload`, `weapon-reloaded`,
    `weapon-dry-fire`) from sine waves and seeded noise (the same bytes every run), so nobody
    else's sound is in them and there is nothing to license. The reload's three are stand-ins
    (clicks of metal): the owner will give recordings.
    Change a sound by changing the numbers there. They are meant to recall the hum of a film's
    energy sword without being it: never replace them with a clip taken from a film or a game,
    whatever license the upload claims.
  - There is no mute or volume control yet (`SOUND.master` is the overall level).
- **The character's model** (`engine/character.ts`, files in `assets/characters/`): the player
  is drawn with `player/model.glb` when there is one (a rigged model, as Meshy.ai exports it),
  and as the capsule while it loads, without one, or if it fails to load (reported in the
  console).
  - **A folder a character**: `<name>/model.glb` is the rigged mesh (with clips in it or
    none), and `<name>/animations/<file>.glb` are its animations in files of their own, one
    clip each. **The file's name says what its clip plays** (`CLIP_FILES`, `clipFileUse` in
    `lib/character.ts`): a part (`idle`, `walk`, `run`, `back`, `jump`, `death`), or a part on
    the ground with the weapon up (`aim-idle`, `aim-walk`, `aim-run`, `aim-back`). Any other
    name is not played, and never fetched by the game: only the editor's preview loads it.
  - **Found, not imported**: `infra/characterModels.ts` globs those two patterns and finds
    each character by its folder (`findCharacterModel(files, 'player')` → a `CharacterModel`:
    `url`, and `animations`, file name → url), so the game builds and runs with no model, and
    anyone without the file plays as the capsule. Which folder is whose is each definition's
    `model` (`characterModel(name)`, `enemyModelsOf(definitions)`). `createGame` takes
    `playerModel` and `enemyModels` (defaults: those its `content` names), so a test page can
    pass its own.
  - **Loaded together** (`loadModel(model, { store })`): the model and the animation files the
    game plays, at once; from an animation's file only the first clip is kept, called by the
    file's name, and any mesh in it is thrown away. A file that fails to load, or has no
    animation, is reported and done without: the model still shows.
    `loadModel(model, { store, everything: true })` (the preview) loads every file, whatever
    its name. The result's `release()` lets go of its files in the store.
  - **One store for the page's files** (`infra/assetStore.ts`, `createAssetStore`): `GameView`
    makes one and gives it to the game (`CreateGameParams.assets`) and the editor's previews,
    so **each file is fetched once**, however many ask: opening a preview fetches nothing the
    game has. Its bytes are kept while anyone holds them (`hold`, `release`); a fetch that ends
    after `dispose()` is let go of at once; a failed one is tried again at the next ask. Each
    user parses its own copy (the game closes the hands in its geometry, the preview keeps them
    open). It says how far along it is (`progress`, against the manifest's sizes), which
    `GameEvents.onLoading` takes to the `LoadingBar` (through a `createLatest` store, like the
    HUD). The game is playable meanwhile: stand-ins are drawn until each model is in.
  - **Only the models the roster needs are fetched**: the player's, and one for each type that
    can spawn (`spawningTypes`: a share above 0), asked for at the start and on every
    `setTuning` (`EnemyView.want`). Any other type's is fetched the first time one is drawn.
  - **Shrunk without looking different** (`shrinkModel`, `infra/assetShrink.ts`, with
    gltf-transform and sharp, dev dependencies): the data nothing uses dropped (Meshy's files
    carry up to 1 MB of it), a mesh that never was welded, the mesh quantized (below),
    textures WebP at 2K at most. Every clip stays (the preview plays them; the unplayed ones
    cost a few kB). A file already done is given back as it is.
  - **Quantized, then put back on load** (`lib/quantization.ts`, `engine/dequantize.ts`): the
    mesh is stored in 16-bit integers (about 300 kB less a model). gltf-transform folds the way
    back into the skin's inverse bind matrices, so it would still draw right, but its numbers
    would no longer be metres, and the game works on them (the hands are closed in its
    geometry, the pose is worked out on the CPU to be cut, the slicer cuts it). So shrinking
    writes the way back in the mesh's extras (`Quantization`: offset and scale), and
    `loadModel` puts the points and the bone inverses back as they were (`dequantize`):
    everything after sees the file as it was, to 0.013 mm. `dequantize.test.ts` quantizes a
    skinned box, loads it with three's GLTFLoader, and checks the points, the skeleton and the
    pieces of a cut against the box never quantized. A model quantized by another tool has no
    record, and `checkModel` stops it.
  - **Meshy puts the whole character in every animation it downloads** (about 15 MB), so
    `pnpm characters` (`scripts/pack-characters.mts`) rewrites each file in `animations/` down
    to its clip (tens of kB) and shrinks each `model.glb` (above); a file already done is left
    alone. `infra/characterModels.test.ts` reads the files on disk and fails on an animation
    that still has a mesh or an image in it.
  - **A new model is one command** (`pnpm asset:add <download.glb> --as <id> --kind <kind>`,
    `scripts/add-asset.mts`, the kind `enemy`, `player`, `prop` or `weapon`; a prop: see
    Props, a weapon: Weapons). It reads the download and says what is in it
    (`inspectModel`), checks it (`checkModel`, `lib/assetChecks.ts`: an error stops, a warning
    is printed, a note says what the game will do about it), works out which clip plays what
    (`mapClips`; `--clip walk=Walking` overrides a guess), shrinks it, checks the result again
    and the total against the budget, then writes: the download as it came to `assets-raw/<id>.glb`
    (ignored by git), `assets/characters/<id>/model.glb`, its manifest entry (`--source`,
    `--licence`), and the definition (`intakeDefinitions`, `infra/assetIntake.ts`): the player's
    `model` and `clips`, every type of enemy using that model's `clips`, or a new type in
    `content/enemies/<id>.json`, the first type's numbers to start from, to tune in the editor.
    `--dry` does it all and writes nothing; a model already there is replaced only with
    `--replace`. Done when it held: a Meshy download brought in as `brute` played in the game
    after this one command, its fetch was the only one besides the player's, and opening its
    preview fetched nothing.
  - **The manifest** (`assets/manifest.json`, `infra/assetManifest.ts`): one entry a character,
    prop or weapon file, its kind, bytes, triangles, texture side and clips (read from the file), and where it
    came from (`source`, `licence`: kept when the file is read again). The loading bar counts
    on its sizes. A model's entry also keeps its `inspection` (what `inspectModel` read: bones,
    clips and how far they travel, open edges, textures…), so the checks (`checkModel`, pure)
    run in the browser too: the workbench's Assets tab runs them with the definitions' clips as
    they are now. `inspectModel` needs Node and the file; the manifest carries what it found. `pnpm characters` and `pnpm asset:add` write it (`refreshManifest`), never a
    hand; `infra/assetManifest.test.ts` fails when it no longer says what the files are
    (`manifestProblems`: its inspection included), when a shipped model fails `checkModel`, and when a definition names
    a clip its model does not have (`clipProblems`). Every `licence` is `null` so far: fill
    them in.
  - **A clip from another export of the same character is fitted, never copied**
    (`node scripts/take-animation.mts <from.glb> <animation> <character> <file>`; with only the
    file, it lists its animations). Meshy rigs every export a little differently (the player's
    two: joints 2 to 5 cm apart, bones up to 13° apart), and a clip carries its skeleton's bone
    lengths: copied, it squeezes the body and turns hands and feet. The script writes
    `<character>/animations/<file>.glb` as Meshy itself fits one motion to two skeletons: every
    bone turns as much as it did from rest, the hips travel as far, and each foot (found by
    name) is put back where it was, the leg bent to reach. `player/animations/death.glb` is the
    earlier player model's `Dead`, made that way (that model is at
    `07f95f2:src/modules/game/assets/characters/player.glb`).
  - **Fitted on load** (`fitModel`): scaled to `CharacterTuning.height`, feet on the floor,
    centred over the collider, whatever units it came in; materials made `transparent` at once
    so fading never recompiles; skinned meshes never frustum-culled. The model only looks the
    part: the collider is still `PLAYER_SIZE`.
  - **Which clip plays what** (`lib/character.ts`, pure): the parts are walk, run, back (walk
    backward), idle, jump and death. Every clip is put in a slot (`ClipSlots`: a part, with the
    weapon down or up): the model's own clips by their names (`sortClips`: plainest name
    first, so in a Meshy "All Added" file of Running, Walking, Groovy_Walk, Hip_Hop_Dance_3…
    the walk is `Walking`; then looser ones), those in files of their own by the file's name
    (`slotClips`). **A definition's `clips` say it outright** (`ClipMap`: slot → the model's
    clip, `"walk": "Walking"`, `"aim-run": "Run_and_Shoot"`), written by `pnpm asset:add` from
    the names (`mapClips`) and changed by hand where it guessed wrong: with them, the names are
    not guessed at (`namedClips`), and a clip they leave out plays nothing. **A file wins over
    the model's clip for the same slot**, and `castClips` then gives each part its clip. A missing one is covered: the walk plays a missing run, the
    run a missing walk, and a missing back is the walk played backward (`reverseClip`).
  - **Clips that loop stay on the spot** (`inPlace` in `fitModel`, `stayInPlace` in
    `lib/character.ts`): the walk, run, walk backward and idle have whatever their hips travel
    from the first key to the last taken out evenly (a copy: clips are shared), so each ends
    where it began. Meshy's `Walk_Backward` walks a metre across the floor every loop, unlike its
    `Walking` and `Running`: played as it comes, she slid behind where the game has her and
    jumped back at each loop. The game moves a character, never a clip; the death clip is played
    once and keeps its fall.
  - **Walk, run, back up, stand or jump** is `gaitOf` (`lib/character.ts`, pure): on the ground
    `moving` is `back` when moving away from `facing` (S), else `run` from `runFrom`, else
    `walk`, each at `speed / its stride × its clip length` so the feet keep pace; stand while
    still or down; in the air, `air` (0 leaving the ground, 0.5 at the top, 1 back down) read from the
    vertical speed against `MOVEMENT.jumpSpeed`. The view eases the rate and blends the clips
    (`easeToward`): one ground clip at a time (idle, walk, run, back), under the jump, under the
    death. With no idle clip, standing is the walk held still; with no jump clip, the air holds
    the stride.
  - **Going down plays the death clip** once (`LoopOnce`, held at its end) until the respawn.
    `CharacterView.hasDeath()` tells `createGame` not to squash and fade the body as it does
    for a model without one (and the capsule).
  - **The jump clip follows the physics, not its own clock**: `jumpPhases` finds its takeoff
    and landing from the hips' height (after the crouch, back down to standing), `jumpTime`
    holds it between them as far through as `air` says (its crouch before takeoff is never
    shown: the physics jumps at once), then plays the landing; `jumpShows` keeps it up through
    the landing standing still, and lets the walk take over at once landing on the move.
    `fitModel` caps the clip's hips at standing height (a copy: clips are shared between
    games), since the physics does the lifting; its crouches stay. Animation runs in the
    render path on the frame time, so it stops while paused.
  - **Lifted by her drones, she stands on them** (`liftedAir`, `GAIT.liftAir`;
    `CharacterView.sync`'s `lifted`, true while any drone is `lifting`). A second jump finds
    the clip half way through, legs tucked up, away from the drones meant to be pushing them.
    So while they lift, the animator shows the jump near its start instead (from 0 as they
    take her to `liftAir` as she stops rising: legs down, soles on them), and remembers how
    far behind the real jump that is (`behind`). When they let go it catches up over `LET_GO`
    (0.12 s), so she folds into the jump as they peel away and nothing snaps.
  - `CharacterView.dispose()` releases the model, its textures and skeletons; a model that
    finishes loading after the game was disposed is released at once.
  - **Clips made with the weapon up play while it is** (`Casting.aimed`, `FittedModel.aimed`).
    A file says so with `aim-` (`aim-run.glb`), a clip of the model in its name, as a word of
    its own (shoot, shooting, aim, fire, gun, rifle: `Run_and_Shoot`). A part takes a plain
    clip when there is one (`Running` is the run) and the weapon one otherwise (her only walk
    backward is `Walk_Backward_While_Shooting_inplace`: it plays weapon up or not); where
    there are both, the weapon one is that part's `aimed` clip, kept on the spot like the rest. The animator plays
    it instead while `aiming` (`Animator.sync`): for the player while her weapon is up (firing,
    and `WEAPON.aimHold` after), for an enemy in a fight (`enemyStance` is `aimed`). The arms
    are still bent to the weapon after it: the clip gives the body its lean, not the muzzle
    its place.
  - **Playing the clips is `createAnimator(model, body)`**, apart from the view, so the enemies
    play theirs the same way (below).
- **The enemies' models** (`engine/enemies.ts`, `enemy-type-1/`, `enemy-type-2/`): one per
  type, with the same rig, clip names and folder as the player's, each loaded once by
  `createEnemyView` and fitted by `fitModel`; each enemy gets its type's `cloneBody` (its own
  bones and materials, shared geometry and textures) and its own `createAnimator`. Robots
  (built from primitives, in their definition's `standIn` colours) stand in while a type's model loads
  and without one. An enemy that comes back as another type gets a new body (`EnemyMesh.type`),
  while it is popping in, so the swap never shows. The body it had is let go of whole, its
  skeletons included: each `cloneBody` skeleton is drawn from a bone texture of its own on the
  GPU, and until phase 6 of the grenade launcher's spec it stayed there (three minutes of a
  fight on the yard took the renderer's textures from 23 to 86; `enemies.test.ts` holds it).
  - Their gait comes from how far they moved in the last step (`step`): walk on patrol and
    strafing, run when chasing (from `EnemyTuning.runFrom`), the walk backward backing off.
    Off its feet (`offItsFeet`: a blast threw it) it is drawn in the jump's pose as it slides,
    not walking; a body a blast threw is drawn sliding between steps, as one up is.
  - The mood shows in a small spinning light over the head (`MARKER`), which swells and goes
    white on a wind-up like the robots' eye; it is hidden while down.
  - Down, the death clip plays and the body fades out over the last `FADE_OUT` seconds before
    the respawn (robots and a model without one squash and fade at once). Cut up, the body is
    hidden and its pieces keep the model's textures (`wrecks`: opaque copies of its
    materials, as the enemy's own fade and flash).
  - What can be hit is still `ENEMY`'s box: `height` and `turn` only change the look.
- **Weapons** (`lib/weapon.ts`, `lib/arm.ts`; `engine/weapon.ts`, `engine/hold.ts`): every
  character holds one, and **every shot leaves its muzzle**. The rules and the drawing share one
  definition of where that is, so a tracer starts at the weapon on screen.
  - **A weapon is a definition of its own, and a character names the one it carries**
    (`content/weapons/<id>.json`, `WeaponDefinition`): its `look` (`body`, `accent`,
    `bulk`), its three `points` along it from the held end (`grip`, `support`, `muzzle`),
    its `shot` (the look of what it fires), its `cutFace` (what a cut through it shows), its
    `tuning` (`speed`, `damage`: what its shots do, the editor's Weapons section), and, if it
    has them, its `magazine` (`rounds`, `reload`: her weapons only) and its `recoil` (`kick`,
    `climb`, `view`, `settle`: only seen). A character's definition says
    `"weapon": "rifle"`, so **changing a character's weapon is one line** (`weapons.test.ts`
    shows it with the runner carrying the soldier's rifle). `carriedBy(character, weapons)` gives what
    the rules and the views take: the weapon, its `Hold` and its `WeaponDesign`. Two
    characters may carry one weapon: a change to it changes it for both.
  - **A weapon is held at a place and turns about it**: the place is the character's (its
    `hold`, a `HoldPlace`: its held end is `side` to the holder's right, `height` up and
    `forward`), how far the muzzle is is the weapon's (`points.muzzle`); together they are a
    `Hold` (`weaponHold`: the place, and `length`), and it points from there at the target,
    `length` long. `aimWeapon` gives that pose and `muzzleOf` its far end: the origin of the
    player's shots (`muzzleFor`, the laser's beam too) and of the enemies' bolts. The player's
    comes round with her aim (`swings`: she turns to face a shot over a few frames, the
    weapon is on it at once), an enemy's stays on its right as it faces. Her launcher has a
    place of its own, on her shoulder (`launcherHold`; without one, her `hold`). Move a muzzle
    by changing the character's `hold` or the weapon's `points`, nowhere else.
    `contentProblems` checks that every hold is over a barricade (something "low enough to
    shoot over" must be), an enemy's at its eye and within its shoulders, every character
    carries a weapon there is, and every weapon's grip comes before its support, both short
    of its muzzle.
  - **What a weapon does and what its holder does stay apart**: how fast its shots fly and
    what they take off the player are the weapon's (`Tuning.weapons`, `EnemyKind.weapon`);
    how often its holder fires, winds up and waits its turn are the character's
    (`fireInterval`, `windup`, `volleyGap`), and so is how far a bolt reaches
    (`ENEMY.boltReach`, `SHOOTING.reach`: a slower weapon's shots live longer, not shorter).
    The player's shots fly at her weapon's `speed`; they take one hit off an enemy, whatever
    its `damage` says, which counts only in an enemy's hands. A magazine is the weapon's
    behaviour too, kept apart from what it fires (`lib/magazine.ts`: the step asks it whether
    the weapon may fire, makes the shot, rocket or grenade, then tells it a round left), and
    so is its recoil (`lib/recoil.ts`), which no rule reads.
  - **Carried, ready or aimed** (`Stance`, `holdWeapon`): lowered across the body with nothing
    going on, up while firing. The player's stays on what it was last fired at for
    `WEAPON.aimHold`. An enemy's goes by its mood (`enemyStance`: patrol lowered, search
    ready, chase aimed, at the player while it winds up, else at where it last knew them),
    and what is behind it (beyond `WEAPON.aimTurn`) is not aimed at through its own body. It
    comes up in `WEAPON.raise` and down in `WEAPON.lower`: this easing is drawing only, the
    rules never wait for it.
  - **Kicked and reloaded, drawn only** (`createArmament`'s `fire(recoil)` and `reloading`).
    A shot of a weapon with a `recoil` draws it pushed back along its barrel by `kick` and
    its muzzle tipped up by `climb`, easing back over `settle` of game time (`kickedPose` over
    the pose, never kept in it: settled, the weapon is where the rules have it, to the
    millimetre, `hold.test.ts`). A reload draws it let down and turned across her body
    (`WEAPON.reloading`, `reloadPose`), her left hand going back from the handguard to the
    breech and pushing twice; never while it is aimed (the laser's aim wins), and a reload
    drops the aim held after a shot, so it shows. Nothing moves where a shot leaves from:
    nothing fires while a magazine reloads.
  - **Drawn from primitives** (`createWeapon`, from a `WeaponDesign`: the weapon's look and
    its grip and support, `designOf`; `createArmament({ root, hold, design, … })` takes both
    as values): a stock, receiver, grip,
    magazine, handguard and barrel, each a closed mesh (so the laser cuts it with its holder:
    it is among the enemy's `Sliceable` parts), and a sight strip in the colour of its shots
    (unlit, so it reads as glowing). Its barrel runs along +z from the held end, `Hold.length`
    long. A look with `"form": "tube"` (`WEAPON_FORMS`; a rifle without one) is drawn as a
    launcher instead (`tubeWeapon`): a low-poly tube from behind the shoulder to the muzzle,
    flared behind, a grip under it, a sight on its left side with a glowing lens, the left hand
    under the tube. **It is drawn as one mesh** (`WeaponView.drawn`, `Armament.drawn`): its
    body's parts in one slot, its glow's in another, two draw calls where a mesh a part was
    eight. The laser still cuts the parts one at a time, hidden (`WeaponView.meshes`): merged,
    they overlap (the barrel inside the handguard), and the slicer cannot close a cut through
    shells that overlap (59 open pieces in 602 cuts of a box inside a box). An enemy's shadow
    follows `drawn`. `createMuzzleFlash` is a flash at the muzzle for `WEAPON.flash` seconds on
    each shot
    (`CharacterView.fire()`, `EnemyView.fire(id)` from the step): unlit and additive, never a
    light, which would recompile every material.
  - **Or from its model** (`assets/weapons/<model>.glb`, the definition's `model`; how to bring
    one in: `assets/weapons/README.md`). **A model is a look, as a prop is**: the muzzle, the
    hands' points and every rule stay the definition's. `pnpm asset:add --kind weapon` lays
    the file in the weapon's frame before it ships (`layWeapon`, `infra/weaponModel.ts`;
    `weaponFrame`, `lib/weaponModel.ts`: its longer flat side the barrel's line, its end of
    smaller cross-section the muzzle, the middle of that end on the axis, its butt at 0), and
    the game scales it for its far end to be at `points.muzzle`
    (`createWeapon(design, length, shape)`). The hands go where the model is at `grip` and
    `support` (`handPlaces`: a slice of it at each; shortcut: a magazine or a scope in a slice
    pulls a hand toward it). Each view loads the models its holders carry once (`createWeaponShapes`, from the page's
    store: `CreateGameParams.weaponModels`, `weaponModelsOf`) and arms them again when one is
    in; until then, without one and when it fails to load, the drawn weapon stands in. Its
    meshes share the shape's geometry with their own copies of its materials (to fade and
    flash); a cut piece keeps the shape's own, opaque (`Armament.surfaces`). The look's `bulk`
    then only sizes the flash. Done when it held: Meshy's Iron reaper, an 11 MB GLB, came in as
    `iron-reaper` with one command (0.35 MB, laid the right way round), was picked in the Fit
    tab's Carries and fitted by its points, drawn in the player's and the runners' hands in a
    game, its muzzle where the rules fire from (`hold.test.ts`, to the millimetre), and cut
    with a runner by the laser, its pieces textured (`enemies.test.ts`, and in a browser).
  - **The models hold it with their arms bent to it** (`createArmament`). The clips know
    nothing of a weapon, so each frame, after the animator, the three bones of each arm are
    turned again (`findArms` finds them by name at load: `…RightArm`, `…RightForeArm`,
    `…RightHand`, as Mixamo and Meshy.ai name them): `bendArm` (pure) says where the elbow
    goes for the wrist to be where the grip is, the right hand on the grip and the left under
    the handguard. **The weapon is then placed from the right hand**, wherever it got to, so
    it is in the hand even out of reach, and stays in it when the arms are let go: going down
    releases them to the death clip (`alive: false`, over `WEAPON.release`).
  - **The fingers are closed in the mesh, at load** (`closeHands`). The
    models have a hand bone and no finger bones, and their hands are modelled open: nothing
    could curl them while the game runs. So the vertices that go with a hand bone, past the
    knuckles, are turned joint by joint toward the palm (`FINGERS`), into a hook that goes
    round a grip. Once per loaded model (copies share the geometry); the editor's preview
    loads its own and keeps the open hands.
  - **Every model holds a drawn weapon in two hands**: there is no case for a model whose arm
    is its weapon. `enemy-type-2/model.glb` as it is now has a cannon for a right forearm and holds
    its weapon with it, until it is replaced by a model with two hands; its `hold` is
    type 1's until then.
  - **Stand-ins carry one too**: the capsule, the robots and a model with no arm bones have
    the weapon drawn where it is held, with no hands on it.
  - **Tests**: `hold.test.ts` builds a small rigged model in a T and checks that the muzzle
    drawn is the one the rules give, to the millimetre, whatever is aimed at; the views'
    tests check the same through `CharacterView.muzzle()` and `EnemyView.muzzle(id)`. Keep
    that true: a weapon that looks right and shoots from somewhere else is the bug this
    design is there to prevent.
  - **Fitted in the workbench, tuned in the editor**: holds, looks and points are content,
    `WEAPON` a constant. They are fitted in the workbench's Fit tab, with sliders from
    `HOLD_FIELDS` and `WEAPON_FIELDS` (`lib/weapon.ts`): the definitions' schemas
    (`holdSchema`, `weaponLookSchema`, `weaponPointsSchema`) are built from the same rows, so
    a slider and a file cannot disagree. What its shots do (`speed`, `damage`) is the
    editor's Weapons section (`TUNING_FIELDS.weapons`).
  - **Done when it held**: the runner's `"weapon": "light-rifle"` changed to `"rifle"` in
    its file, and nothing else, gave it the soldier's rifle in its hands, its points and muzzle,
    and its fat red bolts at the rifle's speed and damage (a test, and a page in a browser).
    Moving the weapons out of the characters' files changed no fight: `weapons.test.ts` holds
    every character's weapon to what its definition had (`AS_THEY_WERE`), and replays a fight
    on the yard with the arms as they were and as they are, step for step.
- **Rocket launcher** (`lib/rockets.ts`, `engine/rockets.ts`,
  `content/weapons/rocket-launcher.json`): a weapon with a `launcher` (a `LauncherTuning`) fires
  rockets, not shots.
  - **Who carries one**: the player, on key 2 (`PlayerDefinition.launcher`; 1 is her gun,
    `weapon`), and the rocketeer (`content/enemies/rocketeer.json`: the soldier's model, `share`
    1 like the others, so about a third of the yard's enemies). The left button fires the weapon
    in her hand (`inHand`); a pick changes it while she is up and has one on that key (the
    `armed` event: her view takes it up, `CharacterView.wield`). Her gun's shots in flight fly
    on, and her launcher reloads whichever she holds.
  - **She holds it on her right shoulder**, not in front of her chest as her gun
    (`PlayerDefinition.launcherHold`, `carriedLauncher`: 0.2 m to her right, 1.52 m up, the
    tube over the shoulder beside her head, its flare behind it). Her arms are short: the
    grip, 0.3 m along, is what her right hand reaches from there, so the tube is drawn where
    the rules have it (measured in a browser: its held end within a millimetre of the hold,
    lowered and aimed). `contentProblems` holds it over a barricade, as her gun's.
  - **A rocket** flies straight at its weapon's `speed`, its nose swept (`stepRockets`: it
    never goes half its length into a wall), never hitting who fired it, and bursts at the first
    block, floor or body it meets (put back `ROCKET.standOff`), or at its `range`. The weapon's
    `shot` is its look: `width` and `length` its size, `color` its flame, `impactColor` its
    blast. It is 20 cm by 1 m so that a cut anywhere along its body leaves two pieces over
    `FRAGMENTS.minVolume`: thinner, a cut off its middle was a graze and it flew on.
  - **Its blast is an explosion** (see Explosions): it hurts everyone in its radius, whoever
    fired it and their side included, as much as it sees of them, and pushes the pieces. A
    square hit adds the weapon's `damage` (one hit more to an enemy). Untouchable, she takes
    none of it.
  - **It throws her too** (`Wound.knock`, `knock` in `lib/physics.ts`): away from it over the
    floor at the launcher's `knockback` (9 m/s) times the same share as its damage, and off her
    feet, so her feet do not brake the throw at once. The lift is `MOVEMENT.knockLift` (2 m/s)
    at most, and never added to a jump: even at the top of both jumps a blast does not put her
    on a wall (a test holds it). The step adds it to her velocity after the blasts, and the next
    step moves her: at the centre, about a metre and a half. As much as a block shields her
    from the damage, it shields her from this. Untouchable, she is not thrown; the spawn shield (2 s after a
    start or a respawn) spares her health, not the throw.
  - **It throws the enemies too** (`throwEnemies`, `Enemy.thrown`, `slide` in
    `lib/enemies.ts`): the same push, over the floor only (they never leave it), added to how
    each was thrown after the blasts; from the next step on it slides that way, slowing at
    `ENEMY.throwBrake` (25 m/s²: from the centre about 1.6 m, in a third of a second). A
    block, the map's edge, the player and the others up stop it on that axis, as they stop it
    walking (`moveBody`), and it slides on along them. Till it stops it is off its feet
    (`offItsFeet`): it neither walks nor turns, a wind-up is lost and none is started; it still
    notices and makes up its mind. One the blast fells is thrown with the rest: its body
    slides, through anyone, as it falls. Frozen (the workbench's arena), it is thrown all the
    same.
  - **Enemies with one** wait its `cooldown` at least between rockets (`fireIntervalOf`), wind
    up only within its `range`, and never where the blast would take in themselves or an ally
    (`clearOfBlast`, at the wind-up and again as it fires).
  - **The laser cuts a rocket in flight** (`ROCKET_CUTTABLE`): its pieces are duds, so nothing
    bursts; the motor's half (the hindmost) burns on for `ROCKET.burn`, pushing at
    `ROCKET.thrust` (`motorBurns`, `Thrust`), and no piece hurts anyone.
  - **Seen and heard**: the launcher is drawn as a tube (its look's `form`, see Weapons).
    `createRocketView` draws a rocket as closed solids (body, nose, nozzle,
    fins) in its launcher's look, with an unlit flame; its blast is drawn by the explosions'
    view. `rocketLaunch` and `explosion` are recordings the owner gave
    (`rocket-launcher.mp3`, `rocket-launcher-explosion.mp3`), used as they came: see the sounds'
    README. The HUD's `WeaponBar` shows her weapons on their keys, the one in her hand, the
    reload and her magazines (`weaponHud`, `weaponSlots`), and `ControlsHint` says what 1, 2, 3
    and R do.
  - **Tuned in the editor** (Weapons, the launcher, Rockets: `Tuning.launchers`), its defaults
    in its weapon's file.
  - **Done when it held**, in a browser: 2 put the launcher in her hands, a click sent a rocket
    off with its flame and it burst in a fireball, both sounds played; the HUD's reload went
    from empty to ready in twentieths over the 3 s cooldown, and 1 put her gun back. Three
    rocketeers fought her in the arena (10 rockets, 10 blasts in 20 s). In slow motion the
    laser cut a rocket and its halves flew on as duds (the cut's sound, no blast); scripted
    sweeps in real time kept meeting the floor or the barricade first, so cutting one by hand
    at full speed is not checked.
- **Explosions** (`lib/explosions.ts`, `engine/explosions.ts`, `lib/explosionLook.ts`; phases 3
  and 4 of the grenade launcher's spec): what a blast does, whatever burst, and how it looks.
  A rocket and a grenade each say where they burst and whose they were (`Burst`); the weapon's
  `BlastTuning` (a launcher's `launcher`, a grenade launcher's `grenade`) says how hard; the
  step makes each an explosion in part 7 and applies it. Neither knows the other: the next
  thing that bursts needs only a `Burst` and a `BlastTuning`.
  - **Damage falls off evenly** (`blastShare`): all of `blastDamage` at the centre, down to
    `edgeDamage` of it at `blastRadius`, measured to the nearest point of someone's box, and
    nothing past it. The player takes health; an enemy takes it in hits, one for every
    `EXPLOSION.hitWorth` (25), so its health can be part of a hit (`woundEnemies`).
  - **It takes as much as it sees** (`exposureOf`): three lines from the burst up the middle of
    each box, to the legs, the middle and the head (`EXPLOSION.sightLines`); the damage and the
    throw are the share no block crosses. A wall hides all of someone, a barricade (1 m) the
    legs and middle of someone behind it, so a blast on the far side of one takes a third.
    Before phase 3 one line went to the middle, and a barricade hid all of anyone. The lines are
    `lib/ray.ts`'s, not Rapier's: the step never asks the world about the level (see The
    physics engine). `sightLinesOf` gives them, each clear or not, and an explosion keeps who it
    could reach as it went off (`Explosion.among`, the step's own list): nothing in the rules
    reads it, the physics debug view draws those lines.
  - **People are thrown at a speed** (`Wound.knock`, `knockback`), whatever they weigh: her
    (`knock`) and the enemies (`throwEnemies`), as their damage falls off. They are no dynamic
    bodies, and the speed is how a throw feels, tuned as one.
  - **What moves freely is pushed by an impulse** (`blastShoves`, `blastPush` in
    newton-seconds): the pieces of what was cut (`heftOf`: their volume at
    `FRAGMENTS.density`, a body's, so a soldier of some 103 L weighs 103 kg; `shoveFragments`)
    and the grenades in the physics engine's world (`BodiesPort.push`, from the world's next
    step on). Away from the burst, straight up from one right at it, only if it sees the thing's
    middle; it adds the impulse over the thing's mass, so a heavy piece barely moves and a light
    one flies, but nothing faster than `EXPLOSION.maxThrow` (20 m/s) at the centre, as much
    less further out as the damage: a crumb or a grenade beside it is not shot off at hundreds
    of metres a second. Before phase 3 every piece was thrown at `blastPush` m/s whatever it
    weighed.
  - **Kept while it is drawn** (`GameState.explosions`, `addExplosion`, aged by
    `ageExplosions` on game time and let go after `EXPLOSION.shown`, 2.5 s: a grenade's smoke).
    Nothing in the rules reads them, so keeping them longer changes no fight; pause, slow motion
    and single steps hold what is drawn, and the view keeps nothing of its own.
  - **A grenade's blast has a look of its own** (phase 4; `blastLook`, pure and tested: every
    flame, spark and puff from the explosion's id and age, rolled with `chance`). A white flash
    (0.12 s), flames spreading out and up from its centre to `BLAST_LOOK.fireball` of its radius
    and cooling from white through its weapon's `shot.color` and `impactColor` to an ember,
    sparks flung out and falling as streaks, and a shockwave ring running over the ground out
    to the blast's radius, so it shows how far it reached: all over by `BLAST_LOOK.fire`, the
    spec's 1 s. Its smoke, born from the fire, rises, swells and thins until 2.5 s. Its colours
    are its weapon's shot colours, not content of their own (decided with the owner: a look in
    the definition when the two launchers need to differ by more than that).
  - **Drawn in three draw calls, however many go off** (`engine/particles.ts`: one instanced
    quad a layer, each copy placed, sized, tinted and faded by attributes, shaped in its shader,
    fogged): the flash and sparks added up, the flames and smoke mixed in and drawn back to
    front (added up, a dozen flames came out white in daylight), the shockwave and a glow lying
    on what it burst over (`groundBelow`: the floor or a block's top, 3 cm above it, or they
    fight it for pixels). Nothing is made per blast; the layers are made with the view. A frame
    with a blast going off took about 6 more draw calls in a browser (100 to 106 or so).
  - **Room for the most the editor asks, the youngest first** (`BLAST`'s `bright` 256, `clouds`
    512, `ground` 32; phase 6). A blast is 21 bright, 28 clouds and 2 on the ground; at the
    editor's fastest (rounds 30, cooldown 0.1 s, reload 0.2 s) up to 27 go off together, and on
    the yard they asked for 187, 429 and 15. With room for 160 and 256 the oldest were drawn
    first and the newest dropped (100,514 clouds in 20 s, a new blast drawn without its fire);
    now the youngest are drawn first, so what a full layer drops is old smoke, and at the
    editor's fastest nothing was dropped (432 clouds at most, 195 bright).
  - **Its light is a pool made at the start, dark when unused** (`BLAST_LIGHTS`, 2: adding a
    light recompiles every material, so none is added per blast). The youngest blasts throw them,
    in their fire's colour, fading in 0.45 s. **None on a low tier** (`lowTier`): each point light
    is worked out for every pixel of every lit surface, even at intensity 0, and the glow on the
    ground stands in for it there.
  - **A rocket's is drawn as before** (the owner keeps the rockets as they were for now): a
    fireball in its weapon's `impactColor` and a core in its `shot` colour, swelling to the
    radius and fading over 0.7 s (`FIREBALL`), a pair of meshes each; no light, no trail, no
    shake. Giving it the grenade's look is the weapon check in `createExplosionView`
    (`paletteFor`) and `shaking` in `createGame`.
  - **Tested** (`explosions.test.ts`): the falloff, the sight lines through a wall and over a
    barricade, wounds and throws as much as is seen, impulses over the mass, the cap, up at the
    centre, nothing behind a block. In the step (`game.test.ts`): a grenade lying in a blast is
    pushed away in a real Rapier world and does not burst, and a light piece flies faster than a
    heavy one.

- **Grenade launcher** (`lib/grenades.ts`, `engine/grenades.ts`,
  `content/weapons/grenade-launcher.json`; built in phases from the owner's spec, all six): a
  weapon with a `grenade` (a `GrenadeTuning`) lobs grenades, which the physics engine moves (see
  The physics engine).
  - **Hold, let go, and a salvo falls on a circle** (its file's `salvo`, a `SalvoTuning`;
    `lib/salvo.ts`, pure; `GameState.salvo`). A grenade launcher without a `salvo` fires a
    grenade at the crosshair each `cooldown` while the trigger is held, as this one used to; the
    tests still play with one (`TEST_GRENADE_LAUNCHER`).
    - **Charging** (`stepSalvo`): held, the circle's middle goes from `minRange` to `maxRange`
      of her over `chargeDuration`, evenly, and stays there. Only the range is charged. It is on
      the vertical line through the crosshair (`targetAhead`), however high or low the camera
      looks, on top of what stands there, and no further than the map's edge. The crosshair gives
      it its way, not its distance. She faces it, and the weapon points up the arc to it.
    - **Let go of, everything is settled in that step**: the circle, and a point for each grenade
      (`impactPoints`: `count` of them, or the rounds left, spread evenly over `radius` as a
      sunflower's seeds are, the whole turned by a roll of the seed, so a test replays it). The
      first leaves then and the rest `interval` apart, each up its own arc from wherever her
      muzzle is by then. **The nearest goes first**: sent after a further one, it caught it up
      and the two burst 0.01 s apart.
    - **Only the player lets go** (`Trigger.released`, `lib/mouse.ts`): the button taken away
      (Escape, another window, a cancelled pointer) calls a charge off and sends nothing, and so
      do another weapon, going down, and R, which reloads. On its way out a salvo ends only with
      another weapon or going down: the trigger and R do nothing, so one is never two. After it,
      nothing charges until `cooldown` has passed from the last grenade, or the magazine is in.
    - **Its grenades do not throw one another off** (`Grenade.steady`, until one touches
      something): the blast of the first pushed the ones still flying up to 2.4 m off their
      points. Any other blast pushes them as before. Measured on a real world: each bursts within
      0.11 m of its point, 0.15 to 0.25 s after the last.
    - **What is drawn is what would be sent** (`Targeting`, worked out in the step from the very
      `lobShot` a grenade leaves on; `createTargetingView`): the arc is `arcAhead`'s, to the first
      block in its way or the ground, and only while it charges; the circle lies flat on the floor
      and on the top of each block it reaches, cut to their edges and the map's, shows faintly
      through what is in front, and stays until the last grenade has left. Its colour goes from
      the shot's `color` to its `impactColor` with the charge. One sheet of points draped over the
      blocks hung down the walls like a curtain: it is a disc a surface instead. It decides
      nothing: the physics engine flies the grenades.
    - **The low arc stays low**: near `minRange` it is almost flat, so a wall (2.6 m) close in
      front stops it, and the preview shows it stopping there. A slower shot (the weapon's
      `speed`) climbs higher, and reaches less.
    - **Online**, matches have no shooting yet. A salvo takes only the trigger and the aim ray, in
      the step, so a server running the step decides its range, points, rounds and blasts itself;
      nothing of the view goes back into the rules.
    - `contentProblems` (`salvoProblems`) refuses one on a weapon with no grenades, its nearest
      past its furthest, a circle whose far side is out of the grenades' reach, and more grenades
      than the magazine holds.
  - **Who carries one**: the player only, on key 3 (`PlayerDefinition.grenadeLauncher`), held
    where she holds her gun (`carriedGrenadeLauncher`). `contentProblems` refuses one that is no
    weapon or fires no grenades, a weapon with both a `launcher` and a `grenade`, and an enemy
    carrying one.
  - **It lands where it is aimed** (its salvo's point; without a salvo, the crosshair):
    `lobShot` sends it from her weapon's muzzle on the low arc of the two that reach that point
    at its weapon's `speed` (`lobVelocity`, under `PHYSICS.gravity` times its `gravityScale`), the
    weapon pointed up that arc (`GameState.aim`, `GRENADE.aimAlong` up it), not at the point under
    it. One out of reach goes at 45° and falls short. `inherit` adds that share of her own going
    over the floor (0: none). It fires as its magazine allows, and only once the physics engine is
    in: before, nothing fires or charges, and no cooldown nor round is spent.
  - **Its magazine** (its file's `magazine`, `lib/magazine.ts`, `GameState.magazines`; phase
    5): 6 rounds, reloaded whole in 2.5 s, with no spare rounds to run out of. A grenade spends
    a round; the last sets it reloading at once, and so does taking it up empty; R starts a
    reload while it is not full. Nothing fires while it reloads (and the weapon is aimed at
    nothing, so the reload is drawn), and full again it fires, or begins to charge, in that same
    step if the trigger is held. A trigger pressed on it empty clicks (`dryFire`). Putting it away calls a reload
    off, its rounds kept (no reload runs in her pocket), and so does going down; she comes back
    with every magazine full, as a game starts. Only her
    weapons have one: `contentProblems` refuses a magazine on a weapon an enemy carries (they
    never reload). Rockets have none.
  - **Its recoil** (its file's `recoil`, `lib/recoil.ts`; phase 5): only seen. The weapon jumps
    back 8 cm in her hands and its muzzle tips up 8° (on game time, see Weapons), the view tips
    up 1.5° (on real time, see Camera), all back in 0.25 s; her aim, and so where the next
    grenade lands, never moves, and neither does she.
  - **A grenade's life** (`Grenade.phase`): made by the shot (`created`), put into the world as
    the same step's grenades fly (`flyGrenades`: a ball, `ballOf`, with continuous collision),
    moved by it (`active`: the state keeps a plain copy of where the world left it), then burst
    or lost, taken out of the world and the state in that one step, so nothing bursts twice. It
    meets the level and the enemies, never her nor another grenade (`grenadeMembership`).
  - **When it bursts** (`detonation`, `burstsOn`): `impact`, on the first thing it touches;
    `bounce`, on an enemy it touches, bouncing off the level; `timed`, bouncing off everything;
    and any of them when its `fuse` runs out. Under `GRENADE.lost` it is lost and nothing
    bursts. A knock it does not burst on, harder than `GRENADE.knockSpeed`, is heard
    (`grenadeBounce`, as loud as `clankLoudness` says).
  - **Its blast is an explosion, as a rocket's is** (see Explosions), its radius, damage,
    push and knockback the grenade's own: 100 at its centre down to nothing at 6 m, from
    everyone in it as much as it sees of them, her too; 800 N·s pushing the pieces and the
    other grenades. It has a look of its own (phase 4, see Explosions): flash, fire, sparks,
    smoke, a shockwave out to its radius, a light, and the camera shaken (see Camera).
  - **Seen and heard**: `createGrenadeView` draws each between the world's last two steps,
    turned as the world turned it (so one rolling is seen to roll): a ball in its weapon's body
    colour, a band in its accent, a light in its shot's colour blinking quicker as its fuse runs
    out. **A launcher's grenades are copies of three instanced meshes** (phase 6: shell, band and
    light, made with room for 8 and twice that as more fly), so forty cost the draw calls one
    does: four with the shell's shadow. A mesh a grenade, as before, cost four each: 39 at once
    took the frame from 111 draw calls to 265; instanced, 120. **In flight it leaves a smoke trail** (`lib/trail.ts`): a puff every 0.4 m it is drawn
    going while faster than 5 m/s (none rolling or at rest), each growing, rising and fading
    over 0.6 s, from a pool of 96 in one draw call; a grenade gone takes its trail with it, its
    puffs fading in 0.15 s. `grenadeLaunch` is its own recording (`grenade-launcher-shot.mp3`,
    the owner's). Its blast is still the rocket's `explosion` and its bounce the pieces' clank,
    and its reload's `reload`, `reloaded` and `dryFire` are made stand-ins (see Sound): the
    owner will give recordings later. **The HUD's slot 3** (`WeaponBar`) shows its rounds left
    of those it holds (`5/6`, and a pip each, those left lit), and while it reloads, how far
    (a bar, in twentieths); `ControlsHint` says what R does, and how the salvo is fired.
  - **Many at once** (phase 6): each has its own id, is in the world exactly while it is in the
    state, bursts once, and never meets another. `game.test.ts` fires one every tenth of a
    second from a magazine of 30, set to burst on a 2.5 s fuse (some 25 in the world at once),
    and holds every step's world to the state, every blast to one grenade, and the world to the
    level's colliders and the people's at the end; `engine/grenades.test.ts` steps the game on a
    real world and holds every grenade drawn, at the end of the frame's way, to where the world
    has it, and at its start to where it had it a step before.
  - **Its numbers stay as they are** (phase 6, the owner's call): measured from her normal view,
    a grenade bursting 3.8 m ahead takes 44 of her health, 5.3 m ahead 18, 8.6 m ahead none. The
    6 m radius is kept.
  - **Tuned in the editor** (phase 5; Weapons, the grenade launcher picked): its Magazine
    (rounds, reload time), its Recoil (kick, muzzle climb, view kick, settles in), its Salvo
    (nearest, furthest, charge time, circle radius, grenades, gap) and its
    Grenades (cooldown, fuse, bounce, and the blast's five, as a launcher's rows:
    `Tuning.magazines`, `Tuning.recoils`, `Tuning.salvos`, `Tuning.grenades`). How it goes off (`detonation`)
    and the ball (radius, mass, friction, gravity, damping, drag, inherit) stay its file's.
    Export and Save to project write them back to `weapons/grenade-launcher.json`.
  - **Done when it held**. The salvo, in headless Chrome (M1 Pro, a scratch page mounting
    `GameView`, her untouchable): held, the circle went out from 9 m to 20 m, gold to orange, and
    stayed there held on; let go, the six left one after another, slot 3 counting down, and burst
    across it in turn. 1 and Escape while it charged spent no round, and a click during a salvo
    sent no other. Zoomed in on at 20 m as she walked, the circle did not flicker. Holding it cost
    one draw call more and about a millisecond of a frame, and twelve salvos in a fight left the
    scene's objects and textures as they were. The phases before it, when it fired at the
    crosshair, in a browser on the yard: 3 put it in her hands, a click lobbed a
    grenade onto the floor under the crosshair some 5 m off, seen in flight with its shadow,
    and it burst there 0.2 s later in a 6 m fireball, both sounds played; held, it fired every
    0.8 s. In tests on real worlds a lob lands within 6 cm of its point (to 20 m), one set to
    `bounce` bounces off a wall and bursts on its fuse, one set to `timed` rolls some 3 m and
    is still a second after it lands. Phase 4, in headless Chrome on the yard: a grenade left a
    faint trail in flight that faded 0.15 s after it burst; the blast flashed white and lit the
    wall behind it, its fire spread orange with sparks streaking out, its ring ran over the
    floor, and its smoke rose grey to 2 s and was gone by 2.5 s; one pool light was lit, none on
    the low tier, where the glow and the ring drew on the floor. A rocket on key 2 still burst
    as its fireball, with no light. The shake was measured as in Camera. Phase 5, in headless
    Chrome on the yard (a scratch page mounting the admin's game, her untouchable): the
    trigger held, six grenades left 0.8 s apart and slot 3 counted down from 6/6 to 0/6; the
    last set it reloading at once, with its sound, nothing left it for 2.5 s while the bar
    filled, and it was full and fired again in one step, the trigger still held. R with five
    left filled it in 2.5 s. 1 a second into a reload called it off, the rounds kept, and no
    reload ran with the gun in her hand; taken up empty, it reloaded from the start, and a
    click on it then clicked dry. Seen from her side (the drawn camera moved, in that page
    only), the weapon was let down and turned across her, her left hand back at the breech,
    half way through a reload, and on a shot it jumped back with its muzzle tipped up, then
    was where it had been aimed. The view's kick was measured as in Camera. Rounds raised to 8
    in the editor's Magazine part showed 6/8 on slot 3 at once, and R then filled it to 8/8.
    Phase 6, in headless Chrome (M1 Pro, a scratch page mounting `createGame`, her
    untouchable, 20 s with the trigger held): at the editor's fastest, 9 grenades at once, the
    frame at 129 draw calls at most (138 before), no particle dropped (100,514 before); set to
    burst on a 4 s fuse, 39 at once and 120 calls (265 before). Three minutes of it left the
    renderer's textures at 23 (86 before) and the scene's objects where they were. The
    physics debug view, on the arena: a blast drew its centre, its reach and its three rings,
    green lines to her and a red one to a soldier behind a barricade; grenades in flight drew
    their paths, velocity arrows and arcs ahead, those piled at a barricade their contacts and
    normals, over the level's colliders and the people's boxes; on the yard, seen from the
    side, one grenade's path, arrow and arc over a wall. In the workbench's Arena (a scratch
    page mounting `Workbench`), its Debug switch drew it over the game with its legend, and a
    grenade's blast its reach and rings. The admin's toolbar button at `/` was not tried in a
    browser (it needs an admin signed in): `EditableGame.test.tsx` holds it.
- **Content** (`content/`, `lib/content.ts`, `infra/content.ts`, `infra/content.schema.ts`): what
  the game is made of, as JSON files: a type of enemy a file in `content/enemies/`, a weapon a
  file in `content/weapons/`, a level a file in `content/levels/`, a prop a file in
  `content/props/`, and `player.json`, `drones.json`, `camera.json`, `sounds.json`. A definition
  holds
  everything that makes the thing itself: its label, its `model` folder, its tuning defaults,
  its hold and the weapon it carries (by id), the look of its shots, its cut face, its
  stand-in's colours, its sounds, and `notes` (the reasoning a comment would carry). Five
  rules:
  - **A definition is data.** No functions, no three.js types; a colour is a `#rrggbb` string.
    Behaviour stays code in `lib/`, with tests; a definition only gives it numbers.
  - **`lib/` names no content.** The rules get what they need as arguments (`EnemyWorld.roster`,
    `muzzleFor(feet, target, hold)`, `HearParams.sounds`); the views get the definitions
    (`createEnemyView(scene, { definitions, weapons, models })`,
    `createShotView(scene, weapon.shot)`, `createCharacterView(model, { hold, design, clips })`,
    `createSoundPlayer(target, { sounds, library })`).
  - **Kinds are code, instances are data.** The code knows what an enemy, a named sound, a
    weapon is; the files say which there are. A new way of fighting is still code.
  - **One check, three users.** The schemas (`readContent`: every file parses, ids and orders
    unique, sorted by `order`, a level, a prop or a weapon named for its id, every character
    carrying a weapon there is) and `contentProblems` (every
    sound named is a recording, chase speed under the player's, holds over a barricade and at
    the eye, grip before support, a grenade launcher hers only and firing grenades, a salvo
    within its launcher's reach and magazine, a magazine only on her weapons, the laser's hum under an enemy's shot, a level names only
    types and props there are, decor under a barricade, a camera whose normal view is between
    its tilts: `cameraProblems`) are what the tests, the import script
    and the editor call. `infra/content.test.ts` runs them over the shipped files.
  - **The editor writes what the game reads**: the same shape, the same schema, the same file
    (Export and Save to project, see Editor).

  `CONTENT` is parsed at load (a bad file stops the game, naming the file and the setting), and
  `createGame(container, { level, content = CONTENT, … })` takes it, so a test page passes its
  own. **Done when it held**: copying `soldier.json` to `brute.json` with a new `id` and
  `order` put a third type in the editor and the game, with no other file changed.

- **Levels** (`content/levels/<id>.json`, `LevelDefinition` in `lib/content.ts`,
  `levelDefinitionSchema`): a level is a file named for its `id`, with a `name` and `notes`,
  and what the rules play on (`Level`): `halfExtent` (the floor, from the middle to each edge),
  `spawn`, `blocks` (`{ kind, min, max, color, prop? }`), `enemies` (`{ patrol: [points] }`: an
  enemy on each, appearing at its first point); then `enemyTypes` (`"all"`, or the ids of the
  types it spawns) and `decor` (`{ prop, min, max }`). Three ship: `yard` (the game's,
  `GAME_LEVEL`: the level that was code, written out once and held to it by a test),
  `courtyard` (a ring of walls round a plaza, runners only) and `arena` (the workbench's,
  `ARENA_LEVEL`: the small level the workbench's arena was in code, six patrols all starting
  in front of the spawn so a fight is watched from the start, with pillars added for the
  hiding check).
  - **Asked for by id**: `createGame(container, { level })` and `GameView`'s `level` (the yard
    by default). `levelOf` finds it, or throws naming the levels there are. The roster is made
    of the types it spawns (`levelEnemies`; one that names none there are spawns them all).
  - **A block's `kind`** (`BlockKind`: wall, pillar, barricade, block) is what the checks take
    it for: a wall and a pillar hide, a barricade is shot over, a block is anything else. Cover
    takes `COVER`'s height and colour.
  - **Every level passes `validateLevel`** (`lib/levelChecks.ts`; `infra/levels.test.ts` runs it
    on every file). Six checks (`LevelCheck`), each tested on a level built to break it
    (`levelChecks.test.ts`, from `TEST_LEVEL`): `patrol` (no leg runs into a block, no point off
    the floor), `start` (enemies start clear of the player), `cover` (walls and pillars stand on
    the floor and hide a body, barricades are low enough to shoot over), `hiding` (nowhere
    further from something to hide behind than `ENEMY.farRange`, half the floor within 4, nine
    places in ten within 7: `HIDING`), `reach` (the whole floor walkable from the spawn), `room`
    (two blocks touch or leave a gap an enemy passes, and so does a block and the edge). Each
    `LevelProblem` says which blocks, patrols and places it is about, by their place in the
    file, so an editor marks it. Its messages are English, like the content checks'. It takes a
    few milliseconds (6.6 ms on the yard).
  - **A level that is a file is played as the code was**: `levels.test.ts` holds the yard to the
    level as code (`YARD_AS_CODE`, frozen in the test) and replays a fight on both, and on the
    yard with a prop on every block, step for step.
- **Props** (`content/props/<id>.json`, `assets/props/<model>.glb`, `lib/propFit.ts`,
  `engine/props.ts`; how to bring one in: `assets/props/README.md`): **a model is a skin on a
  box**. A block that names a `prop` is drawn as its model fitted to the block's box; the box is
  still what collides, hides, stops shots, the laser's beam and the camera. So a prop changes
  no fight (a test replays one with and without), and the laser does not cut props (it cuts
  enemies and pieces only).
  - **Fitted three ways** (`PropFit`, `propPlacements`, pure, tested on boxes made by hand):
    `stretch` (each axis to the box), `contain` (evenly, standing in the middle), `tile` (copies
    of a segment along the long side, each about its own proportions). Each turns the model a
    quarter when that lays its longer side along the box's; none leaves the box.
  - **Drawn instanced** (`createWorld`, `engine/world.ts`): a prop's model is loaded once
    (`loadPropShape`, from the store), its meshes merged into one part where they can be
    (`propShape`), and every box sharing it is one copy of one `InstancedMesh` a part
    (`createPropMeshes`): thirty walls, one draw call (a test counts them). Until the model is in, and without one or when it fails to load
    (a warning), the block is drawn as its coloured box.
  - **Decor** is a prop in no block (a level's `decor`): drawn, collided with by nothing, and
    kept lower than a barricade (`contentProblems`), so nothing that looks like cover lets shots
    through.
  - **Brought in** with `pnpm asset:add <file> --as <id> --kind prop [--fit …]` (stretch unless
    told): checked as a prop (`checkModel`: no rig, clips or closed mesh needed; size and
    triangles against `BUDGETS`; a hard-edged mesh's split corners are not taken for one never
    welded), shrunk with textures at 1,024 px, written to `assets/props/<id>.glb` with its
    manifest entry and `content/props/<id>.json`. Then a block names it, in the file or the
    workbench's Level tab.
  - **The wall** (`wall`, fit `tile`, on the yard's 15 walls) is made from a photo, not Meshy:
    `node scripts/make-wall.mts` takes a photo of a worn concrete slab
    (`assets-raw/worn-concrete.png`, not in git), straightens the slab's front (its corners are
    `FRONT`) into a colour, works out a normal map from its shading, and puts both on a box
    (`lib/photoBox.ts`, pure and tested; `infra/photoBox.ts` reads the photo and writes the
    .glb). The game draws 12 triangles and one material a copy; the file is 0.35 MB. One
    segment is one slab, 5.2 m long: one on each of the yard's walls, one more every 5.2 m on
    a longer one. Change it by the script's numbers, run it, and bring it in again
    (`assets/props/README.md` has the two commands). It was first made in Blender, by a Python
    script that gave the same file; nothing in it needed Blender, so it is TypeScript like
    every script. **Done when it held**: the yard's walls
    drawn as worn slabs, one a wall, the file fetched once, and the fights on the yard step for
    step as before (`infra/levels.test.ts`).

- **Tuning** (`lib/tuning.ts`): what the editor can change while the game runs, `CharacterTuning`
  (`lib/character.ts`; `stepPlayer` takes its `speed`), `DroneTuning` (`lib/drones.ts`) and
  the enemies' `EnemyTunings` (`lib/enemies.ts`): one `EnemyTuning` per type, at
  `tuning.enemies.<type>`, all with the same rows (`TUNING_FIELDS.enemies`): how often it
  spawns, `share`, its aim ahead of a moving player, `aimLead`, and its model's look:
  `height`, `runFrom`, strides, `turn`. The schema builds each type's from those rows, so a new
  type needs nothing here. The weapons' `WeaponTunings` likewise: one `WeaponTuning` per
  weapon, at `tuning.weapons.<id>` (`TUNING_FIELDS.weapons`: its shots' `speed` and
  `damage`), and the launchers' `LauncherTunings`: one per weapon with a `launcher`, at
  `tuning.launchers.<id>` (`TUNING_FIELDS.launchers`: cooldown, range, blast radius, blast
  damage, damage at the edge, blast push, knockback). So are the weapons with a `magazine`
  (`tuning.magazines.<id>`: rounds, reload), a `recoil` (`tuning.recoils.<id>`: kick, climb,
  view, settle), a `salvo` (`tuning.salvos.<id>`: nearest, furthest, charge time, radius, count,
  interval) and a `grenade` (`tuning.grenades.<id>`, `GRENADE_SETTINGS`: cooldown, fuse,
  restitution, and the blast's rows as a launcher's), each group with its rows in
  `TUNING_FIELDS` (`WEAPON_GROUPS` lists them), read setting by setting like the rest: a draft
  saved before a group was there reads its defaults. **Their defaults are content**: each
  definition's `tuning`
  (`player.json`, `drones.json`, `enemies/*.json`, `weapons/*.json`), gathered into `DEFAULT_TUNING` by
  `infra/content.ts` (`defaultTuning`). Those values live **only** there, not in
  `DRONE`/`ENEMY`, which keep what stays fixed. The step functions read them from what they
  are given (`stepDrones(drones, { …, tuning })`, `EnemyWorld.roster`), so a change applies on
  the next step. Saved before there were types
  (one type's settings right in `enemies`), they are read as the first type's
  (`parseSavedTuning`); saved before weapons were content (a type's `boltSpeed` and
  `boltDamage`), they are read as the weapon that type carries, setting by setting, and a
  weapon's own saved setting wins.
  - **To make a value tunable**: move it into the tuning interface and every definition's
    `tuning` (the schema refuses one without it), read it from
    the tuning where it is used, and add a row to `TUNING_FIELDS` (label, hint, min, max, step,
    unit). The sliders and the zod schema (`infra/tuning.schema.ts`) are both built from that
    table, and a test checks every setting has a row with its default in range.
  - Prefer state that stays right when the tuning changes under it: a drone keeps `sinceShot`
    (not a cooldown), so a new fire rate applies at once; `retuneEnemies` shifts the health of
    enemies of that type already up when its "hits to take down" changes; bolt and drone shot lifetimes are
    derived from their speed and range (`boltLifetime`, `droneShotLifetime`).
  - **Drone count**: there are four routes; drone `id` flies `routeOf(id)`, and drones sharing a
    route are spread evenly round it (`resizeDrones`, which also adds new ones over the player's
    head). A test checks that up to 12 never touch.
- **Editor** (`studio/components/EditorSidebar.tsx`): a sidebar on the right with the game's
  settings, one section per `TuningGroup` (character, drones, enemies), **for the admin only**:
  it is the studio's (see "The studio"), put beside the game by `EditableGame`. Its button
  (`EditorButton`), in the game's toolbar at the top centre (`GameToolbar`), opens and closes it
  (it starts closed); other players see just the toolbar's Menu button.
  - **Sections one after another** in one scroll (no tabs: they took the narrow sidebar's
    width), each a `region` named by its heading, whose header stays in view (`sticky`) while
    its settings scroll under it. Headers are `bg-muted`, lighter than the sidebar so sections
    stand apart, and opaque, so nothing scrolling under them shows through.
  - **Reset buttons**: every setting has one at the right of its row (`TuningPanel`), and every
    section one in its header (all its settings). Each says what it resets in its tooltip and is
    disabled, and greyed, while there is nothing to reset.
  - **Resizable like an editor's panel**: `ResizeHandle` is its left edge (a focusable window
    splitter, `role="separator"`): drag it, or ← / → in `EDITOR_WIDTH.step`s, double-click for
    the initial width. Widths are clamped by `clampEditorWidth` (`studio/lib/editorWidth.ts`:
    limits, and `gameRoom` left for the game); CSS also caps it at `100vw - 320px` for a window
    shrunk later. `EditableGame` holds the width and keeps it in localStorage (`editor-width`,
    `studio/infra/editorWidth.storage.ts`), like the tuning.
  - **Beside the game, not over it**: `GameView` is a row, the game area (`flex-1`) and what its
    tools put beside it (`GameTools.aside`: the sidebar), so the canvas narrows (its
    `ResizeObserver` follows) and the camera's "middle of the game area" stays the middle of what
    is visible.
  - It is a react-hook-form form checked by `tuningSchema`, but it never submits: every valid
    change becomes `EditableGame`'s tuning as the slider moves, which `GameView` hands to
    `Game.setTuning`, so you watch the change happen. The game keeps running while you edit.
    `GameView` starts each game with the latest tuning it is given, so Restart, Play again and
    reopening the sidebar all start with it.
  - **What ships is the project's files, not the editor's settings.** The settings are a draft,
    kept in the admin's browser (see Saved tuning); what differs from the files is shown, and
    taken to them, at the top of the sidebar (`ContentActions`):
    - a line says which files differ (`contentChanges(CONTENT, tunedContent(CONTENT, tuning))`),
      and each section that differs is marked **Changed** in its header. Every reset goes back
      to the project's values (`DEFAULT_TUNING` is the files), so a reset clears its mark;
    - **Export** copies the changed definitions as one JSON text, by file
      (`{ "enemies/runner.json": { … } }`, `exportChanges`). It works anywhere, the deployed
      site included: paste each into its file;
    - **Save to project**, only under `pnpm dev` (`GameView` passes `onSave` behind
      `import.meta.env.DEV`), sends them all in one `POST /__content` to the dev server's
      `contentSave` plugin (`config/vite/contentSave.ts`, `apply: 'serve'`). Everything it
      decides is `contentWrites` (`studio/infra/contentWrite.ts`, pure, tested): every definition
      checked by its kind's schema, a path only inside `content/` (an enemy or a level by its
      file's name, lowercase letters, digits and dashes; a level's `id` must be that name), all
      written or none. The text keeps the file's key order, tidies a slider's float noise and
      is laid out as oxfmt lays it out (`stableJson`), so moving one slider and saving shows
      one changed number in one file in `git diff`, a file saved unchanged is written back
      byte for byte, and a new one passes `pnpm fmt:check`. Then the draft is thrown away
      (`discard`: `clearTuning`, and the admin's account's copy with a `DELETE`, at once), and
      Vite reloads the page on the changed file, with the new values as the project's. A
      reload that cuts the `DELETE` off sends it again as the page goes (see Saved tuning).
    - The build has no trace of it: the plugin is not in it, and `scripts/check-build.mts`
      (run by `pnpm build`) fails if `/__content` is in any built file. The button's label is
      left in the bundle, never rendered without `onSave`.
  - **A new group of settings is a new section**: a group in `Tuning` with its `TUNING_FIELDS`
    rows (see Tuning), and a `GroupSection` in the sidebar (title, line, icon).
  - **One Enemies section for every type** (`EnemiesSection`), however many there are: a
    "Type of enemy" picker (`Select`, each option with the share of enemies that spawn as it,
    `spawnPercents`), then the picked type's line ("50% of enemies spawn as Type 2"), model
    and sliders. The header's reset puts back every type; the one beside the picker, the
    picked type only (sounds included). Never a section per type: that grows with every type
    added.
  - **Its Sounds subsection** (`EnemySoundsPanel`, after the sliders) edits the picked type's
    `enemySounds` (see Sound): a sound picker for each animation (None, or any file in
    `SOUND_FILES`, with a play button to hear it and a volume once one is given), then the
    behaviour sounds as cards (sound, When, an Every range slider with two thumbs, Volume,
    Remove), added with "Add a sound" up to the limit (`useFieldArray`).
  - **One Weapons section for every weapon** (`WeaponsSection`), after the enemies, as theirs:
    a "Weapon" picker, a line saying who carries it ("Carried by you and Runner."), and its
    sliders (`TUNING_FIELDS.weapons`: how fast its shots fly, what they take off the player).
    Its reset puts back the picked weapon; the header's, every weapon. Under its sliders, a
    part for each of the weapon's other groups it has (`WEAPON_GROUPS`, `TuningPanel group=…`):
    Magazine, Recoil, Rockets (a launcher), Salvo and Grenades (a grenade launcher), put back by the
    same resets. "Carried by" counts her launcher and grenade launcher as hers (`carriersOf`).
    A weapon tuned is a `weapons/<id>.json` changed, in Export and Save to project.
  - **The Character and Enemies sections show their model** (`ModelNote` → `ModelPreview`,
    when there is a `player/model.glb` / `enemy-type-<n>/model.glb`; the note under it says
    where the model is and where its animations go):
    `studio/engine/modelPreview.ts` (loaded with `import()`, like the game) draws it in a WebGL
    context of its own, through the same `loadModel` / `fitModel` as the game and from its
    store (`EditorSidebar`'s `assets`: what the game has is not fetched again), turned by the
    section's "Turn the model" setting. It turns by itself until dragged (`OrbitControls`, no zoom or pan,
    so the wheel still scrolls the sidebar), and the Animation list plays any clip of the
    model's file and of every file in its `animations/`, each called by its file's name
    (`clipLabel` names them). It draws only while on screen (`IntersectionObserver`), and
    `dispose()` releases it all, the GL context included, when the sidebar closes.
- **Saved tuning**: the editor's settings are the admin's **draft**: they survive a reload in
  localStorage (`game-tuning`, `studio/infra/tuning.storage.ts`) and are never shipped (see
  Editor: Export and Save to project take them to the files; saving clears the draft).
  `AdminGame` passes them to `EditableGame` as `savedTuning` (`useStartingTuning`), and every
  change is saved as it is applied (`saveTuning`, a cheap synchronous write, through
  `EditableGame`'s `draft`). They are read with `parseSavedTuning`, **setting by setting**: a missing,
  out-of-range or unknown value falls back to its default alone, so old saved settings still
  work after a setting is added or its range changes, and garbage gives the defaults. What the
  API answers is read the same way (`readSavedTuning`).
  - **With an API, the draft follows the admin**: the API's `workbench` module keeps one per
    admin account (`GET`, `PUT` and `DELETE /v1/workbench/tuning-draft`, admins only: a player
    gets a 403, and their page never calls it), as an opaque JSON object the API never reads.
    `studio/infra/tuningDraftRepository.ts` is the one place that calls it, each call with that
    admin's own token (`idTokenOf`). `useTuningDraftOwner` says whose: signed in, an API, an
    admin by the account's role, not being deleted. With no API (the deployed site, until
    Phase 6) the draft is in localStorage alone, as before.
  - **Read as the admin's game opens.** `useStartingTuning` (`tuningDraftQueryOptions`) reads
    the account's copy and settles it with this browser's (`settleDraft`, `studio/lib/tuningDraft.ts`,
    pure), writing what it decides into localStorage before the game starts; `AdminGame` holds
    the admin's game (a spinner) until then, so it starts once. The read first waits for any send
    still on its way, so it never answers with the copy from before it, and each try gives up
    after `DRAFT_READ_WAIT` (4 s; one more try, none for a 4xx). A read that fails starts the
    game from this browser's draft, its mark untouched. It is not kept (`gcTime` 0): the next
    game opened reads it again, which is how a change made on another browser shows here.
  - **Who wins: no clocks compared.** A mark beside the draft (`game-tuning-sync`,
    `DraftMark`: the admin's uid, a state, and `base`, the account copy's `updated_at` when this
    browser last heard) says how it stands:
    - _no mark_: never synced (from before the API). It goes up to an account with none; an
      account's copy replaces it.
    - _synced_: the account's copy wins; an account with none means it was thrown away elsewhere
      (Save to project on another browser), and it is dropped here too.
    - _unsent_ (changed, or thrown away, and not taken yet): it goes up, over the account's copy.
    - _closing_: sent with `keepalive` as the page closed, answer unheard. The read tells: the
      account's copy is this one (it arrived: synced); the account's is as `base` says (it did
      not: it goes up); else the account's was saved since, elsewhere, and wins.
    - A mark naming **another admin** means this browser holds nothing of this one's: it is
      replaced, never sent up as theirs.
  - **Every change is marked first** (`saveTuning` and `clearTuning` write the mark, then the
    draft): as the owner's, unsent; with no owner (no API), a mark already there becomes unsent,
    so an account's copy never replaces a change made without the API.
  - **Saves** (`useTuningDraftSaver`, held by `AdminGame` and handed to `EditableGame` as `draft`): a `PUT`
    of the whole draft once the changes stop (`DRAFT_SAVE_DELAY`, 1 s), or a `DELETE` at once
    for Save to project. One at a time, in order (`useSaveTuningDraft`'s mutation `scope`), each
    sending what this browser holds when its turn comes (the latest only), nothing if it is
    synced, and abandoned (`wasAbandoned`, nothing said) once the draft is another admin's or
    they signed out. An answer marks it synced only if the draft is still what was sent
    (`markAnswered`). A draft still unsent once the read has settled is sent at once; leaving
    the game sends a change still waiting.
  - **Closing the page** (`pagehide`, or the page hidden) with a change not sent: it goes at once
    with `fetch(…, { keepalive: true })` (`sendTuningDraftOnClose`, called synchronously, with
    a token held from before: a closing page cannot wait for Firebase; `sendBeacon` cannot send
    one), marked `closing`. A hidden page that hears the answer marks it as any send's; one that
    hears it failed marks it unsent and sends it as it comes back. An unloading page is told its
    request was called off though it goes on, so its mark stays `closing`.
  - **The editor says how it goes** (`DraftStatus`, under Export and Save to project): saving,
    saved to your account, or not saved yet (kept in this browser, sent with the next change).
    Nothing with no API.
  - Known limit: a second browser left open on the game keeps the copy it read until its game
    is opened again, and its next change sends that whole copy, over one made since on another.
- **Pause menu** (`components/PauseMenu.tsx`): Escape opens it (it lets go of the mouse, and
  letting go opens it; on a game whose mouse is already free, Escape itself does), and so does
  the toolbar's Menu button, and `Game.setPaused(true)` freezes everything: no time passes, so
  cooldowns, timers and bolts in flight all wait. **It covers the game, not the page**: it is
  drawn in the game's area, not as a modal dialog, so with the mouse free the header (the
  workbench, the account menu) and the editor stay usable. Resume carries on and takes the
  mouse again (`Game.play()`, from its click or Enter, which it starts on), and so does a click
  on the game around it: its dimmed backdrop lets the click through to the game, which locks
  the pointer, and the page closes the menu on the lock. Escape does nothing in it (it cannot
  take the mouse back). Restart starts a new game; Exit disposes it and shows a "Play again"
  screen, with the player's best once the API has answered (see Runs).
- **Engine → React**: the `Game` handle (`setTuning()`, `setPaused()`, `play()`, `played()` (what
  the game has come to, for its run), `dispose()`; for the
  workbench's Arena, `setTimeScale()`, `stepOnce()`, `setEnemyMode()`, `setUntouchable()`,
  `respawnEnemies()`, and `CreateGameParams.enemyMode` and `untouchable`; for its Camera tab,
  `setCamera()` and `lookFrom()`; for the physics debug view, `setOverlay()`) plus the
  `GameEvents` callbacks passed to `createGame` (`onEnemiesDown(total)` feeds the Scoreboard,
  `onPlayerHealth(health)` the HealthBar and DamageFlash via `lib/hud.ts`, `onLoading(progress)`
  the LoadingBar, `onPointerLock(locked)` Click to play and the pause on letting go,
  `onWeapon(weapon)` the WeaponBar: a `WeaponHud`, when the weapon in her hand, the reload or
  a magazine (rounds, of how many, and its reload, in twentieths) changes, `sameWeaponHud`).
  When the
  HUD needs more
  game state, add a callback there; React never touches three.js objects. The score and health
  come from the step's events (`enemiesDown`, `health`), which `createGame` hands to these
  callbacks: what React sees did not change shape when the step became `stepGame`.
  - **What the game reports never goes into `GameView`'s state.** Each report goes into a
    `createLatest` store (`src/lib/createLatest.ts`) that `GameView` holds, and only the
    component that shows it reads it (`useLatest`, `src/hooks/useLatest.ts`): `PlayerHud`, the
    final score, and the studio's `StatsReadout` (its store is `EditableGame`'s). Health is
    reported on every point, a dozen times a second while it comes back. In `GameView`'s state,
    each report drew the whole view again, the editor with it, and a model preview given a new
    object restarted on every hit.
  - **The editor is shielded from play**: `EditorSidebar` is `memo`ized, and every prop
    `EditableGame` gives it is stable (`useCallback`, module constants; its default models are
    found once, `PLAYER_MODEL`, `ENEMY_MODELS`, never in a default parameter, which is a new
    object each render). A new prop made in render undoes this. What `GameView` changes in
    itself (the mouse taken, the menu) never draws it again either: the sidebar is an element
    `EditableGame` made, the same one each time `GameView` draws. `EditableGame.test.tsx` counts
    the editor's draws through hits, healing, a robot down and the mouse taken and let go of, and
    fails on one.
- **The admin's performance readout** (`studio/components/StatsReadout.tsx`, top right, put over the game by `EditableGame`): frame time over
  the last second (average and worst), the loop's own work in it, steps per frame, draw calls,
  triangles, geometries and textures (`renderer.info`), pieces alive and the triangles they hold,
  the laser's last cut, the rays of its costliest step since the last report, and model bytes
  fetched. `GameEvents.onStats` reports it every `STATS.every` seconds (`lib/stats.ts`);
  `GameView` passes on its `onStats`, which only `EditableGame` gives, and without it the loop measures nothing: the laser's
  port is timed (`meterLaser`) only then. It goes through a
  `createLatest` store (`src/lib/createLatest.ts`, read with `useSyncExternalStore`), not
  `GameView`'s state, so the page, editor included, is not drawn again twice a second.
- **Online matches** (`/play`, `routes/play.tsx`; the plan and its decisions are the API repo's
  `docs/engineering/two-player-online-multiplayer.md`): two signed-in players in a room on a
  game server (see "The game server"), each drawn from the server's states. Running it on one
  machine is README.md's "Playing online on this machine".
  - **The entry**: "Play online", in the header beside Home, on every page, signed in or out,
    whenever the build has an API (`API_CONFIG.ok`; without one, `/play` sends to `/`). Signed
    out, the page asks for a sign-in (`SignedInOnly`). Nothing asks the API whether online play
    is on: a ticket is asked for only on Create or Join, and a `503` says it is not switched on
    yet.
  - **The lobby** (`Lobby`): Create a room (on `yard`), or a code to Join, put in capitals and
    checked for its shape before it is sent (`typedRoomCode`). `?room=` opens a room's link at
    once; once welcomed, the address names the room (`replace`), and back in the lobby it does
    not.
  - **The connection** (`infra/playConnection.ts`) asks the API for a ticket, opens the socket
    the ticket names, sends `hello` and pings every 2 s once seated. What a close means is
    `lib/onlineClient/session.ts`'s, by the reason the server gave: a drop returns to the seat
    with the resume token (0.5 s, doubling to 8 s, a quarter either way) while the seat's 30 s
    last, then joins once more with a new ticket, then says "Lost the connection" (Rejoin, Back
    to the lobby). Ten seconds with no state count as a drop, and a second shows the readout's
    "No word from the server…". `replaced`, `1012` (the server restarted), a version that
    differs and the rest end the match with their own line and what can be done
    (`offersOf`). It sends `leave` on `pagehide`, so a reload joins again at a spawn.
  - **The view** (`engine/createOnlineGame.ts`, loaded with `import()` on the first `welcome`,
    so the lobby never loads three.js) runs no rules: it sends her keys and angles each step
    (`inputFor`, every angle wrapped to within a turn, since the server refuses one past it),
    and draws each seat a little in the past from the interpolation buffer. Each `welcome`
    starts a new buffer and a new view clock, so a return never slides from where she was.
    Nothing pauses: the menu (Escape, or letting go of the mouse) and a hidden tab send one
    still input, and the match goes on.
  - **What the players see** (`OnlineMatch`): the room's code, Copy link and the seats; a status
    line (connecting, reconnecting, "… joined", "… is reconnecting", "… is back", "… left");
    name tags over the others' heads, the account's handle or "Player N"; the round trip in a
    corner (`NetReadout`), and for the admin the buffer's depth, states a second, KB/s received
    and frames it could not read.
  - **The two versions** a `hello` carries come from `PLAY_VERSIONS` (`infra/playVersions.ts`):
    `vite.config.mts` works them out with `config/vite/playVersions.ts`, as the server's build
    does, and writes them in as `__PLAY_VERSIONS__` (`playVersions.test.ts` checks them against
    the files). Worked out once, when the config loads: after a change to the rules or the
    content, restart the dev server and build the game server again, or the page says "A new
    version of the game is out".

## The game server (`server/`)

Two players' matches run on a **game server**: a Node program built from this repo, which the site
never imports and which imports nothing of the site's. The plan behind it, and what each limit
rests on, is the API repo's `docs/engineering/two-player-online-multiplayer.md`. The API gives a
signed-in player a ticket for one room on one server (`infra/playTickets.ts`); the page opens a
socket to that server and sends the ticket in its `hello`.

- **What it shares with the site is the rules**: `lib/online/` (the protocol, the room and its
  step, the spawns, the room codes, the versions) and the content (`infra/content.ts`). Nothing of
  the engine, React, three.js or the browser. `server/imports.test.ts` holds the line: `server/`
  imports values only from `node:*`, `ws`, zod, its own files, the server's files of
  `lib/online/` (`isServerEntry`) and the content, and every file of `lib/` the server runs is
  one the `rules` hash covers (`rulesFiles`). So a change to the rules the server runs is a new
  version, and an old page and a new server refuse each other (`version_mismatch`) rather than
  play by two sets of rules.
- **Its files**: `main.ts` (reads the settings, starts, stops on SIGTERM), `config.ts` (the
  settings, checked: `readConfig`), `server.ts` (`createPlayServer`: the sockets, the checks,
  the rooms, the one tick loop for all of them, the limits, the health route, the logs),
  `tickets.ts` (`checkTicket`, HS256 with `node:crypto`), `rates.ts` (flooding, joins per
  address, late ticks and shedding, as pure functions), `loop.ts` (`startTickLoop`: 60 ticks a
  second on `performance.now`, catching up at most 5 and dropping the rest), `setups.ts` (each
  level's spawns and speed), `log.ts` (one JSON object a line), `client.ts` and `clientMain.ts`
  (the scripted client), `vite.config.mts`, `Dockerfile`, `compose.yml`, `.env.example`, and
  `ticket-example.json`, a byte-for-byte copy of the API's `crates/play/ticket-example.json`:
  the API's test makes that token, and `tickets.test.ts` takes it.
- **Its build** (`pnpm server:build`): two Vite SSR builds of `server/vite.config.mts` (the
  server, then `--mode client`), with `@` aliased to `src` and `ssr.noExternal: true`, so ws and
  zod go into the one file, which runs with no `node_modules`. It writes the `rules` and
  `content` hashes in as `__PLAY_VERSIONS__`, worked out by `config/vite/playVersions.ts`, which
  loads `versions.ts` and the content with Vite's `runnerImport` and the alias: no config loader
  of Vite 8 resolves `@/` in a config's own imports. The site's `vite.config.mts` writes the same
  two into its bundle, from the same function (see "Online matches").
- **Its settings**, from the environment (blank is unset; `readConfig` names every problem and
  never shows the secret): `PLAY_TICKET_SECRET` (the API's, 32 bytes at least),
  `PLAY_SERVER_ID` (the id the API's `PLAY_SERVER_ID` names), `PLAY_SERVER_CHARACTER` (the
  character its room codes start with, `isServerCharacter`), `PLAY_ALLOWED_ORIGINS` (the pages
  that may open a socket, comma-separated, as a browser sends them; a socket with no `Origin` is
  let in), `PORT` (4002), `PLAY_MAX_ROOMS` (`ROOM_LIMIT` in `config.ts`, half the load test's
  ceiling, unless set) and `CLIENT_IP_HEADER` (as the API's: `X-Real-IP` behind nginx). Locally
  they come from `server/.env` (`--env-file-if-exists`), which git ignores; only
  `server/.env.example` is committed.
- **It logs one JSON object a line** (`open`, `seated`, `room-made`, `close` with its code and
  reason, `load` once a minute, …), never a ticket, a resume token, the secret or an address.
  `GET /health` on the same port says its load: rooms, sockets, whether it takes new rooms, its
  ticks, late ticks, states and bytes sent, its loop's delay, its garbage collection and its
  memory.
- **Its tests** run in Node, not jsdom (`// @vitest-environment node` at the top of each), with
  real sockets on a port the system picks: `server.test.ts` plays every rule end to end (seats,
  resume, every close code, the limits, a room whose step throws, stopping), and
  `bundle.test.ts` builds both bundles into a temp folder and runs them as `node` would.
- **Locally**: README.md's "Playing online on this machine": the API with
  `PLAY_URL=ws://localhost:4002/play` and the same secret and id, `server/.env` from
  `server/.env.example`, `pnpm server:build`, `pnpm server:start` and `pnpm dev:local`.
  `pnpm server:client` tries the server alone, with no API and no browser.
- **Its container** is `server/Dockerfile` (`node:26-slim` and the one file) and
  `server/compose.yml`: 128 MB with no swap, Node's heap 64 MB, port 4002 on loopback, nginx in
  front. Deploying it is the plan's Phase 5.

## The workbench (`src/modules/studio/`, `/workbench`)

The admin's page for bringing content in, beside the game: a model from Meshy is checked,
fitted and watched in a fight, the camera set up, a level drawn and played, and the laser's
cuts timed on the device, without a line of code. **For the admin only**, as the editor is
(`WorkbenchPage`: `useAdminStatus`, a spinner while it is pending; anyone else gets a line saying
so, and a sign-in button when signed out); the header links to it for the admin. The route is
`src/routes/workbench.tsx` (`ssr: false`). **Save to project only under `pnpm dev`**, as in the
editor.

- **Its own copy of the definitions** (`Workbench`'s `content`), starting as the project's files
  (`CONTENT`), not the editor's draft, which it leaves alone. What it changes shows in the header
  (`ContentActions`: which files differ, Export, Save to project), and is lost on reload.
- **One tab at a time is mounted** (Base UI's tabs unmount the others), so one WebGL context is
  alive; the tabs share one `createAssetStore`, so a file is fetched once across them.
- **Assets** (`AssetsTab`, `lib/assets.ts`): every manifest entry, with its kind, size,
  triangles and its errors and warnings, from `checkModel` over the entry's `inspection` (see
  The manifest) with the clips its definition names now (or `mapClips` for a model nobody uses
  yet, as the intake does). Picking one shows its model (`ModelPreview`), its facts and clips,
  and every check. A bar on top: the first download, the characters from the manifest and the
  sounds measured through the store, against `BUDGETS.content` (the total `pnpm assets` gives).
- **Fit** (`FitTab`, `FitPreview`, `lib/fit.ts`, `infra/fit.schema.ts`): the character as the
  game draws it (`createFitPreview`: `loadModel`, `fitModel` with the definition's clips,
  `closeHands`, `createAnimator`, `createArmament`, moved by `stepPlayer` on an open floor drawn
  under it), standing, walking, running, backing up, jumping or going down; the weapon lowered,
  ready or aimed at a target to drag (`DragControls`), **the weapon's three points marked** on
  it (`Armament.points()`, in `POINT_MARKS`' colours, seen through the hands, with a legend:
  grip, support, muzzle). Its form is react-hook-form over
  `fitSchemaFor(kind, { clips, weapons })`, sliders (`SettingSlider`) from the game's own rows
  (`fitFields`: the look from `TUNING_FIELDS`, `HOLD_FIELDS`, `WEAPON_FIELDS`), and a picker per
  slot of `CLIP_FILES` from the model's clips (a slot with a file in `animations/` says the file
  wins). **Its Weapon group is the weapon the character carries**: a "Carries" picker (the
  definition's one line, `weapon`), and that weapon's bulk and three points, which go into the
  weapon's own definition (`fitWeapon`, `withWeapon`); picking another brings its numbers in
  at once (`weaponChoiceOf`, one `setValue`), and a weapon others carry says so ("Carried by
  Soldier and Runner: a change here changes it for each."). **The player's launcher has a hold
  of its own** (its Launcher hold group: `launcherHold`, `HOLD_FIELDS`' rows, reset to the
  project's), and the preview's "In her hands" picks her weapon or her launcher. A change is
  seen on the weapon it is about (`shownBy`, pure): moving the launcher's hold puts it in her
  hands, and her hold, her weapon or its points put her weapon back. A launcher never moved off
  her hold stays without a place of its own, as it was. An enemy has no hold height (it is its
  eye, `contentProblems` says so), no launcher, and walks back at its walk's stride. Every valid
  change becomes the definition (`fitDefinition`: what the form does not hold is kept) and is shown
  at once; `contentProblems` and `clipProblems` over the workbench's definitions are listed above
  the form. A test holds what the form gives to the definitions' own schemas (the weapon's too), at
  both ends of every row. Each slider resets itself (a weapon's to the project's of that weapon);
  **Reset all**, beside the character picker (which stays in view while the sliders scroll), puts
  the whole character back as the project's files have it, and the weapons it carries and carried
  (`sameData`: disabled while nothing differs), by giving the workbench the project's definitions
  and starting the form again.
- **Camera** (`CameraTab`, `lib/camera.ts`): every setting of the camera (`CameraSettings`, see
  Camera) as a slider from its row (`CAMERA_FIELDS`), in five parts (`CAMERA_GROUPS`: the view,
  the mouse, how it follows, the drones, the shake: lob a grenade with 3 to feel it), beside
  **the real `createGame`** on the game's level (`GAME_LEVEL`, with the workbench's
  definitions and their tuning, drones flying), where the enemies only patrol and nothing hurts
  the player: a quiet place to walk, run, jump and look round. Its form is react-hook-form
  over the file's own schema (`cameraSettingsSchema`: numbers in, the same numbers out, so
  there is no second schema to disagree). Every valid change goes to the game running
  (`Game.setCamera`, never a new game) and into the workbench's definitions (`withCamera`:
  `camera.json` differs, in the header).
  - **A change is shown** (`shownView`, pure): moving a limit puts the camera at it (the tilt
    looking as far up or down as the mouse may), the normal view's own distance and tilt show
    the normal view, and what is seen from anywhere (the height it looks at, how far over her
    shoulder, the field of view, how fast the mouse turns it, how it follows, the drones' fade)
    leaves it where it is. It stays there while the sliders are used: the mouse is free then,
    and only a locked mouse tilts it (the tab does not lock it when it opens, for that reason;
    letting go of it pauses nothing). **Normal view** puts it back where a game starts.
  - **Nothing covers the character**: over the game there is only the crosshair and a small
    Click to play button while the mouse is free, not the game's list of controls
    (`ControlsHint`), which would lie over the lower half of the view, where she stands.
  - **What the rows cannot see is listed** (`cameraProblems`, as Fit lists its checks), and
    the game goes on with it: a drone with nothing to fade through is there or is not.
  - Each slider resets to the project's value; **Reset all** puts the whole camera back
    (`sameData`: disabled while nothing differs) and starts the form again. Escape on the game,
    with the mouse free, pauses it.
  - **The Arena plays with the workbench's camera too** (`arenaContent` keeps it), so a camera
    being fitted is the one a fight is then watched with.
- **Level** (`LevelTab`, `LevelMap`, `lib/levelEditor.ts`, `infra/level.schema.ts`): a level
  of the workbench's definitions from above, as an SVG (`LevelMap`, `role="application"`):
  drag a block to move it, its side handles to resize it, the spawn to move it, all snapped to
  `SNAP` (half a metre) and kept on the floor; the arrow keys move what is picked (Shift: four
  snaps), Delete removes it. Add a wall, pillar, barricade or block (at the middle); draw a
  patrol (click the floor for each point, Enter finishes, Escape gives up); give a block a
  kind, a prop (from `content.props`) or, a plain block, a height; resize the floor
  (`resizeFloor` keeps the spawn on it). A drag is a draft, taken to the definitions on
  release, so the checks run once a change, not once a pointer move. **Problems** are
  `validateLevel` over the level as drawn (`useDeferredValue`), listed with their check, and
  marked on the map: their blocks and patrols in red, their places as dots (each once); picking
  one shows only its marks. **New level** asks for a file name (`newLevelSchemaFor`: not taken)
  and a name. **Play here** opens the Arena on the level as drawn, an enemy on each patrol (the
  workbench's definitions, unsaved, are what it plays). Saving and Export are the header's, as
  for anything else: `contentChanges` lists a level drawn or changed (`levels/<id>.json`).
  Every edit is a pure function of the level (`moveBlock`, `resizeBlock`, `addBlock`,
  `restyleBlock`, `addPatrol`…), tested; the forms are react-hook-form over the schemas in
  `infra/level.schema.ts`, held to `levelDefinitionSchema` at both ends of every row. It does
  not edit `enemyTypes` or decor (the file does).
- **Arena** (`ArenaTab`, `lib/arena.ts`, `infra/arena.schema.ts`): the real `createGame` on a
  level of the workbench's definitions (`ARENA_LEVEL` unless another is picked, or the one
  Play here gave), with `arenaContent(content, { type, level, count })` (a roster of one: every
  enemy is that type, on the first `count` of the level's patrols, `arenaCount`) and
  `arenaTuning` (drones off unless switched on). The level, the type, how many and the seed
  start a new game (the seed only when asked: Restart, Enter,
  New); what the enemies do, the player untouchable, the drones and the speed (1, ½, ¼, ⅒) go
  to the game running through the handle. Pause, then One step (or Escape on the game). **The
  seed is short** (`MIN_SEED` to `MAX_SEED`, 1 to 999; every arena opens on 1, New picks
  another): it is what the game's chance is rolled from (`chance`, a hash, so 1 and 2 roll as
  differently as any two numbers), which decides only which type each enemy comes back as and
  when it makes its now-and-then sounds. With one type in the arena, only the sounds. Its HUD
  goes through `createLatest` stores, as the game's. Its Debug part has the **Physics debug**
  switch (`ArenaForm.debug`, off as it opens): on, every game it starts is drawn over (see The
  physics debug view), its legend at the top right.
- **Cuts** (`CutsTab`, `benchInPage` in `engine/cutBenchPage.ts`): Run the bench cuts the
  soldier (`BENCH_BODY`) from the workbench's store as `pnpm bench:cuts` does, with a turn for
  the page between cuts, and shows the report: the script's lines, in English like the checks'.
  Open on a phone, it times the phone. The heap is not measured in a browser. Its engine is
  loaded on the first run. On a narrow screen the tabs scroll sideways.
- **Done when it held**: in a browser, the player's hold was moved with a slider and the header
  said `player.json` differed; the runner was watched at a quarter speed walking up, winding up
  and firing, cut in two by the laser, and shot down, its fall stepped through a step at a time.
  Levels: a pillar of the yard was dragged across the map, the header said `levels/yard.json`
  differed and the problems it made were listed and marked; Play here opened the arena on it
  as drawn. A new level was drawn (a wall, a pillar, a patrol), saved to the project through the
  dev server's route (the file passed `oxfmt --check`, and the level tests refused it for its
  problems, as they should), picked again and played. The camera: its distance moved with a
  slider drew the game from further off at once, the header said `camera.json` differed, the
  cursor's tilts each took the camera to the limit being moved, a drone hidden from further
  off than it fades from was listed as not right, Reset all put it all back, and the Arena
  opened next played with the camera as fitted. A real wheel turned a long way each way over
  the focused game left the view exactly as it was, and the page where it was. The locked
  pointer, in headless Chrome: Click to play locked it, the mouse turned and tilted the camera
  over her shoulder, looking down she faced the floor under the crosshair, real clicks in the
  Arena fired at what it was on, and letting go brought Click to play back with nothing paused.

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
- **Rule tests never read the shipped tuning.** They take their numbers from `TEST_TUNING`
  (`lib/fixtures.ts`): the game's tuning as it was, frozen. The editor exists to change the
  shipped defaults, and a test about how enemies take cover must not fail because the game was
  retuned. Only tests about the defaults themselves (the schema, saved settings, the editor)
  read `DEFAULT_TUNING`, and they read it rather than repeat its numbers. The lib functions take
  their tuning as an argument with no default, so a test cannot fall back on the shipped one
  unseen. Change a fixture only to change what a test exercises, never to follow the game.
- **Nor the shipped content.** Rule and view tests take `TEST_ROSTER` (the two types as the rules
  see them), `everyKind(tuning)` (every type tuned alike, and armed alike: the first kind's
  weapon unless given one), `TEST_CONTENT` (definitions, with
  `TEST_BRUTE`, a third type made only of fixture data, to show a new type needs no table, and
  carrying `TEST_CANNON`, a weapon made only of fixture data), the weapons `TEST_RIFLE`,
  `TEST_LIGHT_RIFLE` and `TEST_GUN`, `TEST_HOLD`, `TEST_PLAYER_HOLD`, `TEST_SOUNDS`,
  `TEST_WIELDERS` (each character's `carriedBy`: hold and design; `launcher`, hers on key 2, on
  her shoulder),
  `TEST_LEVEL` (a small level that passes every check, to break one at a time), `TEST_PROP`,
  `TEST_MISSILE` (a rod for the cuttables' tests), `TEST_LAUNCHER` (a launcher, hers in
  `TEST_CONTENT`) with `TEST_ROCKETS` (its rockets as tuned), and `TEST_GRENADE_LAUNCHER` (hers
  on key 3) with `TEST_GRENADES` (its grenades), `TEST_MAGAZINE` and `TEST_RECOIL` (its
  magazine, of 3 rounds, and its recoil), and `TEST_SALVO_LAUNCHER`, the same with a salvo
  (`TEST_SALVO`). The step's tests play on them
  with `createBoxLaserPort` (`lib/testLaserPort.ts`) for the laser, and the grenades' on a real
  Rapier world (`createPhysicsWorld`, Rapier's WASM running in Node). Tests of the
  editor, the schema and saved settings read the shipped definitions (`CONTENT`) and
  `DEFAULT_TUNING`, ids and labels included, rather than repeat them; they still pass with a
  third file in `content/enemies/`.
- **Budgets** (`lib/budgets.ts`): every model's size, triangles and texture side, and all of
  `assets/` together (what a new player downloads besides the code). `infra/assetFacts.test.ts`
  reads the files on disk and fails on any budget gone over; `pnpm assets` prints the same
  report with every file's cost. A file over budget is shrunk (`pnpm characters`), or the budget
  is changed on purpose, in that file. A model may be 3.5 MB (the largest, shrunk and
  quantized, is 2.88 MB); a prop or a weapon 0.5 MB, 5,000 triangles and a 1,024 px texture;
  `assets/` is about 8.7 MB of 12. `PIECE_BUDGET` is what the pieces of cuts may cost a frame
  (see Laser).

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
- `i18n-text`: adding or changing visible text: a key in all three locale files, `t()`, plural
  forms, keys in tables, what is not translated, the Spanish and Russian voice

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

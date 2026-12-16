# The videogame API, settings and runs

Moved word for word from [CLAUDE.md](../CLAUDE.md), which keeps the rules most tasks need.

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

# Commands, in full

Moved word for word from [CLAUDE.md](../CLAUDE.md), which keeps the rules most tasks need.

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
  `/__content` route (the editor's Save to project) is anywhere in `dist/client`, or if
  three.js's new renderer is in a chunk the page asks for by itself or that comes with the
  engine (it says which chunk holds it, and its size gzipped: see
  [docs/game/content.md](game/content.md)'s "Which renderer draws is a choice")
- **Deploying is a push to `main`**: it runs the game server's workflow
  (`.github/workflows/play.yml`), which deploys the server to the droplet only when the server's
  bundle, `Dockerfile` or `compose.yml` changed (see "The game server"), then has the `videogame`
  app on AWS Amplify Hosting build the site from the same commit (`amplify.yml`), served at
  https://main.d24byiwzgxjifk.amplifyapp.com. The site comes after the server, and not at all when
  the server's deploy fails, once that job can sign in to AWS and Amplify's auto-build is off for
  `main`; until then Amplify also builds every push itself. There is no deploy script. See
  "Hosting"
- `pnpm lint` / `pnpm lint:fix` — lint with **oxlint** (Rust-based; config in `.oxlintrc.json`, not ESLint)
- `pnpm fmt` / `pnpm fmt:check` — format with **oxfmt** (Rust-based; config in `.oxfmtrc.json`, not Prettier)
- `pnpm test:unit` — run Vitest (watch mode by default)
  - single run (CI-style): `pnpm test:unit run`
  - single file: `pnpm test:unit run src/path/to/file.test.tsx`
  - by test name: `pnpm test:unit run -t "test name"`
- `pnpm asset:add <download.glb> --as <id> --kind character|enemy|prop|weapon|surface` — bring a model
  from Meshy into the game in one command (`scripts/add-asset.mts`): checks it, shrinks it (a
  map of its suit's lights, its emissive map, made a grey mask of 512 px at most), writes
  `assets/characters/<id>/model.glb`, its manifest entry and its definitions' `clips` (every
  character or type of enemy drawn with that folder; a new one, from the first one's numbers,
  gets a definition: `content/characters/<id>.json` or `content/enemies/<id>.json`). A prop (`--fit stretch|contain|tile`) goes to
  `assets/props/<id>.glb` with a definition in `content/props/`; a weapon, laid along its
  barrel first, to `assets/weapons/<id>.glb`, its definition in `content/weapons/` given the
  model (a new one from what every weapon has of the first: its look, points, shots, cut face,
  tuning and fire, none of its parts). A surface's maps (`--tile <metres>`, 2 unless told;
  `--tinted`) go to `assets/surfaces/<id>.glb`, held to a prop's budgets, with a definition in
  `content/surfaces/`. A file whose maps would take more video memory than its kind may is
  refused, as one too large to download is. `--dry` writes nothing; see "The
  character's model", "Props", "Weapons" and "Surfaces".
- `node scripts/make-surface.mts <photo> <out.glb>` — a surface's maps from a photo: the
  largest square in its middle made to repeat, its light evened out, a normal map worked out
  from its shading (`lib/photoTile.ts`). `--corners x,y x,y x,y x,y --aspect <n>` straightens
  a flat face seen at an angle first; `--seamless` leaves a picture that already repeats as it
  is; `--side`, `--margin`, `--even`, `--strength` and `--roughness` are its numbers. Then
  `pnpm asset:add … --kind surface` brings the file in (`assets/surfaces/README.md`).
- `pnpm characters` — make the characters' files small enough to ship
  (`scripts/pack-characters.mts`), and write `assets/manifest.json` again from them and the
  props: run it after adding an animation from Meshy, or changing a file in
  `assets/characters/` or `assets/props/` by hand (see "The character's model"). A test fails
  while an animation's file still has a mesh in it, and while the manifest no longer says what
  the files are.
- `pnpm assets` — what each file in `src/modules/game/assets/` costs (size, triangles, texture
  size, and the video memory its maps and mesh take on the graphics card) against its budget,
  then `assets/` against the download's and the models of the heaviest game against the
  game's video memory (`scripts/report-assets.mts`, see Testing). Exits with 1 over budget.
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
  joins by its code, both walk at random, a line a second (`--url`, `--seconds`, `--origin`).
  `node dist/play/client.mjs slow` is two players, one of whom stops reading her socket
  (`--after`, 10 s) and goes on sending, a line on each change of her seat, until she is closed
  or `--seconds` (600) pass: what closes a player who stops reading
- `pnpm server:load` — the load test (`scripts/play-load.mts`, Docker): the server's image in a
  container the droplet's size, rooms of two filled step by step until ticks run late or memory
  nears its cap; a JSON line a step. `--steps 1 --hold 1800` is the long run (`--every 60`
  adds a line a minute). `--droplet <ssh host> --url wss://…/play` runs it against the server
  running there instead, through nginx (`--origin`, `--address-header`, at most 150 rooms), with
  the server's `PLAY_TICKET_SECRET` and `PLAY_SERVER_ID` in the environment: the cgroup read
  over SSH and the health through a tunnel. `.github/workflows/play-runs.yml` runs it (see "The
  game server"). Its players walk and fire everything; `--stall 8` has one of each room stop
  reading for 8 s. `--memory 384m` tries another cap; `.github/workflows/play-container.yml`
  runs it in a container on a GitHub runner, on amd64
- `pnpm server:lag` — a slow network in front of the game server (`scripts/play-lag.mts`): a
  relay on 4002 that passes each connection on to the server on 4012 (`PORT=4012 pnpm
server:start`), holding the bytes each way and letting them go in order, as TCP does. 150 ms
  of round trip by default; `--profile phone` is 106 to 139 ms with rough patches of 204 to
  742 ms; `--delay`, `--jitter`, `--seed`, `--listen`, `--to`; `--stall <ms> --stall-every <s>`
  lets nothing through for that long every so often, then everything at once (the inputs going
  up, or with `--stall-way both` the states too; see README.md's "A slow network")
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
- **CI** (`.github/workflows/ci.yml`, its job `check`) runs typecheck, lint, `fmt:check` and the
  tests on every pull request, and on `main` after each merge. A pull request's run checks its
  merge with `main` as `main` stood at its last push, and a newer push cancels it. The run on
  `main` checks the commit the merge made, and is never cancelled. A branch with no pull request
  runs nothing: the hook covers it.
  - **Not `pnpm check`**: the job runs those four one by one. It leaves out `api:types:check`,
    which reads the API's specs, from a private repository the runner cannot check out. The
    pre-push hook still runs it. Lint's warnings pass, as they do here.
  - **The runner's CPU decides most of its time.** A public repository's runner has 4 vCPUs, so
    Vitest runs 3 workers, and the whole suite takes from about 100 s to 165 s, by the CPU model
    the job draws. The job's first step, Runner, names it. Each test's time and outcome is kept
    for a week, as the artifact `test-times-<attempt>` (Vitest's JSON report), so a test that
    ran near its limit, or failed, is read against the CPU it ran on. Running the job again
    deletes the earlier attempt's: download it first to keep it.
  - **What a failed check stops** is a setting of the repository, not of this file: a ruleset on
    `main` that requires `check` keeps a pull request from merging until it passes.
  - **The game server's workflows are apart from it.** `play.yml` runs the same four again before
    it deploys a new build (not for settings only), so a deploy proves its own build.
    `play-runs.yml` and `play-container.yml` run only by hand.
  - **Every action is pinned** to a full commit, with its release in a comment beside it.
    Dependabot (`.github/dependabot.yml`) proposes newer releases once a month, a week after they
    come out, in one pull request that this job checks like any other. `play.yml`'s image actions
    run only when the server changes, so a new release of one first runs at the next merge that
    changes it.
- **So a push needs the API too**: `../videogame-api`, on a branch whose specs match the committed
  types, and the registry (or pnpm's cache) for `pnpm dlx openapi-typescript`.

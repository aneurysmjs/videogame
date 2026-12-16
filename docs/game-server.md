# The game server (`server/`)

Moved word for word from [CLAUDE.md](../CLAUDE.md), which keeps the rules most tasks need.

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
  two into its bundle, from the same function (see [online-matches.md](online-matches.md)).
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
- **Locally**: [README.md](../README.md)'s "Playing online on this machine": the API with
  `PLAY_URL=ws://localhost:4002/play` and the same secret and id, `server/.env` from
  `server/.env.example`, `pnpm server:build`, `pnpm server:start` and `pnpm dev:local`.
  `pnpm server:client` tries the server alone, with no API and no browser.
- **Its container** is `server/Dockerfile` (`node:26-slim` and the one file) and
  `server/compose.yml`: 128 MB with no swap, Node's heap 64 MB, port 4002 on loopback, nginx in
  front. Deploying it is the plan's Phase 5.

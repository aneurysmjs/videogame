# The game server (`server/`)

Moved word for word from [CLAUDE.md](../CLAUDE.md), which keeps the rules most tasks need.

Two players' matches run on a **game server**: a Node program built from this repo, which the site
never imports and which imports nothing of the site's. The plan behind it, and what each limit
rests on, is the API repo's `docs/engineering/two-player-online-multiplayer.md`. The API gives a
signed-in player a ticket for one room on one server (`infra/playTickets.ts`); the page opens a
socket to that server and sends the ticket in its `hello`.

- **What it runs is the match single-player runs**: `stepMatch` (`lib/match.ts`), for a room's two
  seats at once: movement, weapons, health, drones, and what flies, with the physics engine
  (Rapier, `engine/physicsWorld.ts`), one small world a seat (`worlds.ts`). Nothing one player
  fires touches the other. What everyone has goes to every page in each state, and the match's
  events with it, once for all. A free seat is stepped as a stand-in nobody is sent.
- **What it shares with the site is the rules**: `lib/online/` (the protocol, the room and its
  step, where it puts players, where it looks back to, the room codes, the versions), the match they step, `engine/physicsWorld.ts`
  and the content (`infra/content.ts`). Nothing else of the engine, nor React, three.js or the
  browser. `server/imports.test.ts` holds the line: `server/` imports values only from `node:*`,
  `ws`, zod, its own files, the server's files of `lib/online/` (`isServerEntry`), the physics
  world and the content, and every file the server runs is one the `rules` hash covers
  (`rulesFiles`), which takes Rapier's version from the lockfile too. So a change to the rules the
  server runs is a new version, and an old page and a new server refuse each other (`version_mismatch`) rather than
  play by two sets of rules.
- **Its files**: `main.ts` (reads the settings, starts, stops on SIGTERM), `config.ts` (the
  settings, checked: `readConfig`), `server.ts` (`createPlayServer`: the sockets, the checks,
  the rooms, the one tick loop for all of them, the limits, the health route, the logs),
  `tickets.ts` (`checkTicket`, HS256 with `node:crypto`), `rates.ts` (as pure functions:
  flooding, a token bucket of 120 messages a second with 600 saved, so the backlog of a stall of
  about 10 s is no flood; joins per address; late ticks and shedding; the reports a connection
  may send, a bucket too),
  `arrivals.ts` (`inputArrived`: how each input's arrival compares with when its page sent it),
  `figures.ts` (what the log says of a seat: its round trips, its inputs' arrivals and its page's
  reports, added up for a report, a minute and a stay), `looks.ts` (how far back a seat's inputs
  asked to look, for the same log), `loop.ts` (`startTickLoop`: 60 ticks a
  second on `performance.now`, catching up at most 5 and dropping the rest), `setups.ts` (what
  a room is played on, for each level), `worlds.ts` (a room's physics worlds: in WebAssembly's
  memory, which nothing frees but the server), `warm.ts` (the rules played by bots before it
  listens, below), `bots.ts` (players at random, for that and for the scripted client), `log.ts` (one JSON object a line), `client.ts` and `clientMain.ts`
  (the scripted client: `try`, `load` and `slow`), `vite.config.mts`, `Dockerfile`,
  `compose.yml`, `nginx-play.sh` (nginx's `/play` on the droplet, below), `.env.example`, and
  `ticket-example.json`, a byte-for-byte copy of the API's `crates/play/ticket-example.json`:
  the API's test makes that token, and `tickets.test.ts` takes it.
- **Each seat's inputs wait in a queue** (`lib/online/inputQueue.ts`), one used a tick. Its
  cushion, the inputs it holds to absorb uneven arrivals, is each seat's own: 2 (33 ms), one
  more for each run of ticks that found nothing waiting, up to 6 (100 ms), and one less after
  each 10 s with none. A tick that finds nothing waiting does not step her at all: she waits
  for her own inputs, up to two seconds (120 ticks), and only past that stands still. Stepped
  with anything else, her last input again or none, she would go where her page never put her,
  and her page would pull her back, metres at a corner, a ledge or a jump. Each tick she waited
  is owed: as her inputs come, they are played out two a tick, for as many ticks as she waited,
  so she takes the path her inputs make, a little late, and from the moment they stopped she
  never goes further than her speed allows. What she is owed lasts until the queue has been
  back to its cushion for half a second, since a stall's backlog can come in parts, a round
  trip apart; what is left then is banked, six ticks at most, and paid instead of a drop. Over
  the cushion for half a second, it drops the oldest, one a tick, once nothing is banked; it
  holds two seconds at most (120), past the live matches' longest stall (1.8 s). The plan's
  decisions 44 to 46 and 63.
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
  let in), `PORT` (4002), `PLAY_MAX_ROOMS` (`ROOM_LIMIT` in `config.ts` unless set: what the load
  test found the droplet holds) and `CLIENT_IP_HEADER` (as the API's: `X-Real-IP` behind nginx). Locally
  they come from `server/.env` (`--env-file-if-exists`), which git ignores; only
  `server/.env.example` is committed.
- **It warms up before it listens** (`warm.ts`): 7,200 ticks of matches between bots that fire
  everything there is to carry, about half a second on a recent Mac. Code run for the first time is
  compiled as it runs: a match's first tick took half a second, and the compiling takes far more
  memory for a moment than playing does. So both are over before anyone plays, and a server whose
  memory is too low for it never listens: the deploy's smoke test fails, not a match. The log's
  `warmed` line says the ticks, the time and the memory after it.
- **What a page sends is never trusted.** An aim that is not finite is refused with its message;
  its direction is made one metre long as it is read (`lib/online/playerInput.ts`); the rate of
  fire, the magazine and the reach are the step's. A loadout she may not play becomes her
  character's own, and `welcome` says so (`loadoutRefused`). A player with a number that breaks is
  put back in the match as one who comes back is, with a fresh weapon and an empty physics world.
  The line her shots are aimed along starts at most 8 m from her eyes (`AIM_REACH`): from further it
  is pulled in, by the same code on her page. The moment she says she saw is held within bounds.
- **Players start, and come back, apart** (`lib/online/spawns.ts`): at a place on a grid of 2 m,
  clear of blocks, out of the sight of every living opponent (from her eyes, and from her camera at
  its usual tilt, turned to the place) and at least three quarters of the level's half width from
  her. With none such, the furthest hidden one; with none hidden, the furthest. Which one is rolled
  from the room's code, the order she joined in and how many times she came back, so a room played
  again is the same. Two back in the same tick: whoever joined first is placed first, never by seat.
  Nobody is placed away from an empty seat's stand-in.
- **It works out what each player saw** (`lib/online/lookBack.ts`). The room keeps where each player
  was, and whether she was up, for the last 32 ticks (emptied when she comes back, when her seat is
  taken and when her numbers break). Each input says which moment its page was drawing (`seen`), and
  the room works out the others' boxes at it, with the function that draws them on the page
  (`lib/online/slide.ts`). `seen` is held to 30 ticks back (500 ms) at most, never past the last tick
  stepped and never before the last one used; an input outside is played all the same. It is logged
  and hurts nobody yet.
- **It logs one JSON object a line**, never a ticket, a resume token, the secret, an account, a
  handle or an address: what each line says, and how to read it, is "Its log", below.
  `GET /health` on the same port says its load: rooms, sockets, whether it takes new rooms, its
  ticks, late ticks, states and bytes sent, the reports taken, dropped and refused, its loop's
  delay, its garbage collection and its memory.
- **Its tests** run in Node, not jsdom (`// @vitest-environment node` at the top of each), with
  real sockets on a port the system picks: `server.test.ts` plays every rule end to end (seats,
  resume, every close code, the limits, a room whose step throws, stopping, the reports and each
  seat's end line), and
  `bundle.test.ts` builds both bundles into a temp folder and runs them as `node` would.
  `server.test.ts`'s timers are real, and on a starved CPU they fire late, so it asserts what holds
  however late they fire: a burst of inputs that lands late leaves her waiting, and only the ticks
  she waited are made up. Its servers shed no load, since late ticks would refuse a Create, but in
  the one test that sheds on purpose.
- **Locally**: [README.md](../README.md)'s "Playing online on this machine": the API with
  `PLAY_URL=ws://localhost:4002/play` and the same secret and id, `server/.env` from
  `server/.env.example`, `pnpm server:build`, `pnpm server:start` and `pnpm dev:local`.
  `pnpm server:client` tries the server alone, with no API and no browser.
- **Its container** is `server/Dockerfile` (`node:26-slim` and the one file) and
  `server/compose.yml`: 256 MB with no swap (`PLAY_MEMORY` sets another), Node's heap 64 MB, port 4002
  on loopback, nginx in front, its log in the system's journal. Node runs with `--liftoff-only`:
  V8's second compiler, making the physics engine's WebAssembly faster, takes over 100 MB for a
  moment, and the cap would have to hold it for good. It runs on the droplet: "Deploying", below.

## Its log

One JSON object a line, on stdout. Docker sends it to the droplet's journal, tagged
`videogame-play` (`compose.yml`), and not to a file of the container's: every deploy makes a new
container, and a file went with the old one, so a match before a deploy could not be read after
it. The journal keeps every container's lines, across deploys and restarts, on disk, the oldest
dropped first once it holds a tenth of the disk (journald's own limit, shared with the system's
logs).

- **Reading it**, over SSH: `docker logs --since <UTC time> videogame-play-play-1` reads the
  running container's lines, as before. Every container's, across deploys:
  `journalctl -t videogame-play -o cat --since '<UTC time>'`, one JSON line each, for `jq`. A
  line past 16 KB (a `load` line with more than about a dozen rooms in it) Docker keeps in
  pieces: `docker logs` joins them again, `journalctl` prints each on a line of its own. That
  needs the deploy user in the `systemd-journal` group, once, by someone with sudo:
  `sudo usermod -aG systemd-journal drone`, then a new SSH login. Docker Desktop has no journal:
  on a Mac, `PLAY_LOG_DRIVER=json-file` before `docker compose -f server/compose.yml up`.
- **The lines**: `listening`; `open`, `seated`, `close` (with its code and reason) for each
  socket; `room-made`, `room-gone`, `room-failed`, `reset`; `ticket-refused`; `ticks-dropped`;
  `stopping`, `stopped`. A socket is named by a number (`conn`), a seat by its `room` and `seat`.
- **`report`**, about every 5 s for each seated page, also when it is hidden or shown (within a
  second of another, when that second is up) and as she leaves: what the page says of itself (`lib/onlineClient/report.ts`; the plan's decision 51),
  and beside it what the server measured over the same inputs. From the page: `seq` (its last
  input, so the line can be set beside the inputs), `ms` (how long it covers), `frames` and
  `frameMostMs` (the longest pause between two frames drawn while shown: some browsers still run a
  hidden tab's frames, a second apart and then twice as far each time, and those are not counted),
  `stepsLost` (steps a pause past 250 ms cost the page's clock), `hiddenMs` and `hides`, `inputs`, `moving` (those
  asking to move) and `menu` (sent with the menu open), the corrections by kind as
  `[count, largest in cm]` (`rules`, `network`) and `snaps`, `aheadMs` and `aheadMostMs`,
  `rttMs` and `rttMostMs` (the readout's round trip: the page's own `ping`, its `pong` read on
  the page's thread), and `stateGapMostMs` (the longest wait between two states). Only when there
  was one, `networkAt`: where and when the network's largest correction came, `ms` into the
  report, where she was predicted before it (`x`, `y`, `z`, to a tenth of a metre) and the
  inputs still `pending`, stepped again on top of the state (the plan's decision 61). Only
  when the player pressed G, `marks` and `markMs`: the glitches marked, and the first's time
  into the report (decision 62). From the server:
  `received` and `receivedMoving`, `sendGapMostMs` (the longest wait between two inputs as the
  page sent them, by the `at` each carries), `arrivalGapMostMs` (the same as they came),
  `upHeldMostMs` (how much longer an input took than the quickest of the last minute: the
  network holding it), and `serverRttMs` and `serverRttMostMs`, the socket's own round trip.
- **Network or page.** The server pings each socket every second (`TIMING.ping`), a ping of the
  WebSocket itself, which the browser answers in its network code, not on the page's thread:
  Chromium answered within a millisecond through a 1.5 s busy loop and a 3 s frozen page
  (measured; other browsers were not). A ping not yet answered is not sent again, so a stall is
  one long round trip. So a gap reads:
  - `arrivalGapMostMs` long, `sendGapMostMs` short, `upHeldMostMs` long: the page sent in time
    and the network held the inputs on the way up. `serverRttMostMs` is longer too, by some of
    the stall: a ping a second meets it at any point, and only what is left of it shows (about
    330 ms of an 800 ms stall in a local run, where `upHeldMostMs` said 800). A pong held past
    the next report shows in that report's line instead.
  - `sendGapMostMs` as long as `arrivalGapMostMs`: the page did not send. `frameMostMs` (and
    `stepsLost`) says it froze; `hiddenMs` says it was hidden. `serverRttMostMs` stays short.
    (The page's own `rttMostMs` is long only if one of its pings, every 2 s, fell in the
    freeze.)
  - `stateGapMostMs` long, the inputs on time: the states were held on the way down, or the page
    did not read them (its frames say which).
  - A report goes up behind the inputs it covers, so a stall that holds a report splits around
    it: the inputs before it show the arrival gap, those after it, in the next line, only how
    long they were held. Read neighbouring lines together, or the minute's `bySeat`.
  - A hidden tab's timers are held back by its browser, so its reports come late: in a live run,
    22 s apart and then about one a minute. A minute's `hiddenMs` holds only what the reports
    have said so far, and the next brings the rest. A long gap between inputs with few reports in
    it is a hidden page. Its socket still answers the server's ping.
  - The page's `at` and the server's clock are never compared: only the differences within each
    (a send gap, an arrival gap, how much longer than the least) mean anything.
- **`report-refused`**, once a connection: a report of the wrong shape (the protocol's bounds,
  `REPORT_BOUNDS`), with the names of the `fields` that broke it, never what they held. The
  report is dropped and counted, and the match goes on. The server takes about one report a
  second from a connection, three at once after a stall (`REPORTS` in `rates.ts`), and drops and
  counts the rest.
- **`load`**, once a minute: the server's totals since the last (`inputsDropped`,
  `inputsCaughtUp`, `waited`, `still`, `reports`, `reportsDropped`, `reportsRefused`, …) and
  `bySeat`, one entry for each seat with someone in it: `connected`; the queue's `dropped`,
  `caughtUp`, `waited` (ticks she waited for her inputs), `still`, `longestGapMs` (the longest run of ticks with nothing from
  that page) and `cushion`, now and at most; the round trip's `rttLeastMs`, `rttMedianMs` and
  `rttMostMs`; `upHeldMostMs` and `sendGapMostMs`; and from the page's reports, `frameMostMs`,
  `hiddenMs`, `network`, `rules`, `snaps`, `marks`, and the reports taken, dropped and refused.
  `lookBack` is how far back her inputs asked to look (`looks.ts`), from the moment her page drew to
  the tick the input was used in: `medianMs`, `p95Ms` and `mostMs`; of her `inputs`, those her page
  sent before it had drawn a state (`unseeing`), those with somebody to hit where she was looking
  back to (`withTarget`), and those held: `past` half a second, `back` before one already used,
  `ahead` of any tick there is. Inputs the server makes up for a silent page are not counted. Many
  `past` say that half a second is too little for the links people play on.
- **`seat-ended`**, as a seat is freed or its room goes: the seat's whole stay, from its first
  `welcome` to its end, across every return. `why` is `left`, `idle`, `lost` (not returned to in
  time), `replaced` (the account took a seat elsewhere), `room_closed`, `room_failed`,
  `room_empty`, `restarting` (the server stopped: a deploy), or the reason a close gave
  (`flooding`, `bad_message`). Then `seatedS`, `connections`, the queue's counts, `sinceMoveS`,
  and every figure above over the stay (`received`, `moving`, `pageInputs`, `pageMoving`, …). A
  seat closed as `idle` adds `lastTenMinutes`: what its page's reports said in the ten minutes
  before (`reports`, `inputs`, `moving`, `menu`, `hiddenMs`), so a player closed while she
  thought she was moving shows it.

## Deploying

The game server runs on the API's droplet (1 vCPU, 961 MB, no swap), beside the API's stack and
apart from it: the compose project `videogame-play` in the deploy user's `~/videogame-play/`, the
image `ghcr.io/aneurysmjs/videogame-play`, port 4002 on loopback. nginx forwards
`wss://videogame-api.jero.dev/play` to it, so players reach it on the API's domain and certificate.
Deploying one never restarts the other.

- **`.github/workflows/play.yml`** ("Game server") runs on every push to `main`, and by hand
  (`force` deploys even when nothing changed). Four jobs, the site last:
  - `build` runs `pnpm server:build` and takes the **fingerprint**: one sha256 of
    `dist/play/server.mjs`, `server/Dockerfile` and `server/compose.yml`. The bundle is the same
    bytes from the same source, so the fingerprint changes only when what the server runs does.
    First it asks GitHub for `main`'s newest commit: a run whose commit `main` has moved past
    deploys nothing and builds no site, since the newer commit's run, queued behind it, does both
    with this one's changes in them. So running an old failed run again never deploys an older
    server. `publish`, `deploy` and `site` ask again. That takes every push to `main` starting a
    run: a commit whose message holds `[skip ci]` starts none, so never merge one. Then the
    fingerprint is compared over SSH with the label
    `videogame.play.fingerprint` on the running container. Equal (a change to the site alone, most
    pushes) and the run goes on to the site, unless it was run by hand with `force`: then it
    deploys **settings only** (below). Different, it runs
    typecheck, lint, `fmt:check` and the tests: CI's checks (`ci.yml`), which ran on the pull
    request and run on `main` beside this, run again here, so a deploy proves its own build. Not
    `api:types:check`: the API's repository is private, so the runner cannot check it out, and the
    pre-push hook still runs it. The tests are the whole repo's, the site's among them, on
    GitHub's runner (4 vCPU for a public repository, so 3 workers), where a test can take two to
    four times as long as on a recent Mac. A check that fails deploys nothing and builds no site:
    both stay as they were until the run is tried again (re-run its failed jobs) or the next push
    deploys a new build. CI's run on the pull request is where such a test should fail first.
  - `publish` builds the image for `linux/amd64` from that bundle and pushes `latest` and the
    commit's short sha (`sha-` and 7 characters), labelled with the fingerprint, the commit and
    the repository. The job writes the tags and labels itself, with no call to GitHub's API, which
    once failed this step and left the site ahead of the server, when Amplify still built every
    push on its own.
  - `deploy` (the `production` environment) checks the settings (of the secret, only its length
    is printed), copies `compose.yml` and `nginx-play.sh` to `~/videogame-play/`, pulls the
    image, checks that Docker there can log to the journal (a container that runs `true` and is
    removed), starts it (`up -d --no-build`), and prunes the old one. The droplet logs in to GHCR
    with the run's own token, in a Docker config of its own (`~/videogame-play/.docker`, never
    `~/.docker`, which the API's deploy uses), and logs out after the pull. Then the smoke test:
    health on `127.0.0.1:4002` within a minute, the container's label is this build's, and it is
    published on `127.0.0.1:4002` alone.
  - `site` has Amplify build the site from the run's commit ([hosting.md](hosting.md)), once the
    droplet runs that commit's server: after `build` when nothing was deployed, after the smoke
    test when it was, and never after a failed check, push or deploy, nor for settings only. It
    signs in to AWS with GitHub's OIDC as the role `AWS_SITE_ROLE_ARN` names (below; no AWS key is
    stored), starts a `RELEASE` job of the commit on the app's `main`, and waits for it: about two
    minutes, at most 15. It fails when Amplify's job fails, or when Amplify's log shows it checked
    out another commit; run again, it builds the site again. Without `AWS_SITE_ROLE_ARN` it says
    so and stops, and Amplify's auto-build builds `main` instead. With auto-build off, the site
    is out only when the run gets this far, so it hangs on what the site never needed before:
    GitHub's runner, the install, `pnpm server:build`, GitHub's answer on `main`'s newest commit,
    and SSH to the droplet. When one fails, run the failed jobs again; to build the site by hand,
    `aws amplify start-job --app-id d24byiwzgxjifk --branch-name main --job-type RELEASE`; and
    the way back is Amplify's auto-build on again ([hosting.md](hosting.md)).

  **Settings only**: the server reads its settings when it starts, and a push deploys only when
  the build changed. So a changed variable or secret (`PLAY_MAX_ROOMS` or `PLAY_MEMORY`, say) reaches it when the
  workflow is run by hand with `force` (Actions → Game server → Run workflow). When the droplet
  runs this build already, that run skips the checks and `publish`, and `deploy` starts the image
  the droplet holds again, with no pull, after checking it carries this build's label. It needs
  neither Docker Hub nor the tests then, so neither can hold back a setting.

  A deploy restarts the server, so it ends every match in progress: both players are told
  ("The game server restarted, and the room went with it."). One deploy or run at a time
  (`play-droplet`). Without `DROPLET_IP` the workflow builds, says it deploys nothing, and goes on
  to the site.

  The site and the server still differ for a while at each deploy, the other way from when the
  site came first: from the server's restart until Amplify publishes, about two minutes, an open
  page of the old site that starts a match is refused with `version_mismatch` ("A new version of
  the game is out. Reload the page to play…", which goes on to say to wait two minutes if it comes
  again), and a reload helps once the site is out. A deploy that fails before it starts
  the new container leaves both as they were. One whose smoke test fails has already stopped the old
  server: nobody plays online until the next deploy, of a fix, a revert, or a setting (`PLAY_MEMORY`).

- **What it needs**, in the repository's settings (Settings → Secrets and variables → Actions),
  never in a file:

  | Name                    | Kind               | Value                                                                                                                                       |
  | ----------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
  | `DROPLET_IP`            | secret             | The droplet's address. A secret here, a variable in the API's repository: this one is public, its logs too, and a secret is masked in them. |
  | `DROPLET_SSH_KEY`       | secret             | The deploy user's private key, the API's. Set it from the file: `gh secret set DROPLET_SSH_KEY < ~/.ssh/<deploy-key>`.                      |
  | `PLAY_TICKET_SECRET`    | secret             | The same text as the API's `PLAY_TICKET_SECRET`: at least 32 bytes (`openssl rand -base64 48`).                                             |
  | `DROPLET_USER`          | variable           | `drone`                                                                                                                                     |
  | `PLAY_SERVER_ID`        | variable           | `nyc1`: the API's `PLAY_SERVER_ID`.                                                                                                         |
  | `PLAY_SERVER_CHARACTER` | variable           | `N`                                                                                                                                         |
  | `PLAY_ALLOWED_ORIGINS`  | variable           | `https://videogame.jero.dev,https://www.videogame.jero.dev`                                                                                 |
  | `PLAY_MAX_ROOMS`        | variable, optional | The room limit, when it is not the build's `ROOM_LIMIT`.                                                                                    |
  | `PLAY_MEMORY`           | variable, optional | The container's memory, when it is not `compose.yml`'s 256 MB: megabytes, written `384m`.                                                   |
  | `AWS_SITE_ROLE_ARN`     | variable           | The ARN of the AWS role the site's job signs in as (below). A variable: the ARN alone grants nothing.                                       |

- **The site's AWS role**, created once in IAM (Amplify's app is in us-east-1):
  - GitHub as an identity provider of the account: `https://token.actions.githubusercontent.com`,
    audience `sts.amazonaws.com`.
  - A role that trusts it for this repository's `main` alone. This repository's tokens carry
    GitHub's immutable subject, with its owner's and its own ids
    (`gh api repos/aneurysmjs/videogame/actions/oidc/customization/sub`). Not the `production`
    environment's subject: that environment takes any branch, so a branch's job could name it.

    ```json
    {
      "Version": "2012-10-17",
      "Statement": [
        {
          "Effect": "Allow",
          "Principal": {
            "Federated": "arn:aws:iam::<account>:oidc-provider/token.actions.githubusercontent.com"
          },
          "Action": "sts:AssumeRoleWithWebIdentity",
          "Condition": {
            "StringEquals": {
              "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
              "token.actions.githubusercontent.com:sub": "repo:aneurysmjs@4050205/videogame@1490232747:ref:refs/heads/main"
            }
          }
        }
      ]
    }
    ```

  - Its one permission: to start and read the jobs of the app's `main`.

    ```json
    {
      "Version": "2012-10-17",
      "Statement": [
        {
          "Effect": "Allow",
          "Action": ["amplify:StartJob", "amplify:GetJob"],
          "Resource": "arn:aws:amplify:us-east-1:<account>:apps/d24byiwzgxjifk/branches/main/jobs/*"
        }
      ]
    }
    ```

- **Switching it on** goes in this order, each step checked before the next. First, the settings
  above, then a merge to `main` (or the workflow by hand): the server starts on loopback, and
  nothing reaches it yet. Second, nginx, once, on the droplet:
  `sudo bash ~/videogame-play/nginx-play.sh`. Third, the API's three settings, all three or
  none: `PLAY_TICKET_SECRET` (a secret, the same text), `PLAY_URL`
  (`wss://videogame-api.jero.dev/play`) and `PLAY_SERVER_ID` (`nyc1`). Until the API has them, it
  gives no tickets, and nobody plays online. The site's build comes apart from these: the role and
  `AWS_SITE_ROLE_ARN`, then a merge, whose `site` job builds the site while Amplify's auto-build
  builds it too; once that job has passed, Amplify's auto-build off for `main`
  ([hosting.md](hosting.md)).
- **`server/nginx-play.sh`** adds `location = /play` to the API's site
  (`/etc/nginx/sites-available/videogame-api`), beside its `location /`. Run it as root.
  `--dry-run` shows the change and makes none. Before it changes anything, it checks:
  - nginx's config passes `nginx -t`;
  - the game server answers on `127.0.0.1:4002`, and its health gives its room limit;
  - nginx has the connections: a socket through nginx is two, so each worker needs
    2 × (2 × rooms + 50) + 64. It reads `worker_connections` and the workers' open-file limit
    from nginx. With the droplet's one worker and 768 connections, 75 rooms need 464;
  - the site is enabled, with one TLS server block for `videogame-api.jero.dev` and one
    `location /` to `127.0.0.1:4001`, certbot's lines beside them, and no `/play` anywhere else.

  It also prints the certificate's expiry and certbot's renewal settings. Then it backs the file
  up to `/var/backups/videogame-play/` and writes the block. If `nginx -t` fails, it puts the copy
  back. Otherwise it reloads nginx, which keeps open sockets: matches go on. Last, it checks
  through nginx: 101 for a socket to `/play`, and 200 for the API's health. A second run finds
  its block and changes nothing. A `/play` block it did not write stops it. It prints the command
  that undoes it: the backup copied back, `nginx -t` and a reload.

- **On the droplet**, over SSH: `curl -s 127.0.0.1:4002/health | jq`, and its log ("Its log",
  above).

## The load test in a container

`pnpm server:load` runs the load test against the server's own image, in a container on your
machine. On an Apple machine that is arm64, and V8 compiles other code there than on the droplet, so
neither its memory nor its ticks are the droplet's.

`.github/workflows/play-container.yml` runs the same on a GitHub runner, by hand only. A runner is
amd64, so it reads what a build will hold in memory before the build is deployed: run it from a pull
request's branch, with the `memory` the branch sets. Its ticks are not the droplet's, whose one core
is shared. It touches nothing deployed, reads no secret and ends no match. What it read is kept as
its artifact (`play-container-<run id>`).

## Runs against the droplet

`.github/workflows/play-runs.yml` runs by hand only, from a GitHub runner, through nginx as a
player's socket comes. `what` picks the run:

- **`load`** is the plan's brief load test: rooms of two whose players walk and fire, at 1, 2, 3,
  4 and 6 rooms, five minutes each, about half an hour in all, stopping at the first that fails.
  Each room sends about 0.5 MB a second. Never above 150: 300 sockets are 600 of the 768
  connections nginx has.
- **`long`** is one room of two for 3 h 55 m, under a room's four-hour life. It reads memory and
  late ticks each minute (`--every 60`), and the cgroup each second.
- **`slow`** (`client.mjs slow`) is two players, one of whom stops reading her socket after
  10 s and goes on sending, for at most ten minutes. It prints a line on each change of her
  seat, as the other player sees it, and every ten seconds, then the server's `close` lines. It
  shows what closes her: the server's `too_slow`, or nginx's `send_timeout`.

Each run ends every match in progress, so it runs at an agreed time, with nobody playing, and
never beside a deploy or another run. The clients sign their own tickets with the server's
secret, which stays in GitHub's secrets: no API and no account. Each run first checks that the
droplet runs this commit's build: a server built from other rules would refuse every client
(`version_mismatch`).

`load` and `long` restart the server first, with Node's pages dropped, so its memory counts
Node's own program, as the plan's numbers do. `load` also adds two settings of its own, in
`compose.runs.yml` beside the compose file: `CLIENT_IP_HEADER=X-Load-Address` and
`PLAY_MAX_ROOMS=200`. nginx writes `X-Real-IP`, so every client on the runner would be one
address, and the server takes 4 sockets and 30 joins a minute from one address. nginx passes
`X-Load-Address` on as it is, and the clients give each pair an address of its own. While it
runs, anyone could name any address. The last step always puts the deploy's settings back,
whether the run passed, failed or was cancelled: it removes `compose.runs.yml`, starts the
server again, and checks its health. What the run read is kept as its artifact
(`play-<what>-<run id>`).

From a machine with SSH to the droplet, the same runs are `pnpm server:load --droplet <host>` and
`node dist/play/client.mjs slow` (see [commands.md](commands.md)), with `PLAY_TICKET_SECRET` and
`PLAY_SERVER_ID` in the environment.

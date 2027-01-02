# Online matches (`/play`)

The page's side of a match online, `routes/play.tsx`. The plan and its decisions are the API repo's
`docs/engineering/two-player-online-multiplayer.md`. Two signed-in players are in a room on a game
server (see [game-server.md](game-server.md)), which steps the whole match. Each page draws the
server's states: her own movement and weapon predicted from them, and everything else a little in
the past: the others, their weapons, and what of hers only the server knows. Running it on one machine is
[README.md](../README.md)'s "Playing online on this machine", with a slow network added or not.

- **The entry**: "Play online", in the header beside Home, on every page, signed in or out,
  whenever the build has an API (`API_CONFIG.ok`; without one, `/play` sends to `/`). Signed
  out, the page asks for a sign-in (`SignedInOnly`). Nothing asks the API whether online play
  is on: a ticket is asked for only on Create or Join, and a `503` says it is not switched on
  yet.
- **The lobby** (`Lobby`): Create a room (on `yard`), or a code to Join, put in capitals and
  checked for its shape before it is sent (`typedRoomCode`). `?room=` opens a room's link at
  once; once welcomed, the address names the room (`replace`), and back in the lobby it does
  not. "Your loadout" says what she will play with, the last pick single-player keeps, and
  "Change loadout" opens its screen ([loadout.md](loadout.md)). A link joins with it as it is.
- **The connection** (`infra/playConnection.ts`) asks the API for a ticket, opens the socket
  the ticket names, sends `hello` (protocol version 5, with her loadout) and pings every 2 s once seated. What a close means is
  `lib/onlineClient/session.ts`'s, by the reason the server gave: a drop returns to the seat
  with the resume token (0.5 s, doubling to 8 s, a quarter either way) while the seat's 30 s
  last, then joins once more with a new ticket, then says "Lost the connection" (Rejoin, Back
  to the lobby). Ten seconds with no state count as a drop, and a second shows the readout's
  "No word from the server…". `replaced`, `1012` (the server restarted), a version that
  differs and the rest end the match with their own line and what can be done
  (`offersOf`). It sends `leave` on `pagehide`, so a reload joins again at a new place.
- **The view** (`engine/createOnlineGame.ts`, loaded with `import()` on the first `welcome`,
  so the lobby never loads three.js) is the engine single-player is played in
  (`engine/matchEngine.ts`), its match the server's (`engine/remoteSource.ts`), with a name tag
  over each of the others (`engine/nameTags.ts`). Of the match's step it runs her own part alone
  (`lib/step/parts/her.ts` and `laser.ts`); the room's set-up, which her rolls need, is a file of its
  own (`lib/online/roomSetup.ts`), so the room and the whole match's step are not loaded. Nor is what
  only single-player needs: the physics engine, and what the engine has for the enemies, the
  laser's cuts and the lights shots throw. It sends her keys, her trigger and her aim each step
  (`inputFor`, every angle wrapped to within a turn, since the server refuses one past it), and with
  them the moment of the match the frame before it drew (`seen`, a tick to two decimals,
  `seenMoment`; `null` before the first state): the server works out from it where the others were on
  her screen ([game-server.md](game-server.md)).
- **The camera faces the level's middle** as she starts and each time she comes back, since the
  server may put her anywhere on it (`lookIn`, `engine/remoteSource.ts`). Its tilt stays, and so
  does all of it when she returns to a seat she still has.
- **The match it draws** is made of two things (`lib/onlineClient/remoteFrame.ts`): the setup, which
  the page works out from the room's code (its rolls come from it), the level and every seat's
  loadout, with the server's own `matchSetupOf` (`lib/online/roomSetup.ts`), and the states. A
  test holds the frame made so equal to the server's own match, with no WebGL and no network.
  A roster with another loadout in a seat makes the setup, and that seat's views, again. All but
  her own part is drawn at one moment, a little in the past. An event (a shot, a burst, a step) is
  played once, as its moment is drawn; those a drop or a long pause skipped are never played.
- **Her weapon answers at once**, whatever the round trip: it is drawn and heard from her
  prediction. Her seat's frame (`SeatFrame`) has her guns' shots and tracers, her magazine, heat and
  switch, her salvo's circle, her beam, her aim and her charges as her last input left them, between
  her own last two steps (its `alpha` and `owed`). Her HUD (`PlayerHud`, single-player's without the
  enemies), her scope and the view's kick follow. Some of hers only the server knows, and is drawn
  where the states have it:
  - **her rockets and grenades in flight**, which the server's physics engine flies. Their launch is
    seen and heard at once (the flash, the sound, the round, the backblast behind the tube), and the
    rocket itself shows a round trip and the buffer's wait later, where the server has it by then;
  - **her blasts**, and whom they throw. A charge she sets off is off her count at once, and stays
    drawn on its wall until the server's blast;
  - **her health**, going down and coming back (the newest state's), and **her drones**, which have
    their own moment in her frame (`dronesAt`).
- **What her input caused is played once** (`lib/onlineClient/playedAhead.ts`), as the input is first
  stepped, never as a state has it stepped again. Her page keeps a note of each event with its input,
  and as a state comes, drops the server's word of it: the same event within 15 inputs of the last
  one the state used; a charge going on or arming, by its place, within 90, since it arms on the
  server's clock. What she did not play is played late, as the others' events are: a shot of hers
  the server alone fired. Her laser's loops are her prediction's alone.
- **A shot the server did not fire** is gone at the next state, with its tracer, and its round is
  back. Its flash, its sound and its kick were played, and are not taken back. It happens when she
  fires in the moment before her page hears that she is down.
- **How inputs go and states come**: the connection's
  `send` gives back each input as the server will read it, from the text it sent. The others
  are drawn a little in the past from the interpolation buffer. Each `welcome` starts a new
  buffer and a new view clock, so a return never slides from where she was. Nothing pauses:
  while the menu is open (Escape, or letting go of the mouse) a still input goes each step,
  a hidden tab sends one and then none, and the match goes on. It is drawn by today's
  `WebGLRenderer`: `OnlineMatch` takes a `renderer` (`lib/renderer.ts`) which the page never
  gives, so three.js's new one is never fetched here. A view that cannot be drawn (what draws
  it did not start, or lost its device: `onFailure`) is disposed and the page says so, as when
  the engine's code never came.
- **Her own character is predicted** (`lib/onlineClient/prediction.ts`): each input she sends
  steps her at once, with her whole part of the server's own step (`lib/onlineClient/herPart.ts`: her
  controls, her movement, her weapon and her beam, by `steer`, `stepHer` and `stepLaser`, called as
  the match's step calls them, on an input read as the server reads it: `gameInputOf`), so she answers
  her keys in the next frame, however far the server is. Nothing one player fires touches another, so
  it needs nobody else's state. Her health, her drones, what her rockets and grenades do once they
  have left, and her blasts are the server's alone. Each state is the server's answer: the inputs it
  used (up to its `ack`) are dropped, and the rest are stepped again on top of where it put
  her. What that moves her by is a correction:
  - under 0.1 mm, the last digits: taken silently;
  - up to 0.3 m (three steps at a run), drawn away slowly: a gap of its own that fades, 95% of
    it in 0.3 s, so a late input's step shows less; it holds 0.3 m at most, and passes the rest
    to the next;
  - up to 3 m, drawn away: a gap that fades, 95% of it in 0.1 s, and the camera follows her
    as drawn (both gaps);
  - past 3 m, she is moved at once, and the camera cut.

  At most 1 s of inputs (60) is predicted past the server's answer; past that she stands, and her
  weapon stops with her (her beam goes off, its loops are hushed, no tracer is left standing), until
  a state comes. So it does with no connection to send on. Then each state lets one more input in and moves her by its step, counted
  as the network's. Each `welcome` starts it again, since a new socket counts its inputs from 1.
  Her aim, the heading each input carries, is worked out from where she is predicted.
  Corrections come in three kinds, counted apart. **The match's**: what only the server knows, her
  own blast throwing her, her going down and her coming back. It is expected, so it is told apart. **The rules'**: the server used each input in
  time (`ack` went on as the tick did), so her step and the server's disagree, which a test
  holds at zero (`herPart.test.ts`, digit for digit against `stepRoom`, with every weapon). **The network's**:
  an input came late, held up by the network or by a frame of the page's that came late (a
  stall of 120 ms empties the server's queue). The server waits for her inputs rather than step
  her with anything else, and plays them out two a tick when they come
  (`lib/online/inputQueue.ts`, whose cushion grows for an uneven link: "Ahead" shows that
  wait too), so a stall of up to two seconds leaves her where her page put her. What is left is
  the page's own limit: past 1 s ahead she stands, and each state then lets one more input in
  and moves her by its step, a correction of a step or two: 0.2 m at a run, up to 0.37 m for
  a player hopping on and off blocks (the live stalls of 1.3 and 1.8 s, replayed through the
  relay). Past two seconds the server
  stands her still, as before, and a burst too large for the queue loses its oldest: either can
  still pull her page back. A late state coming down is not corrected: the inputs
  reached the server in time. `predictionPlay.test.ts` plays whole matches through
  a simulated slow link (`lib/onlineClient/lag.ts`), and the relay `pnpm server:lag` adds the
  same to a browser's.

- **Her shots set right are counted by the same three kinds** (`lib/onlineClient/shotsLeft.ts`): at
  each state, the shots her page had leave that the server did not fire, or the other way round,
  added up over every input not answered before it, so one that only left an input sooner or later is
  none; and those of one input that left more than 0.1° from where they were shown to. A shot lost
  or gained is the match's when she went down, came back or was started again; one that left another
  way is also when a blast of her own threw her. A steady count of the rules' is a fault; a rare one
  may be the last digits of two kinds of processor.

- **What the page tells the server** (`lib/onlineClient/report.ts`, the plan's decisions 51 to
  54), for the game server's log, never shown to the players: each input carries `at`, when the
  page sent it on its own clock (ms), and a `report` goes every 5 s once seated, when the page is
  hidden or shown (within a second of another, when that second is up, with every change
  meanwhile), and as she leaves, just before `leave`. A report says what the page saw since the
  last: frames and the longest pause between two while shown (not those a browser still runs in a
  hidden tab),
  the steps a pause past 250 ms cost, the time hidden, the inputs sent (asking to move, with the
  menu open), the corrections by kind (as the readout counts them) and snaps, "Ahead" now and at
  most, the round trip now and at most, and the longest wait between two states; where and when
  the network's largest correction came (`networkAt`: its time into the report, where she was
  predicted before it, to a tenth of a metre, and the inputs it stepped again), to find what she
  ran into; and the glitches the player marked with G (`marks`, and the first's time). Each
  figure is held within the protocol's bounds (`REPORT_BOUNDS`) before it goes, so the server
  never refuses one. The view hands the connection each frame, each correction and each mark
  (`onFrame`, `onCorrection`, `onMark`). With the server's own timings, it tells a network that held the inputs from a
  page that stopped sending ([game-server.md](game-server.md), "Its log").
- **What the players see** (`OnlineMatch`): the room's code, Copy link and the seats; a status
  line (connecting, reconnecting, "… joined", "… is reconnecting", "… is back", "… left");
  name tags over the others' heads, the account's handle or "Player N", none over one wholly
  behind blocks as the camera sees her; the round trip in a
  corner (`NetReadout`), and for the admin the buffer's depth, states a second, KB/s received,
  frames it could not read, how far ahead of the server her character is ("Ahead", in ms),
  and the corrections since the match began, each kind's count and its largest in cm
  ("Corrected, rules", "Corrected, match", "Corrected, network"), and her shots set right, how many
  of each kind ("Shots corrected, rules" and the other two). The shots' counts are in the readout
  alone, not in the page's report. Any player can press G to mark a glitch they saw:
  the corner says "Marked" for a second, and the next report tells the server's log when, so a
  live check can be read beside what the players saw.
- **The two versions** a `hello` carries come from `PLAY_VERSIONS` (`infra/playVersions.ts`):
  `vite.config.mts` works them out with `config/vite/playVersions.ts`, as the server's build
  does, and writes them in as `__PLAY_VERSIONS__` (`playVersions.test.ts` checks them against
  the files). Worked out once, when the config loads: after a change to the rules or the
  content, restart the dev server and build the game server again, or the page says "A new
  version of the game is out".

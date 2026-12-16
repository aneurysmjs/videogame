# Online matches (`/play`)

The page's side of a match online, `routes/play.tsx`. The plan and its decisions are the API repo's
`docs/engineering/two-player-online-multiplayer.md`. Two signed-in players are in a room on a game
server (see [game-server.md](game-server.md)), each drawn from the server's states. Running it on
one machine is [README.md](../README.md)'s "Playing online on this machine".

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

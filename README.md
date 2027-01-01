# videogame

A third-person shooter in the browser (React, three.js, TanStack Start), and the game server its
online matches run on (`server/`). How it is built, its commands and its rules are in
[CLAUDE.md](CLAUDE.md).

## Playing online on this machine

An online match takes three programs: the API (`../videogame-api`), which gives a signed-in player
a ticket; the game server, which runs the room; and the site. They share one secret and one server
id, set in two files that git ignores. The plan behind it is the API repo's
`docs/engineering/two-player-online-multiplayer.md`.

### What you need

- **The API's checkout beside this one**, taking your Firebase project's sign-ins: its README's
  "Signing in" (`FIREBASE_PROJECT_ID` set, `FIREBASE_AUTH_EMULATOR_HOST` empty).
- **This repo's `.env.local`**, with the Firebase web config (`.env.example` says where it comes
  from).
- **Two Google accounts in two browser profiles**, each signed in on the site once, so the API has
  an account for each. The name set in Settings, then Account ("Name on the leaderboard"), is the
  one the other player sees over your head; without one it is "Player 1" or "Player 2".

### Settings, once

Make the secret, at least 32 bytes:

```bash
openssl rand -base64 48
```

In the API's `.env` (`../videogame-api/.env`):

```bash
PLAY_TICKET_SECRET=<the secret>
PLAY_URL=ws://localhost:4002/play
PLAY_SERVER_ID=local1
```

The three go together: with none, online play is off; with some, the API does not start. Its
`CORS_ALLOWED_ORIGINS` must take `http://localhost:3000`, which is its default.

In this repo, copy `server/.env.example` to `server/.env` and set `PLAY_TICKET_SECRET` to the same
text. Leave the rest as they are: `PLAY_SERVER_ID=local1`, the API's id; `PLAY_SERVER_CHARACTER=L`,
so every room's code starts with L; and `PLAY_ALLOWED_ORIGINS=http://localhost:3000`, the site.

### The three commands

```bash
# In ../videogame-api: the API and its database, on http://localhost:4001.
docker compose -f docker-compose.dev.yml up -d api

# In this repo, in a terminal of its own: the game server, on ws://localhost:4002/play.
pnpm server:build && pnpm server:start

# In this repo, in another: the site, on http://localhost:3000, calling the local API.
pnpm dev:local
```

If the API was already running, the `up -d` above starts it again with the new settings. A
`docker compose restart` would keep the old ones.

To see each one is up: `curl localhost:4001/v1/health`; `curl localhost:4002/health`, whose `server`
is `local1`; and "Play online" in the site's header.

**After changing the game's code, or pulling**, run `pnpm server:build && pnpm server:start` again
and restart `pnpm dev:local`. Both carry a hash of the rules and the content, worked out when the
server is built and when the dev server starts. A page and a server whose hashes differ refuse to
play together: the page says "A new version of the game is out".

### Trying it: checks 1 to 7

These are the plan's checks 1 to 7 ("What done means"), on one machine. Below, **A** and **B** are
the two browsers. Open `http://localhost:3000` in both, signed in as the two accounts, and put the
windows side by side. Open A's DevTools now: its Network panel lists only the sockets opened while
it is open, and checks 5 and 7 use it.

1. **Two browsers connect.** In A: Play online, then Create a room. A shows the room's code (it
   starts with L), "Waiting for someone to join: send them the link.", and the yard to walk
   around in. Copy link.
2. **Both are in the same room, on the same level.** In B, open the link. Or: Play online, type
   the code (lower case is fine), Join. Both list two players under Players, and A says "…
   joined" for a few seconds.
3. **Each draws the other's character**, with the other's handle over their head.
4. **When one moves, the other sees it within a fraction of a second.** Click A's view to take the
   mouse, then walk (W and S, or the up and down arrows), step sideways (A and D), turn (the
   mouse, or the left and right arrows) and jump (Space). B shows it at once. The corner's "Round
   trip" is the time to the game server and back. An admin also sees the buffer, the states a
   second, what arrives a second, and frames the page could not read.
5. **A player's position is the server's.** In A's DevTools: Network, then WS, then the `play`
   socket, then Messages. If it is not listed, DevTools was opened after the match started:
   reload the page, which joins the room again. What the page sends (up arrows) is `hello`,
   `input`, `ping` and, every 5 s, `report`. An `input` holds her keys, her trigger and where she
   looks (`forward`, `strafe`, `turn`, `jump`, `yaw`, `run`, `trigger`, `aim`, `pick`, …), never
   where she is, what she hit or how she fares, so a page has none of it to lie about. Those only
   come down, in `state`.
6. **Nobody walks through a wall.** Walk A into a block or the yard's edge and keep pushing: she
   stops, and B sees her stop in the same place. Two players pass through each other, as planned.
7. **Leaving, or losing the connection, is shown to the other and breaks nothing.** After each
   step below, B still walks and plays as before.
   - **A drop.** In A, press Escape to reach DevTools: the menu opens, and the match goes on. In
     Network, set the throttling list to Offline. A says "No word from the server…", then
     "Reconnecting…" after about 10 s. After about 15 s, B says "… is reconnecting". Then set
     "No throttling" again. Within about 10 s A is back, in the same seat and the same place, and
     B says "… is back". Resume plays on. Stay offline for a minute instead, and A gives up:
     "Lost the connection", with Rejoin, and B shows a free seat.
   - **Leaving.** In A: Escape, then Leave the room. A is back in the lobby, and B says "… left"
     and shows a free seat.
   - **Closing the tab.** Join again from A, then close A's tab: B says "… left" within a second
     or two. If A's page was busy as it closed, its word may not get out: B then says "… is
     reconnecting", and "… left" half a minute later.

### Trying the weapons

Before joining, pick a loadout for each: the lobby's "Change loadout". Two different ones show more.

1. **Each has her own.** The bar in the corner lists her weapons and rounds. Fire, hold the trigger,
   change weapon (1, 2, Q), reload (R), run (Shift): the other browser sees each. Her own shot
   leaves with the click, as her steps do, however slow the network. A rocket or a grenade is heard
   leaving at once, and seen in flight a round trip later.
2. **Nothing one fires touches the other.** Shoot at her, or send a rocket at her feet: her health
   stays as it was.
3. **Her own blasts do.** Plant a C4 at her feet (hold, looking down, and let go) and set it off
   (F): she goes down, loses her drones, and is back at her own place a few seconds later, full of
   health. The other browser sees all of it, and its player plays on.
4. **A seat changes hands.** One leaves, and another account joins with other weapons, or as the
   other character: both draw right at once.

Single-player, on the home page, plays as it did. The same room's link opened in a second tab of
the same account moves the match there, and the first tab says so.

### A slow network

On one machine the round trip is under a millisecond, so nothing shows what prediction is for.
`pnpm server:lag` adds a network's delay: a relay that takes the site's connection on 4002 and
passes it on to the game server, moved to 4012, holding the bytes each way for half the round
trip and letting them go in order, as TCP does. Nothing else changes: the API's `PLAY_URL` and
both `.env` files stay as they are.

```bash
# Instead of `pnpm server:start`: the game server on 4012, and the relay in front of it on 4002.
PORT=4012 pnpm server:start
pnpm server:lag                    # 150 ms of round trip added
pnpm server:lag --profile phone    # 106 to 139 ms, with rough patches of 204 to 742 ms
pnpm server:lag --delay 300 --jitter 50
pnpm server:lag --delay 100 --stall 1500 --stall-every 20  # nothing through for 1.5 s every 20 s
```

The relay prints a line for each connection and each rough patch; the corner's "Round trip"
shows what it adds. Then, in a match:

- **Her own character answers at once.** Walk, jump and turn: she moves in the next frame, as in
  single-player, however long the round trip. So does her weapon: the shot, its flash, its sound,
  the round gone from her magazine, the laser's beam. The other browser sees her that much later.
- **Corrections.** An admin's readout shows "Ahead" (how far her character is ahead of the
  server's answer, about the round trip) and the corrections the server made, counted apart:
  "Corrected, rules" should stay at 0, or under a centimetre; "Corrected, match" counts what her
  page cannot know before the server says it: her own blast throwing her, her going down and her
  coming back; "Corrected, network" counts the
  inputs that came late, held up by the network or by a page that stalled. The phone profile's
  rough patches make them often, up to a metre or so after a long one; a frame that stalls
  makes a few, of a step each (10 cm at a run), drawn away over 0.3 s.
- **A stall.** With `--stall`, every `--stall-every` seconds nothing goes through for that long,
  then everything at once, as the live matches showed after a lost packet (`--stall-way both`
  holds the server's states too). Her own page stands once she is a second ahead, and after a
  stall of up to two seconds is not pulled back; the other browser sees her stand, then run at
  twice her speed for as long as she stood, while the server plays her inputs out. The server's
  `load` line each minute gives each seat's figures (`bySeat`): `longestGapMs` is the stall,
  `caughtUp` the inputs played out.

Stop the relay and the server with Ctrl-C, and start the server again with `pnpm server:start`
to play without the delay.

### When it goes wrong

The game server's terminal prints a JSON line for each socket it closes (`close`), with the code
and the reason. It never prints a ticket.

| What you see                                               | Why                                                                                                                                                  | What to do                                                             |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| No "Play online" in the header                             | The site was started without the API: `pnpm dev`.                                                                                                    | Start it with `pnpm dev:local`.                                        |
| "Online play isn't switched on yet."                       | The API is running without its three `PLAY_` settings.                                                                                               | Set them, then `up -d api` again.                                      |
| "Couldn't reach the server for a ticket."                  | The API is down, or does not take `http://localhost:3000` (CORS).                                                                                    | Check `curl localhost:4001/v1/health`, and its `CORS_ALLOWED_ORIGINS`. |
| "Your account isn't ready yet."                            | The API has no account for this sign-in yet.                                                                                                         | Reload the page and try again.                                         |
| "Couldn't reach the game server."                          | It is not running, `PLAY_URL` is wrong (port, or no `/play`), or `PLAY_ALLOWED_ORIGINS` leaves the site out. The page tries for half a minute first. | Check `curl localhost:4002/health`, `PLAY_URL` and the origins.        |
| "The game server didn't accept your sign-in."              | The two `PLAY_TICKET_SECRET`s, or the two `PLAY_SERVER_ID`s, differ.                                                                                 | Make them the same, then restart the server and `up -d api`.           |
| "A new version of the game is out."                        | The server and the site were built from different code.                                                                                              | Rebuild and start the server, and restart `pnpm dev:local`.            |
| "No room has that code."                                   | A mistyped code, or a room left empty for more than a minute.                                                                                        | Check it, or create a room.                                            |
| "That room is full."                                       | It has two players already.                                                                                                                          | Create another.                                                        |
| "The game was opened somewhere else, and plays there now." | The same account joined the room from another tab.                                                                                                   | Use the other account in the other browser.                            |
| "The game server restarted, and the room went with it."    | The server was stopped (Ctrl-C does it cleanly).                                                                                                     | Start it, and create a room.                                           |

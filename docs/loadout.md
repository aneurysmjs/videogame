# The loadout screen (`src/modules/loadout/`)

The screen a player picks her loadout on before a game: phase 4 of the owner's loadout spec
(2026-12-21), shown at `/` since phase 5 (2026-12-21, the last): once signed in, the screen comes
before the first game of a visit, Enter starts a game with the pick, and "Change weapons" on the
exit screen and in the pause menu brings it back (see "The flow at `/`"). The rules it follows
are the game's (`lib/loadout.ts`, `lib/slots.ts`: see [docs/game/weapons.md](game/weapons.md)'s
"Her loadout's rules").

## What it holds

```
src/modules/loadout/
  lib/catalog.ts               # CatalogItem, Catalog, StatField: what a picker offers, of any kind
  lib/picker.ts                # targetSlot, chooseSlot, pressItem, slotsOf, PickProblem: picking, pure
  lib/weaponCatalog.ts         # her weapons as a catalog (weaponCatalog), its groups, problems worded
  lib/weaponStats.ts           # WeaponStats, WEAPON_STATS, weaponStats, sustainedDamage
  lib/startingLoadout.ts       # keptLoadout, startingLoadout: what the screen opens with
  lib/start.ts                 # startable: the pick Start plays, or none while it has a problem
  lib/testCatalog.ts           # tests only: 40 made-up drones in groups, and three shapes of slots
  infra/loadout.schema.ts      # the saved picks' zod schemas, versioned
  infra/loadout.storage.ts     # readPick, savePick, parsePicks (localStorage)
  hooks/useLoadoutPick.ts      # the pick on the screen: read once as it opens, kept on each change
  components/SlotPicker.tsx    # the generic picker: slots, a status line, the catalog's cards
  components/StatTable.tsx     # an item's numbers by its kind's rows
  components/WeaponStep.tsx    # the Weapons step: her arsenal in the picker
  components/LoadoutScreen.tsx # the screen: its bar (title, what she carries, Start) over the
                               #   Weapons step on her kept pick
```

## The lines it keeps

- **`game` never imports `loadout`** (`.oxlintrc.json`'s `overrides`: `@/modules/loadout/**` is
  refused in `src/modules/game/**`, its engine included; `lib/` refuses it already). The game is
  given a loadout (`GameView`'s `loadout`); the page that holds both passes the pick (`Home`,
  since phase 5).
- **`loadout` imports `game/lib`** (the rules, the registry, the content's types), never the
  engine. Nothing in its `lib/` reads the shipped content or tuning: the screen is given both
  (`LoadoutScreen`'s `content` and `tuning`), so its tests play on the fixtures (`TEST_CONTENT`,
  `TEST_TUNING`) and the page passes `CONTENT` and `DEFAULT_TUNING`.
- **Nothing new in `game/lib`**: the picker's edits are `lib/slots.ts`', a pick's problems
  `loadoutProblems`', and the numbers come from `tunedWeapon` with `intervalOf` and
  `switchTimes`. Phase 4 changed nothing of the game: the rules hash (`b0560499eb5143e6`), the
  content hash (`a22e7cb37eb6012c`) and the levels' content versions stayed as they were. Phase 5
  changed her file's own loadout, so the content hash and the levels' content versions changed
  (leaderboard bests start again, and a merge redeploys the game server): see
  [docs/game/weapons.md](game/weapons.md)'s "The flow at `/`".

## The generic picker: slots filled from a catalog

It knows nothing of weapons, so a character picker and a drone's bays use it as it is.

- **A catalog** (`Catalog`) is its items (`CatalogItem`: `id`, `label`, `category`, `stats`) and
  its groups in order (`categories`); `groupsOf` shows them by group, leaving out an empty one. A
  label is content (not translated); `stats` are numbers by the keys of the kind's stat table.
- **A stat table** is rows (`StatField`: `key`, `label`, `unit`, `digits`), built as
  `TUNING_FIELDS` is: `StatFields<T>` keys each row by a number of `T`. Its labels and units are
  keys of `src/locales/` (a player reads them; `null` for a bare number). `StatTable` shows the
  rows an item has a number for, in the player's language and digits (`toLocaleString`), its unit
  after a no-break space.
- **The slots follow `SlotRules`** (`min`, `max`, `distinct`, `ordered`), and the pick is the
  same list of ids the rules check (slots filled from the first, no gaps).
- **How a player picks** (the owner's choice: tap to fill, no drag and drop):
  - A press on an item (a click, a tap anywhere on its card, Enter or Space on its button) puts it
    in the **target slot** (`targetSlot`): the slot chosen, else the first empty, else the last.
    Where each item is in one slot (`distinct`), a second press takes it out, unless a slot was
    chosen (it then moves there, the two changing places: `putInSlot`). Where an item may be in
    many (a drone's bays), each press puts in one more (`pressItem`).
  - **The slots are a radio group**: the checked one is the target; a click, a tap or the arrow
    keys choose one (`chooseSlot`: a filled one, or none). An empty slot past the first is
    disabled (slots fill with no gaps). Every edit lets go of the slot chosen.
  - A slot's **×** button empties it (`removeFromSlot`); the focus goes back to the slot. Its **←** button moves its item to the slot before
    (`swapSlots`), where places mean something (`ordered`): her second weapon onto key 1.
  - **A status line** (`role="status"`, the slots' description) says where the next item goes, or
    what is wrong with the pick (`PickProblem`: a key, a count, the items' labels joined by
    `Intl.ListFormat`). A screen reader hears each change.
- **Not a react-hook-form form** (the owner's choice): the pick is one value changed by buttons,
  not fields typed in, and its rule is `loadoutProblems`, not a zod schema (a resolver would only
  wrap it). As the settings' `ChoiceGroup`, a choice applies as it is made. The pick is parsed by
  the zod schema where it is kept (`infra/`).
- **Accessibility**: native radios and buttons; a card's button names its weapon and the keys it
  is on ("Laser Key 2"), pressed while carried (`aria-pressed`, only where an item is in one slot);
  the icon buttons have labels; focus rings on the slot, the card and each button; 44 px targets
  on the slots and their buttons, a whole card on the catalog.

## Her weapons: the adapter

- **`weaponCatalog({ content, character, tuning })`**: her arsenal in its order, each weapon by
  its id and label, in the group of what it fires (`GROUP_OF` over `weaponCategory`: Rifles for
  hitscan and shots, Launchers for rockets and grenades, Energy for a beam), with its numbers as
  tuned. A weapon of her arsenal with no file is left out.
- **`weaponPickProblems(weapons, { content, character })`**: `loadoutProblems` (the one rule)
  worded for a player (`WEAPON_PROBLEM_KEYS`): none picked, over her cap (counting it), not hers,
  on two keys, two beams, a character that cannot be played. The keys are `none_picked` and
  `over_cap`, not `too_few` and `too_many`: a key ending in a plural form's name is read as that
  form by the locale test.
- **`WeaponStep`**: her keys as slots under `loadoutRulesOf(character).weapons`, her arsenal in
  the picker, the problems, and her words (`loadout.weapons.*`, `loadout.group.*`).

## Her weapons' numbers

**Raw numbers with units, and one derived** (the owner's choice; no bars yet: with one weapon in
most groups, bars against each group's best would all be full). `weaponStats(tunedWeapon(…))`
gives each number a weapon's parts have, so the rows differ by what it fires:

| Row (`WEAPON_STATS`)            | From                                                | Shown for                |
| ------------------------------- | --------------------------------------------------- | ------------------------ |
| Damage                          | `tuning.damage`                                     | shots, hitscan           |
| Blast damage, Blast radius      | `launcher` or `grenade`                             | rockets, grenades        |
| Direct hit bonus                | `tuning.damage`                                     | rockets, grenades        |
| Grenades per salvo              | `salvo.count`                                       | a salvo                  |
| Fire rate (/min)                | `fire.rate`                                         | single, automatic, burst |
| Damage per second, with reloads | `sustainedDamage`                                   | shots, hitscan           |
| Shot speed (m/s)                | `tuning.speed`                                      | shots that fly           |
| Range (m)                       | `hitscan.range`, `launcher.range`, `salvo.maxRange` | those                    |
| Magazine, Reload (s)            | `magazine`                                          | a magazine               |
| Overheats after, Cools down in  | `heat`                                              | a heat                   |
| Switch time (s)                 | `switchTimes(switch).equip`                         | a switch                 |

`sustainedDamage` is a magazine's damage over the time it takes to empty and fill again: its
rounds a fire interval apart (`intervalOf`), then its reload, which begins as the last round
leaves; the next shot waits for both its reload and its interval. Without a magazine, a shot
every interval. As shipped: her assault rifle 132 (25 × 30 over 29 × 0.12 s + 2.2 s), her rocket
launcher 40 blast and 10 direct over 3.5 m, 20 a minute, 60 m; her grenade launcher 100 over 6 m,
6 a salvo out to 20 m; her laser 4 s before it overheats, 2 s to cool. A weapon retuned in the
editor shows its new numbers: the screen is given the tuning.

## The pick, kept

- **In this browser now, on the account later, in the same shape** (`infra/loadout.schema.ts`):
  `{ version: 1, picks: { <character id>: { weapons: [...] } } }` under `loadout-picks`. A pick is
  her `DefaultLoadout` (the character is its key; the typecheck holds the two together). Ids are
  1 to 64 characters, 16 weapons at most.
- **Read and parsed, never trusted** (`readPick`): nothing kept, no JSON, another version (older
  or newer) or a pick that does not parse is no pick; one character's bad pick loses that pick
  alone (`storedPicksSchema` leaves each unread until asked). Reading never writes.
- **Saved on each change** (`savePick`, through `useLoadoutPick`), even a pick of none, beside the
  other characters' picks that still parse. A version this code does not know is written over.
- **What the screen opens with** (`startingLoadout`; the owner's choice: keep what still passes):
  her kept pick, each weapon in order kept while `loadoutProblems` finds nothing wrong but too
  few (`keptLoadout`: a weapon gone from her arsenal, one past a lower cap, one on a second key, a
  second beam are dropped); with nothing left, or nothing kept, her own loadout held the same way.
  Her file's own is two since phase 5 (the assault rifle on 1, the rocket launcher on 2), within
  her cap, so a player with no pick opens with it whole; until then it was her four, and this
  repair kept her first two. A character there is not has no pick. With none of her own passing
  either, the screen opens empty and says so.

## The flow at `/`

Phase 5 (the owner's choices: a visit is a page load; Start focused; Change weapons from the menu
ends the run; the admin's screen reads their draft).

```
src/modules/home/
  lib/visit.ts                 # Visit (the setup screen, or a game with its loadout): NEW_VISIT,
                               #   startGame, changeWeapons, playedLoadout
  components/Home.tsx          # Home: loading, the landing page, or PlayerVisit (one a player)
src/modules/game/infra/loadEngine.ts # loadEngine, preloadEngine: the engine fetched while she picks
```

- **A visit is a page load** (`lib/visit.ts`, pure): `Home` keeps one for the signed-in player
  (`PlayerVisit`, keyed by their uid), and it starts on the screen. A reload, or another player
  signing in, shows the screen again, on the last pick kept in this browser.
- **The screen's bar** (`LoadoutScreen`, given `onStart`): at its top, kept in view over a long
  catalog and wrapping on a phone, its title ("Loadout"), what she carries ("You carry Assault
  rifle and Rocket launcher.", joined by `Intl.ListFormat`) or, in red, what is wrong with the
  pick, and **Start**. The step bar stays hidden: there is one step.
- **Start, focused**: it takes the focus as the screen opens, so Enter starts. Enter on a focused
  card or slot still does what it does there: there is no key handler over the screen. Start
  plays the pick while `loadoutProblems` finds nothing wrong with it (`startable`, `lib/start.ts`);
  otherwise it is `aria-disabled` (still in the tab order, still described by the line that says
  why), and pressing it moves the focus to key 1's slot.
- **The game plays the pick** (`GameView`'s `loadout`), and takes the focus as it mounts, before
  the engine has loaded; Enter on it takes the mouse as a click does, so Enter on the screen, then
  Enter in the game, plays without the mouse. Restart and Play again keep the pick.
- **Change weapons** (`GameView`'s `onChangeWeapons`, which Home gives; the game imports nothing
  of the loadout): on the exit screen beside Play again, and in the pause menu between Restart and
  Exit game. It shows the screen again, Start focused. From the menu it ends the run as Exit game
  does (`exit`: the API's ranking reads no ending). Start then always begins a new game and a new
  run, whether the pick changed or not.
- **The admin's game**: the same screen and the same cap. `AdminGame` stays mounted while the
  screen shows, so their draft is read once a visit, and `EditableGame` is handed the screen as a
  render function (`setup`), which it calls with the editor's tuning: the screen's numbers are
  their draft's. After Start, the game with the studio's tools, as before. The studio imports
  nothing of the loadout: Home hands it the screen.
- **The engine is fetched while she picks** (`preloadEngine`): once the screen shows and the
  browser is idle, `createGame`'s chunks (three.js, Rapier) are fetched, so the game starts sooner
  after Start. They are not in the first page load. `loadEngine` is the one way to them, for
  `GameView` and the workbench's Arena and Camera tabs.
- **Accessibility**: Start is a button 44 px high, named "Start" and described by what she
  carries; `aria-disabled` rather than `disabled`, so a keyboard reaches it and hears why; the
  focus goes to Start as the screen opens, and to the game as it mounts. The game's description
  (`game.view.label`) begins "Game. Click it or press Enter to take the mouse: …", and the pointer
  is locked only on a click or Enter on the game.

## How it grows

- **Characters**: a `characters` catalog (`id`, label, health, speed as its stats) in a slot of
  `{ min: 1, max: 1, distinct: true, ordered: false }`, with its own `StatFields`; the screen
  holds the whole `Loadout` and gains a step. The characters are a list already
  (`Content.characters`, a file each in `content/characters/`): `Home` hands the screen the first,
  `defaultCharacter(CONTENT)`, until that step picks one.
- **Drones**: a catalog per drone type, its bays as `{ min, max, distinct: false, ordered: false }`
  (the picker's tests already play on 40 made-up drones in bays: repeats, no toggle, no moves). A
  loadout gains `drones`, and `loadoutProblems` its checks, which the screen words as it does her
  weapons'.
- **Bigger catalogs**: the cards are not virtualized; past about 50 items, they should be.
- **More steps**: the step bar shows once there are two (her character, her drones), each a step
  of the same screen, and Start stays in the bar above them.
- **The pick on the account**: the same shape (`infra/loadout.schema.ts`), sent where the
  settings are; `useLoadoutPick` is the one place that reads and keeps it.

## Size

Measured in phase 5, `main` before and after (`pnpm build`; the shell's scripts and the modules
it preloads, gzipped): the JS a player's first page loads grew by 4.6 KB, from 306.4 KB to
311.0 KB (20 files each), all of the build's JS by 4.6 KB (2,329.2 KB to 2,333.8 KB). The routes'
chunk went from 5.6 KB to 9.5 KB (the screen, the visit, Home), `Badge` (3.2 KB) is new in that
page, and the i18n chunk grew by 0.2 KB. The engine's chunks are not in it: they are fetched
while the screen shows. No dependency was added. (Phase 4's throwaway build, `Home` rendering the
screen as phase 5 would, measured 4.2 KB more, on another count of the same files.)

## Tests

- `lib/picker.test.ts`: the made-up catalog of 40 (groups, `itemOf`), the target slot, pressing
  into her keys (fill, replace the last, take out, the slot chosen, moves) and into bays (repeats,
  no toggle), never past `max` nor an item in two slots.
- `lib/weaponStats.test.ts`: each kind's numbers on the fixtures (gun, hitscan rifle, launcher,
  salvo, grenades at a rate, laser with and without heat, a switch, a retuned gun),
  `sustainedDamage`'s arithmetic, the table's rows (each once, each some weapon's, named in every
  language).
- `lib/weaponCatalog.test.ts`: her arsenal as a catalog, its groups, its numbers as tuned, a
  missing file; every problem worded.
- `lib/startingLoadout.test.ts`: what is kept of a pick, and what the screen opens with (her own
  whole; one over her cap held to it).
- `lib/start.test.ts`: the pick Start plays, and none for each kind of problem.
- `home/lib/visit.test.ts`: a visit's screens, and the loadout played.
- `infra/loadout.storage.test.ts`: parsing, reading per character, saving beside the others,
  another version, no storage.
- `components/SlotPicker.test.tsx` (the made-up kind with words of its own) and
  `components/LoadoutScreen.test.tsx` (`TEST_CONTENT`): through the DOM with `user-event`,
  mouse and keyboard (Tab, Enter, Space, the arrows), the kept pick, Spanish; Start focused,
  described by what she carries, Enter starting with the pick, and with none `aria-disabled`, its
  press focusing key 1.
- `home/components/Home.test.tsx`: the screen first (Start focused, the engine preloaded), Enter
  starting the game with the pick, Change weapons back to the screen and a new pick played, a
  reload on the last pick, another player's own screen, the admin's screen on their draft's
  numbers and the draft read once through Change weapons.
- `game/components/GameView.test.tsx` (the focus as it mounts, Enter taking the mouse but not
  once taken; Change weapons from the menu ending the run as `exit`, and from the exit screen;
  none without `onChangeWeapons`), `PauseMenu.test.tsx`, the studio's `EditableGame.test.tsx`
  (the screen in the game's place with the editor's tuning, its pick played after) and
  `lib/arena.test.ts` (`arenaLoadout`).

## Seen in a browser

A scratch page (the real `LoadoutScreen` on `CONTENT` and `DEFAULT_TUNING`, in headless Chrome):
at 1280 × 900 light and at 390 × 844 with touch, in English and in Russian in the dark theme.
With nothing kept it opened on the assault rifle and the rocket launcher; a click on the laser
put it on key 2, ← put it on key 1, a reload kept it; Tab reached the slots' buttons and the
cards with a ring on each, Enter emptied a key; emptied, it said "Pick a weapon: you need at
least one to play."; a tap on the grenade launcher's numbers (not its name) picked it.

Phase 5's flow: a scratch page mounting the real `Home`, with a stand-in Firebase user (and, for
the admin, a stand-in API with their account, a draft and runs), the real game with its enemies
frozen; headless Chrome, muted. As a player: the screen opened with Start focused and "You carry
Assault rifle and Rocket launcher."; Enter started a game of those two (the bar's two slots), the
focus on the game, and Enter on it took the mouse. The pause menu read Resume, Restart, Change
weapons, Exit game; Restart and Play again kept the pick. Change weapons from the exit screen
brought the screen back, Start focused; the laser picked onto key 2 was played; Change weapons
from the menu did the same. A reload opened the screen on the last pick. With none picked, Start
was dimmed, the line said why in red, and pressing it focused key 1. As the admin: the screen
showed the draft's numbers (the assault rifle's damage 31), Start opened the game with the Editor
and Physics debug buttons, and Change weapons from the menu ended the run as `exit` and showed
the screen without reading the draft again. At 390 × 844 in Russian, the bar put Start under the
line.

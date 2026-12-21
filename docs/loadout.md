# The loadout screen (`src/modules/loadout/`)

The screen a player picks her loadout on before a game: phase 4 of the owner's loadout spec
(2026-12-21). It is built and tested, but no page shows it yet: phase 5 puts it at `/` (Home, then
the setup screen, then the game), with Enter starting a game and "Change weapons" on the exit
screen and the pause menu. Until then it is seen in tests and in a scratch page only (the owner's
choice). The rules it follows are the game's (`lib/loadout.ts`, `lib/slots.ts`: see
[docs/game/weapons.md](game/weapons.md)'s "Her loadout's rules").

## What it holds

```
src/modules/loadout/
  lib/catalog.ts               # CatalogItem, Catalog, StatField: what a picker offers, of any kind
  lib/picker.ts                # targetSlot, chooseSlot, pressItem, slotsOf, PickProblem: picking, pure
  lib/weaponCatalog.ts         # her weapons as a catalog (weaponCatalog), its groups, problems worded
  lib/weaponStats.ts           # WeaponStats, WEAPON_STATS, weaponStats, sustainedDamage
  lib/startingLoadout.ts       # keptLoadout, startingLoadout: what the screen opens with
  lib/testCatalog.ts           # tests only: 40 made-up drones in groups, and three shapes of slots
  infra/loadout.schema.ts      # the saved picks' zod schemas, versioned
  infra/loadout.storage.ts     # readPick, savePick, parsePicks (localStorage)
  hooks/useLoadoutPick.ts      # the pick on the screen: read once as it opens, kept on each change
  components/SlotPicker.tsx    # the generic picker: slots, a status line, the catalog's cards
  components/StatTable.tsx     # an item's numbers by its kind's rows
  components/WeaponStep.tsx    # the Weapons step: her arsenal in the picker
  components/LoadoutScreen.tsx # the screen: the Weapons step on her kept pick
```

## The lines it keeps

- **`game` never imports `loadout`** (`.oxlintrc.json`'s `overrides`: `@/modules/loadout/**` is
  refused in `src/modules/game/**`, its engine included; `lib/` refuses it already). The game is
  given a loadout (`GameView`'s `loadout`); the page that holds both passes the pick (phase 5:
  Home).
- **`loadout` imports `game/lib`** (the rules, the registry, the content's types), never the
  engine. Nothing in its `lib/` reads the shipped content or tuning: the screen is given both
  (`LoadoutScreen`'s `content` and `tuning`), so its tests play on the fixtures (`TEST_CONTENT`,
  `TEST_TUNING`) and the page passes `CONTENT` and `DEFAULT_TUNING`.
- **Nothing new in `game/lib`**: the picker's edits are `lib/slots.ts`', a pick's problems
  `loadoutProblems`', and the numbers come from `tunedWeapon` with `intervalOf` and
  `switchTimes`. The rules hash (`b0560499eb5143e6`), the content hash (`a22e7cb37eb6012c`) and
  the levels' content versions did not change: leaderboard bests stand, and the game server is
  not redeployed.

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
  Her file's own is her four until phase 5, so a player with no pick opens with her first two
  (the assault rifle on 1, the rocket launcher on 2); phase 5 brings her file's within her cap,
  and this repair then keeps it whole. A character there is not has no pick. With none of her
  own passing either, the screen opens empty and says so.

## How it grows

- **Characters**: a `characters` catalog (`id`, label, health, speed as its stats) in a slot of
  `{ min: 1, max: 1, distinct: true, ordered: false }`, with its own `StatFields`; the screen
  holds the whole `Loadout` and gains a step. `findCharacter` is the one place that changes when
  there are more.
- **Drones**: a catalog per drone type, its bays as `{ min, max, distinct: false, ordered: false }`
  (the picker's tests already play on 40 made-up drones in bays: repeats, no toggle, no moves). A
  loadout gains `drones`, and `loadoutProblems` its checks, which the screen words as it does her
  weapons'.
- **Bigger catalogs**: the cards are not virtualized; past about 50 items, they should be.

## Size

Nothing imports it yet. Measured with `Home` rendering it as phase 5 will (a throwaway build): the
JS a player's first page loads grows by 4.2 KB gzipped (313.3 KB to 317.5 KB), all of the build's
JS by 4.0 KB: the module's own code (3.5 KB, in the routes' chunk) and `Badge`, new in that page.
No dependency was added.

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
- `lib/startingLoadout.test.ts`: what is kept of a pick, and what the screen opens with.
- `infra/loadout.storage.test.ts`: parsing, reading per character, saving beside the others,
  another version, no storage.
- `components/SlotPicker.test.tsx` (the made-up kind with words of its own) and
  `components/LoadoutScreen.test.tsx` (`TEST_CONTENT`): through the DOM with `user-event`,
  mouse and keyboard (Tab, Enter, Space, the arrows), the kept pick, Spanish.

## Seen in a browser

A scratch page (the real `LoadoutScreen` on `CONTENT` and `DEFAULT_TUNING`, in headless Chrome):
at 1280 × 900 light and at 390 × 844 with touch, in English and in Russian in the dark theme.
With nothing kept it opened on the assault rifle and the rocket launcher; a click on the laser
put it on key 2, ← put it on key 1, a reload kept it; Tab reached the slots' buttons and the
cards with a ring on each, Enter emptied a key; emptied, it said "Pick a weapon: you need at
least one to play."; a tap on the grenade launcher's numbers (not its name) picked it.

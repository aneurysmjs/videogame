# The loadout screen (`src/modules/loadout/`)

The screen a player picks her loadout on before a game, her character, her weapons and her drones: phase 4
of the owner's loadout spec (2026-12-21), shown at `/` since phase 5 (2026-12-21, the last): once
signed in, the screen comes before the first game of a visit, Enter starts a game with the pick,
and "Change loadout" on the exit screen and in the pause menu brings it back (see "The flow at
`/`"). The rules it follows are the game's (`lib/loadout.ts`, `lib/slots.ts`: see
[docs/game/weapons.md](game/weapons.md)'s "Her loadout's rules"). The characters' picker is
phase 5 of the owner's character system (2026-12-22), on the screen since phase 6 (2026-12-22):
from two characters, a Character section above the weapons (see "The characters' picker"), the
one picked shown large, his whole body, since phase 7 (2026-12-23). A loadout names her drones
too since phase 4 of the drone plan (2026-12-23), and since phase 6 (2026-12-23) the screen picks
them: from two types of drone, a Drones section under the weapons (see "Her drones"). The
Interceptor is a third type since 2026-12-24: a file alone to the screen, with the words of its
two interceptors and five numbers.

## What it holds

```
src/modules/loadout/
  lib/catalog.ts               # CatalogItem, Catalog, StatField: what a picker offers, of any kind
  lib/picker.ts                # targetSlot, chooseSlot, pressItem, slotsOf, PickProblem: picking, pure
  lib/weaponCatalog.ts         # her weapons as a catalog (weaponCatalog), its groups, problems worded
  lib/weaponStats.ts           # WeaponStats, WEAPON_STATS, weaponStats, sustainedDamage
  lib/droneCatalog.ts          # her drones as a catalog (droneCatalog), what each does
                               #   (DRONE_CAPABILITY_KEYS, droneLines), dronesCounted, problems worded
  lib/droneStats.ts            # DroneStats, DRONE_STATS, droneStats
  lib/characterCatalog.ts      # CharacterStats, CHARACTER_STATS, characterStats, characterCatalog
  lib/startingLoadout.ts       # keptLoadout, startingLoadout, startingCharacter: what the screen
                               #   opens with, and on whom
  lib/start.ts                 # startable: the pick Start plays, or none while it has a problem
  lib/testCatalog.ts           # tests only: 40 made-up drones in groups, and three shapes of slots
  lib/testCharacters.ts        # tests only: TEST_HIM, a second character, and TEST_TWO_CHARACTERS
  infra/loadout.schema.ts      # the saved picks' zod schemas, versioned
  infra/loadout.storage.ts     # readPick, savePick, readLastCharacter, saveLastCharacter,
                               #   parsePicks (localStorage)
  hooks/useLoadoutPick.ts      # the pick on the screen: read once as it opens, kept on each change,
                               #   pickWeapons, pickDrones and pickCharacter
  components/SlotPicker.tsx    # the generic picker: slots, a status line, the catalog's cards
  components/StatTable.tsx     # an item's numbers by its kind's rows
  components/LetterTile.tsx    # a label's first letter on a tile, two wide to three high: what
                               #   stands in for a picture (a character's portrait, every drone's)
  components/WeaponStep.tsx    # the Weapons section: her arsenal in the picker
  components/DroneStep.tsx     # the Drones section: every type of drone in the picker
  components/CharacterPicker.tsx # the characters: the one picked shown large (his whole body,
                               #   his name, his numbers) over radio cards with his portrait
  components/LoadoutScreen.tsx # the screen: its bar (title, who plays and what, his drones, Start)
                               #   over the Character section (from two characters), the Weapons
                               #   section and the Drones section (from two types of drone), on
                               #   his kept pick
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
  [docs/game/weapons.md](game/weapons.md)'s "The flow at `/`". The characters' picker (phase 5
  of the character system) changed nothing of the game either: its numbers come from
  `characterTuningOf`; the content hash (`e1b2f82e49957f56`), the rules hash and the levels'
  content versions stayed as they were. Nor did phase 6 (the picker on the screen, Change
  loadout): those hashes, and a hash of every file of `game/lib`, stayed as they were; in `game/`
  only `GameView`'s and `PauseMenu`'s names and words changed (`onChangeLoadout`). Phase 4 of the
  drone plan did change the game: a loadout names her drones (`Loadout.drones`, as many as her
  `carries.drones`, a type more than once), `loadoutProblems` checks them, and each character's
  own flies two Sentinels, so the content hash changed (see
  [docs/game/enemies-and-drones.md](game/enemies-and-drones.md)'s "Who flies"). Phase 6 (the
  Drones section) changed nothing of the game: no file of `src/modules/game/` nor of `server/`
  changed (`git diff --stat main -- src/modules/game server` showed nothing), so the content
  hash, the rules hash, the levels' content versions and the game server's bundle are as they
  were. Its numbers come from `droneKindsOf` and `settingsReadBy`, its problems from
  `loadoutProblems`.

## The generic picker: slots filled from a catalog

It knows nothing of weapons: her drones use it too (phase 6 of the drone plan), with what the
weapons' cards never set (see "What a card may add"). The characters do not: one
of several is picked, which is a radio choice, and slots would only add clutter (a slot to
target, its × and ← buttons, a line on where the next one goes) around one radio group. They are
radio cards (see "The characters' picker"), reusing its items' shape and its `StatTable`.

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
    many (her drones' slots), each press puts in one more (`pressItem`).
  - **The slots are a radio group**: the checked one is the target; a click, a tap or the arrow
    keys choose one (`chooseSlot`: a filled one, or none). An empty slot past the first is
    disabled (slots fill with no gaps). Every edit lets go of the slot chosen.
  - A slot's **×** button empties it (`removeFromSlot`); the focus goes back to the slot. Its
    **←** button moves its item to the slot before (`swapSlots`), where places mean something
    (`ordered`): her second weapon onto key 1. Its words (`PickerText.move`) are needed only
    there: a kind whose places mean nothing (her drones) gives none, and no ← is drawn.
  - **A status line** (`role="status"`, the slots' description) says where the next item goes, or
    what is wrong with the pick (`PickProblem`: a key, a count, the items' labels joined by
    `Intl.ListFormat`). A screen reader hears each change.
- **What a card may add** (phase 6 of the drone plan, for her drones; her weapons' cards set none
  of it, so they are as they were, a button then a stat table, which a test holds):
  - **What it does**: an item's `lines` (keys of `src/locales/`, a line each), a list under its
    numbers, past a rule.
  - **Its letter**: the picker's `letterTiles` puts each item's first letter on a tile beside the
    rest of its card (`LetterTile`, 64 by 96 CSS px, the shape and size of a character's card
    without a portrait), `aria-hidden`.
- **Not a react-hook-form form** (the owner's choice): the pick is one value changed by buttons,
  not fields typed in, and its rule is `loadoutProblems`, not a zod schema (a resolver would only
  wrap it). As the settings' `ChoiceGroup`, a choice applies as it is made. The pick is parsed by
  the zod schema where it is kept (`infra/`).
- **Accessibility**: native radios and buttons; a card's button names its weapon and the keys it
  is on ("Laser Key 2"), pressed while carried (`aria-pressed`, only where an item is in one slot);
  a drone's names its type and the slots it fills ("Sentinel Slot 1 Slot 2"), never pressed (a
  type is in as many slots as she likes); after the button a screen reader reads the card's
  numbers (a description list) and then, for a drone, what it does (a list); the letter tile is
  hidden from it. The icon buttons have labels; focus rings on the slot, the card and each button;
  44 px targets on the slots and their buttons, a whole card on the catalog.

## Her weapons: the adapter

- **`weaponCatalog({ content, character, tuning })`**: her arsenal in its order, each weapon by
  its id and label, in the group of what it fires (`GROUP_OF` over `weaponCategory`: Rifles for
  hitscan and shots, Launchers for rockets and grenades, Energy for a beam; `groupOf` puts what has
  a `throw` in Explosives, the frag grenade, though what it fires is grenades, and what is `planted`
  goes there too, the C4), with its numbers as
  tuned. A weapon of her arsenal with no file is left out.
- **`weaponPickProblems(weapons, { content, character })`**: `loadoutProblems` (the one rule)
  worded for a player (`WEAPON_PROBLEM_KEYS`): none picked, over her cap (counting it), not hers,
  on two keys, two beams, a character that cannot be played. Her drones' problems are left out:
  they are the Drones section's (`dronePickProblems`). The keys are `none_picked` and
  `over_cap`, not `too_few` and `too_many`: a key ending in a plural form's name is read as that
  form by the locale test.
- **`WeaponStep`**: her keys as slots under `loadoutRulesOf(character).weapons`, her arsenal in
  the picker, the problems, and her words (`loadout.weapons.*`, `loadout.group.*`).

## Her weapons' numbers

**Raw numbers with units, and one derived** (the owner's choice; no bars yet: with one weapon in
most groups, bars against each group's best would all be full). `weaponStats(tunedWeapon(…))`
gives each number a weapon's parts have, so the rows differ by what it fires:

| Row (`WEAPON_STATS`)                 | From                                                               | Shown for                |
| ------------------------------------ | ------------------------------------------------------------------ | ------------------------ |
| Damage                               | `tuning.damage`                                                    | shots, hitscan           |
| Blast damage, Blast radius           | `weaponBlast`                                                      | whatever has a blast     |
| Direct hit bonus                     | `tuning.damage`                                                    | those not on a fuse      |
| Armed in (s)                         | `plant.place` and `plant.arm`                                      | a plant                  |
| Pieces of shrapnel, Damage per piece | `shrapnel`                                                         | shrapnel                 |
| Fuse (s)                             | `grenade.fuse`                                                     | a timed grenade          |
| Grenades per salvo                   | `salvo.count`                                                      | a salvo                  |
| Fire rate (/min)                     | `fire.rate`                                                        | single, automatic, burst |
| Charge time (s)                      | `charge.duration`                                                  | a charge of its own      |
| Damage per second, with reloads      | `sustainedDamage`                                                  | shots, hitscan           |
| Shot speed (m/s)                     | `tuning.speed`                                                     | shots that fly           |
| Range (m)                            | `hitscan.range`, `launcher.range`, `salvo.maxRange`, `plant.reach` | those                    |
| Magazine, Reload (s)                 | `magazine`                                                         | a magazine               |
| Spare rounds                         | `magazine.reserve`                                                 | a reserve                |
| Overheats after, Cools down in       | `heat`                                                             | a heat                   |
| Switch time (s)                      | `switchTimes(switch).equip`                                        | a switch                 |

`sustainedDamage` is a magazine's damage over the time it takes to empty and fill again: its
rounds a fire interval apart (`intervalOf`), then its reload, which begins as the last round
leaves; the next shot waits for both its reload and its interval. Without a magazine, a shot
every interval. As shipped: her assault rifle 132 (25 × 30 over 29 × 0.12 s + 2.2 s), her rocket
launcher 40 blast and 10 direct over 3.5 m, 20 a minute, 60 m; her grenade launcher 100 over 6 m,
6 a salvo out to 20 m; her frag grenade 100 over 5 m, 48 pieces of shrapnel of 20 each, a 2.5 s
fuse, one in hand and 3 spare; her C4 150 over 6 m, armed in 1.5 s, planted within 3 m, back
5 s after it bursts (no fire rate); her laser 4 s before it overheats, 2 s to cool; the PTR41 100, a 1.2 s
charge, 120 m, a magazine of 1 reloaded in 1.5 s (no fire rate nor damage a second: it fires
once its charge is full, not at a rate). A weapon retuned in the editor shows its new numbers:
the screen is given the tuning.

## Her drones

Phase 6 of the drone plan (2026-12-23, the owner's spec): a Drones section under the weapons,
where a player fills her drone slots (2 for Alice and Moltar) with Sentinels, Medics and, since
2026-12-24, Interceptors. Each
character's own loadout still flies two Sentinels, so a player who changes nothing flies what she
flew before. The game has taken a loadout with drones since phase 4, and flown Medics since phase
5: nothing of it changed.

- **When it shows**: from two types of drone (three ship: the Sentinel, the Medic and the
  Interceptor), as the
  Character section shows from two characters, and only for a character with slots
  (`carries.drones` above 0). Otherwise the screen is as it was, and she flies her own drones
  (`startingLoadout`).
- **`droneCatalog({ content, tuning })`**: every type of `content/drones/`, in its order, each by
  its id and label, in the group of its `role`. The groups are `DRONE_ROLES` in their order
  (Assault, Defense, Support, Recon, Heavy, Utility), an empty one left out (`groupsOf`): three
  show now (the Sentinel under Assault, the Interceptor under Defense, the Medic under Support). Each role has a title and a line in `DroneStep`'s words (`PickerText<DroneRole>`, so every
  role must have them), so a new type of any role needs no code. Every type there is may be picked
  by every character who flies drones: there is no list of a character's own.
- **Its numbers** (`DRONE_STATS`, a `StatFields<DroneStats>` built as `WEAPON_STATS` is, and
  `droneStats(kind)`), read through `droneKindsOf({ content, tuning })` (`lib/droneKinds.ts`),
  never a second reading of the file, so an admin's draft shows its numbers. Which rows a type has
  comes from its weapon and `settingsReadBy`:

  | Row                              | From                            | Shown for                                    |
  | -------------------------------- | ------------------------------- | -------------------------------------------- |
  | Damage                           | its weapon's `tuning.damage`    | a type that carries a weapon                 |
  | Fire rate (/min)                 | its weapon's `fire.rate`        | a type that carries a weapon                 |
  | Shot speed (m/s)                 | its weapon's `tuning.speed`     | a type that carries a weapon                 |
  | Range (m)                        | its `tuning.range`              | a targeting that reads it (`nearest`)        |
  | Repair rate (/s)                 | its `tuning.repairRate`         | an ability that reads it (`repair`)          |
  | Repair range (m)                 | its `tuning.repairRange`        | an ability that reads it (`repair`)          |
  | Intercept range (m)              | its `tuning.interceptRange`     | a type with an interceptor                   |
  | Bullets it can stop              | its `tuning.bulletAmmo`         | an interceptor that reads it (`bullets`)     |
  | Bullet recharge (s)              | its `tuning.bulletRecharge`     | an interceptor that reads it (`bullets`)     |
  | Rockets and grenades it can stop | its `tuning.projectileAmmo`     | an interceptor that reads it (`projectiles`) |
  | Rocket and grenade recharge (s)  | its `tuning.projectileRecharge` | an interceptor that reads it (`projectiles`) |

  As shipped: the Sentinel 25, 25 a minute, 60 m/s and 11 m; the Medic 4 a second within 6 m,
  alone; the Interceptor 5 m, 20 bullets at 6 s each and 2 rockets or grenades at 15 s each. A setting every file has but none of a type's capabilities reads (the Sentinel's repair,
  the Medic's range) is not shown: it changes nothing the type does. The rows reuse the weapons'
  words where a number is the same thing (`loadout.stat.damage`, `fire_rate`, `shot_speed`,
  `range`, and the units); Repair rate, Repair range and the unit "/s" are new, and so are the
  Interceptor's five. Digits follow the editor's steps: none for the range (1 m a step) or an
  ammo (a whole count, with no unit), one for a repair, the intercept range and a recharge
  (halves).

- **What it does**, on its card under its numbers: a line for each of its capabilities, by kind
  (`droneLines`: its movement, its targeting, each interceptor, then each ability, as
  `capabilityKinds` gives them). The words are
  `DRONE_CAPABILITY_KEYS`, typed by `DroneCapabilityKind`, so a new kind fails to type-check until
  it has them. The Sentinel: "Circles you", "Shoots the nearest enemy in range", "Lifts you on a
  jump made in the air"; the Medic: "Keeps to a spot above you", "Never shoots", "Repairs you
  while you are hurt"; the Interceptor: "Circles you", "Never shoots", "Stops enemy bullets near
  you", "Stops rockets and grenades near you".
- **Its letter**: a tile with the first letter of its label (content, not translated),
  `aria-hidden`, the shape of a character's without a portrait (`LetterTile`, which the
  characters' picker uses too). No drone has a picture, and no file was added.
- **`dronePickProblems(drones, { content, character })`**: `loadoutProblems`' drones part (the
  one rule), worded for a player (`DRONE_PROBLEM_KEYS`, by a slot's check): mostly a slot left
  empty by a × ("Pick a drone for every slot: you need them all to play."); also more than her
  slots and a type there is not, which only a pick kept from before could have, and
  `startingLoadout` repairs. A type in many slots is no problem (a bag). A character there is not
  is said by her weapons' problems. The keys are `unfilled` and `over_slots`, not `too_few` and
  `too_many`: a key ending in a plural form's name is read as that form by the locale test.
- **`DroneStep`**: a heading ("Your drones"), a line ("Pick 2 drones to fly with you. A type can
  fill more than one slot.", with one and other plural forms), then `SlotPicker` as it is, under
  `loadoutRulesOf(character).drones` (as many as her slots, no fewer, a type more than once,
  places meaning nothing), with `letterTiles`. So a press fills the target slot (the chosen one,
  else the first empty, else the last), a slot's × empties it, and there is no ← button. Its words
  are `loadout.drones.*` ("Your drone slots", "Slot 1", "The next drone you pick goes in slot
  2.") and `loadout.role.*`. It keeps no pick of its own, and is keyed by the character, as
  `WeaponStep` is (`drones:<id>`, as the two are siblings), so the slot chosen is let go of on a
  switch.
- **`dronesCounted(drones, { content })`**: the types of a pick in the content's order (not the
  pick's: places in it mean nothing), each with how many slots it fills: the bar's sentence (see
  "The flow at `/`").

## The characters' picker

Phase 5 of the owner's character system (2026-12-22) built it in this module; phase 6
(2026-12-22) put it on the screen at `/`, above the weapons, from two characters (see "The flow
at `/`"); phase 7 (2026-12-23) showed the one picked large, his whole body, and made the cards
small.

- **Their numbers** (`CHARACTER_STATS`, a `StatFields<CharacterStats>` built as `WEAPON_STATS`
  is): Health (no unit, 0 digits), Run speed and Walk speed (m/s, 1 digit), from
  `characterTuningOf({ tuning, character })`, never from a second reading of the file, so a
  character retuned (an admin's draft) shows his new numbers. As shipped: Alice 100, 6 and 3;
  Moltar 125, 5.4 and 2.7 (5,4 in Spanish and Russian: `StatTable` writes the player's digits).
- **The catalog** (`characterCatalog({ content, tuning })`): every character of
  `content.characters`, in order, each by its id, its label (content, not translated) and its
  numbers. Its items are a `CatalogItem` without a `category` (`CharacterItem`): a single group
  would only be noise, so there is no `Catalog`.
- **`CharacterPicker`** (`content`, `tuning`, `value`, `onPick(id)`, `labelledBy`, `portraits`;
  controlled, a choice applies as it is made, no react-hook-form, as with her weapons):
  - **The one picked, shown large** (`Showcase`, phase 7, at the owner's asking: a first take had a
    64 px head and shoulders on each card, and they asked for the character's whole body, as a
    game's character screen shows him): a `figure` named by his name (its `figcaption`, over him,
    the figure `aria-labelledby` it), his whole body (`h-80`, 320 CSS px; `h-56` on a phone) with a
    soft shadow under his feet on a faint radial light (tokens: `from-muted to-card`), and beside
    him a box with his numbers (`StatTable`; under him on a phone). It fades in afresh on each pick
    (`motion-safe`: none for a player who asks for less motion).
  - **The cards** (the radio group): native radios in a group named "Character"
    (`loadout.character.title`), a `fieldset` with the radiogroup role, its legend the name; given
    `labelledBy` (the id of a heading over it, as the settings' `ChoiceGroup` takes one), the
    heading names it and there is no legend, so the screen says "Character" once. Each card is a
    `<label>` round its radio, so a click or a tap anywhere on it picks it: his whole body small (96
    CSS px high), his name under it, a check in its corner. The radio is named by the name alone and
    described by his numbers (a `StatTable` on the card, `sr-only`: the showcase shows the picked
    one's), so a screen reader hears them as the arrows move.
  - Tab reaches the checked one, and the arrow keys move between them and pick, as radios do;
    the showcase follows at once.
  - The picked card has a check in a filled circle (an empty circle on the others), not only its
    colour; every card has a focus ring and is over 44 px tall.
  - **Where they sit**: on a wide screen (from `lg`) the cards are a column left of the showcase
    (cards, him, his numbers: a character screen's three parts), scrolling past 448 px; on a
    narrower one they are a row under him, scrolling sideways past what fits (his numbers beside him
    from `sm`, under him on a phone).
  - **His portrait** (`portraits`, an id → URL map, `{}` if not given): one file, 512 × 768, shown
    large and on his card, `alt=""` (his name says who he is), with its `width` and `height` (two to
    three) so nothing moves as it arrives, and not lazy (a few small files, on screen as it opens).
    A character without one has a tile of the same shape with the first letter of his label
    (content, not translated), `aria-hidden`, in both places. The screen passes them
    (`LoadoutScreen`'s `portraits`), and `Home` hands it `PORTRAITS` (`game/infra/portraits.ts`:
    every `src/modules/game/assets/portraits/<id>.webp`, by its id): the loadout imports nothing of
    the engine nor of `game/infra`, and its tests hand made-up URLs, or none. A portrait is a file
    named by his id, not content: his file does not name it, so the content's hash, the levels'
    versions and the game server's bundle are the same with one or none. The workbench's Fit tab
    makes them, as the game draws him, his weapon lowered (see [docs/workbench.md](workbench.md)).
    Nothing else shows them: not online, not the HUD, not the editor.
  - It shows whatever it is given; the screen shows it only from two characters.
- **Each character keeps his own weapons**: `useLoadoutPick` gains `pickCharacter(id)`. A switch
  opens on the new one's kept pick, or what of it still passes, else his own
  (`startingLoadout` with `readPick(id)`), never the weapons of the one before; the one already
  picked changes nothing. `pickWeapons` saves under the character on screen. The hook opens
  on the character it is given: `Home` gives the screen `startingCharacter({ content, saved })`
  (the one picked last while the content has him, else `defaultCharacter`) each time it shows.

## The pick, kept

- **In this browser now, on the account later, in the same shape** (`infra/loadout.schema.ts`):
  `{ version: 1, character?: <id>, picks: { <character id>: { weapons: [...], drones?: [...] } } }`
  under `loadout-picks`. A pick is her `DefaultLoadout` (the character is its key) and
  `readPick` gives a `SavedPick` (the schema's type). Ids are 1 to 64 characters, 16 weapons and
  16 drones at most.
- **Her drones** (phase 4 of the drone plan) are a field a pick may leave out, in version 1, as
  `character` is: a pick saved before them reads as none picked, and the screen opens with her
  own. A list that does not parse (not an array, a bad id, past 16) is also none picked and
  loses nothing else (`.catch(undefined)`): her weapons are kept. `savePick` writes them, and
  `pickWeapons` keeps them as it changes her weapons. Since phase 6 a player picks them:
  `useLoadoutPick`'s `pickDrones(drones)` shows them at once and keeps them (`savePick`), her
  weapons left as they are. Each character keeps his own drones, as he keeps his weapons:
  `pickCharacter` opens on his kept pick, or his own (`startingLoadout`). The code deployed before them reads a pick
  with them (its pick is a `z.object`: a test holds that with a copy of its schemas), and its
  `savePick` writes one without them, which only means flying her own.
- **The character picked last** (`character`, phase 5 of the character system) is a field a
  value may leave out, in version 1: a new version would have thrown away every player's saved
  weapons. `readLastCharacter` parses it apart from the picks, so a bad one (not 1 to 64
  characters) is no character and loses nothing else; a value without it is no character. It is
  written only as a character is picked (`saveLastCharacter`), and `savePick` keeps it as it
  writes. Both versions of the code read both shapes: the code before it reads a value with it
  (its envelope is a `z.object`, which ignores a field it does not know: a test holds that with
  a copy of its schemas), and its `savePick` writes one without it, which only means opening on
  the first character. A player writes it by picking a character on the screen.
- **Read and parsed, never trusted** (`readPick`): nothing kept, no JSON, another version (older
  or newer) or a pick that does not parse is no pick; one character's bad pick loses that pick
  alone (`storedPicksSchema` leaves each unread until asked). Reading never writes.
- **Saved on each change** (`savePick`, through `useLoadoutPick`), even a pick of none, beside the
  other characters' picks that still parse. A version this code does not know is written over.
- **What the screen opens with** (`startingLoadout`; the owner's choice: keep what still passes):
  her kept pick, each weapon in order kept while `loadoutProblems` finds nothing wrong but too
  few (`keptLoadout`: a weapon gone from her arsenal, one past a lower cap, one on a second key, a
  second beam are dropped); with nothing left, or nothing kept, her own loadout held the same way.
  Each part is held on its own, so a bad part never loses the other: her drones the same way as
  her weapons (a type gone from `content/drones/` dropped, past her slots trimmed), and, as her
  drones are always all of her slots, too few kept is her own. So what it gives always passes
  for her drones, and Start plays a kept pick whose drones went bad (a test says so).
  Her file's own is two since phase 5 (the assault rifle on 1, the rocket launcher on 2), within
  her cap, so a player with no pick opens with it whole; until then it was her four, and this
  repair kept her first two. A character there is not has no pick. With none of her own passing
  either, the screen opens empty and says so. The character it opens on (`startingCharacter`):
  the one picked last while the content still has him, else the first.

## The flow at `/`

Phase 5 (the owner's choices: a visit is a page load; Start focused; Change weapons from the menu
ends the run; the admin's screen reads their draft). Phase 6 of the character system (2026-12-22;
the owner's choices: one screen, Character above Weapons, no steps; the picker and "You play …"
only from two characters; the arrows are the radio group's; "Change loadout") put the characters
on it.

```
src/modules/home/
  lib/visit.ts                 # Visit (the setup screen, or a game with its loadout): NEW_VISIT,
                               #   startGame, changeLoadout, playedLoadout
  components/Home.tsx          # Home: loading, the landing page, or PlayerVisit (one a player)
src/modules/game/infra/loadEngine.ts # loadEngine, preloadEngine: the engine fetched while she picks
```

- **A visit is a page load** (`lib/visit.ts`, pure): `Home` keeps one for the signed-in player
  (`PlayerVisit`, keyed by their uid), and it starts on the screen. A reload, or another player
  signing in, shows the screen again, on the character picked last and his last pick, kept in
  this browser.
- **One screen, no steps**: the bar at its top; under it, from two characters, the **Character**
  section (an h2 "Character", the line "Each character keeps the weapons you picked for them.",
  then `CharacterPicker`, which the h2 names: `labelledBy`, so the word shows once); then the
  **Weapons** section (`WeaponStep`); then, from two types of drone and for a character with
  slots, the **Drones** section (`DroneStep`, phase 6 of the drone plan: see "Her drones"), while
  which the Character section's line is "Each character keeps the weapons and drones you picked
  for them.". With one character the screen is as it was before phase 6 of the character system.
  There is no step bar.
- **The screen's bar** (`LoadoutScreen`, given `onStart`): at its top, kept in view over a long
  catalog and wrapping on a phone, its title ("Loadout"), who plays and what he carries ("You
  play Moltar with Assault rifle and Grenade launcher.", `loadout.setup.playing`: the name is
  content, not translated, and the weapons are joined by `Intl.ListFormat`; with one character,
  "You carry Assault rifle and Rocket launcher."), and while the Drones section shows, a second
  sentence on her drones ("Drones: Sentinel ×2." or "Drones: Sentinel and Medic.",
  `loadout.setup.drones`: the types in the content's order, `dronesCounted`, each with ×n where it
  fills more than one slot, a no-break space before the × so a name keeps its count as the line
  wraps, joined by `Intl.ListFormat`); or, in red, what is wrong with the pick, in place of both
  sentences (her weapons' problems first, then her drones'); and **Start**.
- **A switch applies at once** (`useLoadoutPick`'s `pickCharacter`): the Weapons section shows
  the new character's arsenal and cap, and the Drones section his slots, with his kept pick (or
  what of it still passes, else his own). Each is keyed by the character, so the slot chosen in it
  is let go of. The arrow keys
  switch inside the Character group, as radios do, and the Weapons section follows: there is no
  key handler over the screen (her keys' slots are radios too, and their arrows are theirs).
- **The character played last**: each time the screen shows (the first time in a visit, after
  Change loadout, and as an admin's screen takes a player's place when their role arrives),
  `Home` hands it `startingCharacter({ content: CONTENT, saved: readLastCharacter() })`, read as
  it opens: the one picked last while the content has him, else the first. A reload opens on
  him. Nothing is a constant there any more (the first character was, until phase 6).
- **Start, focused**: it takes the focus as the screen opens, so Enter starts. Enter on a focused
  card or slot still does what it does there: there is no key handler over the screen. Start
  plays the pick while `loadoutProblems` finds nothing wrong with it (`startable`, `lib/start.ts`);
  otherwise it is `aria-disabled` (still in the tab order, still described by the line that says
  why), and pressing it moves the focus to the first slot of the first section with a problem:
  key 1's slot for her weapons, the Weapons section's first radio, reached through its `ref`
  (until phase 6 it was the screen's first radio, which from two characters is a character's);
  for her drones (her weapons passing), her first drone slot, the Drones section's first radio
  (phase 6 of the drone plan). Each is in its slots' group, which its status line describes.
- **The game plays the pick** (`GameView`'s `loadout`), and takes the focus as it mounts, before
  the engine has loaded; Enter on it takes the mouse as a click does, so Enter on the screen, then
  Enter in the game, plays without the mouse. The game plays the pick's character: his model,
  his numbers (the HUD's max is his health, "of 125" for Moltar) and his weapons (phase 4 of the
  character system). Restart and Play again keep the pick.
- **Change loadout** (`GameView`'s `onChangeLoadout`, which Home gives; the game imports nothing
  of the loadout; "Change weapons" and `onChangeWeapons` until phase 6, its keys now
  `game.exit.change_loadout` and `game.pause.change_loadout`): on the exit screen beside Play
  again, and in the pause menu between Restart and Exit game. It shows the screen again, on the
  character picked last, Start focused. From the menu it ends the run as Exit game
  does (`exit`: the API's ranking reads no ending). Start then always begins a new game and a new
  run, whether the pick changed or not.
- **The admin's game**: the same screen and the same cap. `AdminGame` stays mounted while the screen
  shows, so their draft is read once a visit, and `EditableGame` is handed the screen as a render
  function (`setup`), which it calls with the editor's tuning: the screen's numbers, the
  characters', the weapons' and the drones', are their draft's (`Home`'s screen takes the whole
  `Tuning`). After Start, the
  game with the studio's tools, as before. The studio imports nothing of the loadout: Home hands it
  the screen.
- **Online plays the last pick**: the lobby says what it is, with "Change loadout" opening this
  screen (its button says "Use this loadout"), and a room's link joins with it. Nothing changes it during a
  match. The server checks it as the game does (`playedLoadout`), and plays the character's own in
  place of one she may not have (see [online-matches.md](online-matches.md)).
- **The leaderboard doesn't change**: one board per level, no character nor drone recorded.
- **The engine is fetched while she picks** (`preloadEngine`): once the screen shows and the
  browser is idle, `createGame`'s chunks (three.js, Rapier) are fetched, so the game starts sooner
  after Start. They are not in the first page load. `loadEngine` is the one way to them, for
  `GameView` and the workbench's Arena and Camera tabs.
- **Accessibility**: Start is a button 44 px high, named "Start" and described by the bar's line
  (who plays and what, her drones, or what is wrong); the Character section's h2 names its radio
  group;
  `aria-disabled` rather than `disabled`, so a keyboard reaches it and hears why; the focus goes to
  Start as the screen opens, and to the game as it mounts. The game's description
  (`game.view.label`) begins "Game. Click it or press Enter to take the mouse: …", and the pointer
  is locked only on a click or Enter on the game.

## How it grows

- **Characters**: on the screen since phase 6 of the character system (radio cards, not a
  slot, see "The characters' picker"), above Weapons, from two characters. A new character is a
  new file ([docs/game/content.md](game/content.md)): his card, his numbers and his own weapons
  come with it, with no change here. His portrait too: a file named by his id in
  `src/modules/game/assets/portraits/`, from the workbench's Portrait button; until it is there,
  his card and the showcase have his letter (phase 7). Past four or so, the column of cards
  scrolls (a wide screen) and the row scrolls sideways; past about a dozen, they would want
  groups, as her weapons have.
- **Drones**: on the screen since phase 6 of the drone plan, a section (see "Her drones"). A new
  type is a new file: its card, its group, its numbers and its lines come with it, with no change
  here, unless it brings a new kind of capability (`DRONE_CAPABILITY_KEYS` then fails to
  type-check until it has words) or a number no row shows (a row of `DRONE_STATS`). More slots (a
  rank, later) need nothing here either: they are `loadoutRulesOf`'s. Pictures of drones would
  take the letter tile's place, as a character's portrait does.
- **Bigger catalogs**: the cards are not virtualized; past about 50 items, they should be.
- **More steps**: none so far. The characters went on the same screen as a section, not a step
  (the owner's choice, phase 6 of the character system), Start staying in the bar above them.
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

Phase 5 of the character system, `main` before and after, measured the same way: the JS a
player's first page loads grew by 222 bytes gzipped, from 317.1 KB to 317.3 KB (22 files each),
all of the build's JS from 2,333.3 KB to 2,333.5 KB. The picker and its stat table are in no
chunk (nothing imports them until phase 6); what grew is the i18n chunk (97 bytes: the four
new keys, in the three languages it holds) and the routes' chunk (132 bytes: the screen's hook
and storage, with `pickCharacter` and the last character).

Phase 6 of the character system, `main` before and after, measured the same way: the JS a
player's first page loads grew by 676 bytes gzipped, from 317.3 KB to 317.9 KB (22 files each),
all of the build's JS from 2,333.5 KB to 2,334.2 KB. Three chunks grew, all on the first page:

- the routes' chunk, by 515 bytes (9,452 to 9,967): the picker enters it (`CharacterPicker`,
  `characterCatalog` and `CHARACTER_STATS`), with the Character section, the bar's sentence and
  `startingCharacter` in `Home`;
- the i18n chunk, by 90 bytes: the two new keys in the three languages it holds, less lucide's
  check icon, which left it;
- `index`, by 71 bytes: that icon. It was on the first page already, in the i18n chunk; now
  that the routes' chunk uses it too (the picked card's check), the bundler puts it in the chunk
  both read.

No dependency was added.

Phase 7 of the character system (portraits), `main` before and after, measured the same way: the JS
a player's first page loads grew by 769 bytes gzipped, from 317.9 KB to 318.7 KB (22 files each),
all of the build's JS from 2,334.2 KB to 2,337.6 KB (57 files to 58). On the first page:

- the routes' chunk, by 757 bytes (9,967 to 10,724): `PORTRAITS` (the two pictures' URLs, by id),
  the showcase and the cards' picture or letter;
- `index` by 9 bytes and `badge` by 3: the names of the chunks they import, whose hashes changed,
  and nothing else;
- the stylesheet, by 661 bytes (the showcase's and the cards' classes: its radial light, its fade,
  the column and the row).

**The pictures** are files of their own, 16,190 bytes (Alice's; 14,994 since her model of
2026-12-30) and 21,696 (Moltar's; 21,090 since), 37.9 KB together then (a WebP is not gzipped
again), in `dist/client/assets/` with a hash in their names. The shell names neither: no preload.
They are fetched when the screen shows, once a player is signed in, not on the landing page; each is
fetched once, for his card and the showcase both, and the browser keeps them after that. The first
take (head and shoulders, 256 px) was 13.4 KB together.

**The workbench, apart** (an admin's chunks, never a player's): its chunk grew by 1,258 bytes
(29,064 to 30,322: the Portrait button's result, `usePortraitShot`, `savePortrait`,
`portraitWrite`), the Fit preview's by 426 (7,880 to 8,306: the capture), the studio's shared chunk
by 902 (69,698 to 70,600: the twelve new keys in its three languages), the budgets' by 16 (the
portrait's), and the framing is a chunk of its own, 153 bytes (`portraitView` and the picture's
size, which the tab and the preview both read). No dependency was added.

Phase 6 of the drone plan (the Drones section), `main` before and after (`pnpm build`; the
scripts and module preloads the shell names, each gzipped, counted afresh: this count gives
`main` 455.9 KB, so it is not to be set beside the figures above). The JS a player's first page
loads grew by 2.8 KB gzipped, from 455.9 KB to 458.7 KB (23 files to 24); all of the build's JS
by 3.4 KB (2,405.7 KB to 2,409.1 KB).

- **`droneKindsOf` is in a module of its own, `lib/droneKinds.ts`** (a chunk of 235 bytes, shared
  with the engine). The screen first imported it from `lib/game.ts`: the engine uses the whole of
  that module, so the bundler put it whole (14.6 KB) in a chunk the two shared, in the first page,
  and the first page grew by 17.3 KB. With the move, `lib/game.ts` is back in the engine's chunk
  alone, which a player fetches while she picks (`preloadEngine`).
- The i18n chunk, by 1.5 KB: the 34 new keys in the three languages it holds.
- The routes' chunk, by 966 bytes: the section, the catalog, its numbers and the letter tile.
- `badge`, by 22 bytes; the stylesheet by 13. No dependency was added.

Milestone 2 of the explosive system (the frag grenade's card, and what else of it is on the first
page), `main` before and after, counted afresh again: the JS a player's first page loads grew by
2,946 bytes gzipped, from 342,781 to 345,727 (23 files each). That is the grenade's file, the
schema and the checks of its throw and its shrapnel, its three groups of tuning, and the eight new
keys in three languages. No dependency was added.

Milestone 3 of the explosive system (the C4's card), `main` before and after, counted afresh again:
the JS a player's first page loads grew by 3,145 bytes gzipped, from 345,851 to 348,996 (23 files
each). Most of it is the content chunk (the C4's file, a good part of that its `notes`, and the
schema, the checks and the tuning of its plant), then the i18n chunk (four new keys and one reworded
in three languages). No dependency was added.

## Tests

- `lib/picker.test.ts`: the made-up catalog of 40 (groups, `itemOf`), the target slot, pressing
  into her keys (fill, replace the last, take out, the slot chosen, moves) and into bays (repeats,
  no toggle), never past `max` nor an item in two slots.
- `lib/weaponStats.test.ts`: each kind's numbers on the fixtures (gun, hitscan rifle, launcher,
  salvo, grenades at a rate, a thrown grenade, laser with and without heat, a switch, a retuned gun),
  `sustainedDamage`'s arithmetic, the table's rows (each once, each some weapon's, named in every
  language).
- `lib/weaponCatalog.test.ts`: her arsenal as a catalog, its groups, its numbers as tuned, a
  missing file; every problem worded.
- `lib/droneStats.test.ts` (phase 6 of the drone plan, on `TEST_MEDIC_CONTENT`): the Sentinel's
  four rows and the Medic's repair alone, as tuned; no weapon's rows for a type with none; a
  range, a damage, a speed and a rate retuned; a setting no capability reads left out; a type
  that both aims and repairs; the table's rows (each once, each some type's, named with their
  units in every language).
- `lib/droneCatalog.test.ts`: every type in its order, grouped by role in the roles' order, an
  empty role left out (with a third, made-up type of another role); each type's numbers as tuned
  (a range retuned shows); its lines by kind, and words for every kind in every language; the
  types of a pick counted in the content's order; every problem worded (a slot empty counting her
  slots, too many, a type there is not), none for a bag, none for a character there is not.
- `lib/startingLoadout.test.ts`: what is kept of a pick, and what the screen opens with (her own
  whole; one over her cap held to it); her drones (an old pick's are her own, kept ones, trimmed,
  too few or gone keeping her weapons, always passing); the character it opens on (kept, gone,
  none).
- `lib/characterCatalog.test.ts`: the characters' rows (each once, named in every language),
  their numbers on the fixtures, a character retuned, the catalog in order.
- `lib/start.test.ts`: the pick Start plays, and none for each kind of problem (her drones'
  included); a kept pick whose drones went bad still starts, on her own.
- `home/lib/visit.test.ts`: a visit's screens, and the loadout played.
- `infra/loadout.storage.test.ts`: parsing, reading per character, saving beside the others,
  another version, no storage; the character picked last read and saved, the picks left alone,
  a value in the old shape, a bad value, another version, and a value with it read by a copy of
  the schemas of the code deployed before it; her drones in a pick (an old pick, 16, a bad list
  read as none with her weapons kept) and read by the code deployed before them.
- `hooks/useLoadoutPick.test.ts` (`TEST_TWO_CHARACTERS`): the character given first whoever was
  picked last; switching back and forth brings each his own weapons, never the other's, and
  keeps both; the one picked again changes and keeps nothing; her drones kept as her weapons
  change. Since phase 6 of the drone plan (both types of drone): her drones picked shown and kept
  with her weapons as they were; each character's own drones, switching back and forth; her
  drones read back as the screen opens again.
- `components/CharacterPicker.test.tsx`: through the DOM with `user-event`: the group and which
  radio is checked, the group named by `labelledBy` (no legend then), the numbers describing it, the
  check, a click on a name, a tap on the numbers, Tab and the arrow keys, her alone, a character
  retuned, Spanish and Russian digits. Since phase 7: the one picked shown large (a figure named
  by his name, his numbers in it, none for the others) and following a pick; a portrait given
  (its URL on his card and, once he is picked, large; `alt=""`, 512 by 768, not lazy, before his
  name, the radio's name and description as before); the letter tile for one without, on his
  card and large (hidden from the accessibility tree, no picture); a tap on his picture picking
  him (it was a tap on his numbers, which are on the card no more but for its description); a
  character retuned and the Russian digits read in the radio's description.
- `components/SlotPicker.test.tsx` (the made-up kind with words of its own) and
  `components/LoadoutScreen.test.tsx` (`TEST_CONTENT`): through the DOM with `user-event`,
  mouse and keyboard (Tab, Enter, Space, the arrows), the kept pick, Spanish; Start focused,
  described by what she carries, Enter starting with the pick, and with none `aria-disabled`, its
  press focusing key 1. On `TEST_TWO_CHARACTERS` (phase 6): no Character section with one
  character; with two, the section above her weapons and its group named once, by its heading;
  a switch bringing his own weapons, then hers back, each kept; the key chosen let go of on a
  switch; the arrow keys switching, the weapons following; the bar's "You play …"; Start playing
  the character picked; the character it is given opened on; and Start with nothing picked
  focusing key 1's slot, not a character's radio. Since phase 7: the portraits it is given
  handed to the cards, his letter for one without. Since phase 4 of the drone plan: a kept pick
  flying a type there is not starts with her own drones. Since phase 6 of the drone plan
  (`TEST_TWO_CHARACTERS` with `TEST_MEDIC_CONTENT`'s two types, each query inside the Drones
  section): no section with one type, nor for a character with no slots (who plays with none);
  with two, the section under her weapons, her four slots filled with her own, two groups, the
  Character section's new line; each type's letter, numbers as tuned and lines; a card's button
  named by its type and its slots, never pressed, and a weapon's card as it was (a button, then a
  stat table); a press filling the last slot, a chosen slot taking the next press; a × leaving
  too few, its status line and the bar's red line saying so, Start dimmed and taking her to her
  first drone slot, the next press filling the empty one; her weapons' problem said first and
  focused first, then her drones'; the bar's ×4, then "×3 and"; the list in Spanish and Russian;
  her drones kept and opened on again; each character's own drones on a switch; Start playing the
  drones picked. `SlotPicker.test.tsx` (the made-up kind): no words for a move needed where none
  is drawn; an item's lines under its numbers, and none for an item without; each card's letter,
  hidden, its button named as before; no letter and no lines where the kind gives none.
- `home/components/Home.test.tsx` (the shipped `CONTENT`: Alice and Moltar, the Sentinel and the
  Medic; since phase 6 of the drone plan the bar it reads on a reload ends "Drones: Sentinel
  ×2."): the screen first
  (Start focused, the engine preloaded), Enter starting the game with the pick, Change loadout
  back to the screen and a new pick played, a reload on the last pick, another player's own
  screen, the admin's screen on their draft's numbers and the draft read once through Change
  loadout. Since phase 6: Moltar picked, then Start, playing his own loadout; Change loadout
  opening on him; a reload opening on the last character picked; the admin's screen showing
  their draft's numbers for Moltar (150 health). Its stand-in `GameView` shows who plays. Since
  phase 7: each shipped character's card shows his portrait (`PORTRAITS`), and Alice's is shown
  large.
- The portraits' own tests (phase 7), outside the module: `game/infra/portraits.test.ts` (each file
  named by a shipped character's id and nothing else in the folder; `PORTRAITS` has Alice's and
  Moltar's), `game/infra/assetFacts.test.ts` (`portrait` the kind of `portraits/<id>.webp`; each
  under its budget, all inside the content's), `game/lib/budgets.test.ts`; and the workbench's:
  `studio/lib/portrait.test.ts` (the framing, for 1.8 and 1.6 m),
  `studio/infra/portraitWrite.test.ts` (a character's id only, WebP only, the budget, the path),
  `contentRoute.test.ts` (the route under `/__content`), `contentSave.test.ts` (the request) and
  `FitTab.test.tsx` (the button for a character and none for an enemy, taken and saved, its size, a
  PNG refused, a download outside `pnpm dev`).
- `game/components/GameView.test.tsx` (the focus as it mounts, Enter taking the mouse but not
  once taken; Change loadout from the menu ending the run as `exit`, and from the exit screen;
  none without `onChangeLoadout`), `PauseMenu.test.tsx`, the studio's `EditableGame.test.tsx`
  (the screen in the game's place with the editor's tuning, its pick played after) and
  `lib/arena.test.ts` (`arenaLoadout`).

## Seen in a browser

A scratch page (the real `LoadoutScreen` on `CONTENT` and `DEFAULT_TUNING`, in headless Chrome):
at 1280 × 900 light and at 390 × 844 with touch, in English and in Russian in the dark theme.
With nothing kept it opened on the assault rifle and the rocket launcher; a click on the laser
put it on key 2, ← put it on key 1, a reload kept it; Tab reached the slots' buttons and the
cards with a ring on each, Enter emptied a key; emptied, it said "Pick a weapon: you need at
least one to play."; a tap on the grenade launcher's numbers (not its name) picked it.

Phase 5's flow: a scratch page mounting the real `Home`, with a stand-in Firebase user (and, for the
admin, a stand-in API with their account, a draft and runs), the real game with its enemies frozen;
headless Chrome, muted. As a player: the screen opened with Start focused and "You carry Assault
rifle and Rocket launcher."; Enter started a game of those two (the bar's two slots), the focus on
the game, and Enter on it took the mouse. The pause menu read Resume, Restart, Change weapons
(Change loadout since phase 6 of the character system), Exit game; Restart and Play again kept the
pick. Change weapons from the exit screen brought the screen back, Start focused; the laser picked
onto key 2 was played; Change weapons from the menu did the same. A reload opened the screen on the
last pick. With none picked, Start was dimmed, the line said why in red, and pressing it focused
key 1. As the admin: the screen showed the draft's numbers (the assault rifle's damage 31), Start
opened the game with the Editor and Physics debug buttons, and Change weapons from the menu ended
the run as `exit` and showed the screen without reading the draft again. At 390 × 844 in Russian,
the bar put Start under the line.

The characters' picker (phase 5 of the character system): a scratch page mounting the real
`CharacterPicker` with `useLoadoutPick` and `WeaponStep` below it, on `CONTENT`, then on a
retuned tuning, in headless Chrome, muted; at 1280 × 900 light, at 390 × 844 with touch, and in
Russian in the dark theme. With nothing kept it opened on Alice (100, 6 m/s, 3 m/s) with the
assault rifle and the rocket launcher. Tab reached her radio, its card ringed; the arrows
switched to Moltar and back, each picked as the focus moved, Moltar bringing his own (the assault
rifle and the grenade launcher). A click on the laser put it on his key 2; a click on Alice's
card brought hers back, a click on Moltar's run speed brought his with the laser still on 2. A
reload opened on Moltar (`startingCharacter`). The retuned draft showed his 150, 4.8 and 2.4
m/s. On the phone the cards stacked, and a tap on Alice's health picked her. In Russian his
speeds read 5,4 м/с and 2,7 м/с.

Phase 6 of the character system: the same scratch page (the real `Home`, a stand-in Firebase
user, for the admin a stand-in API with their account and a draft retuning Moltar to 150 health,
4.8 and 2.4 m/s; the real game, its enemies frozen), headless Chrome, muted; at 1280 × 900
light, at 390 × 844 with touch, and in Russian in the dark theme. As a player, with nothing
kept: the screen opened with Start focused, "Character" then "Your weapons", the radio group
named by the h2 and no legend, Alice picked, and "You play Alice with Assault rifle and Rocket
launcher.". A click on Moltar's card brought his assault rifle and grenade launcher and "You play
Moltar with Assault rifle and Grenade launcher."; from Alice's radio, the right arrow picked him
the same way and the left arrow brought hers back. Start with him: his exosuit body, the HUD at
"of 125", his two weapons on keys 1 and 2; he walked at 2.69 m/s and ran at 5.39 (measured from
the camera's place each frame). Restart and Play again kept him. Change loadout from the exit
screen and from the pause menu (Resume, Restart, Change loadout, Exit game) brought the screen
back on him, Start focused. Alice picked, then Start: her body, "of 100", the assault rifle and
the rocket launcher, walking at 3.0 m/s. After Moltar was picked, a reload opened on him. With
his two keys emptied, Start was dimmed (`aria-disabled`, half opacity), the line said "Pick a
weapon: you need at least one to play." in red, and pressing Start focused key 1's slot ("Key 1
Empty"), not his radio. As the admin: Moltar's card showed the draft's 150, 4.8 m/s and 2.4 m/s
(and the assault rifle the draft's 31), and his game was made with them: "of 150", 4.8 m/s
running, 2.4 walking after a Restart; the draft was read only as the screen first showed (twice,
React's StrictMode in dev), never after Change loadout. On the phone the cards stacked, full
width, Start under the line, and a tap on Moltar's run speed picked him. In Russian: «Персонаж»
over «Каждый персонаж хранит оружие, которое вы для него выбрали.», "Вы играете за Moltar с
оружием: Assault rifle и Grenade launcher.", his speeds 5,4 м/с and 2,7 м/с, and «Сменить
снаряжение» in the pause menu and on the exit screen.

Phase 7 of the character system (portraits): a scratch Vite config (its own cache, the repository
its root, the project's save plugin) serving two scratch pages, the real `Workbench` and the real
`Home` with a stand-in Firebase user; headless Chrome, muted. In the workbench's Fit tab: Portrait
beside Target in front for Alice and for Moltar, none for the soldier. Each press showed the picture
and its size (Alice 16.2 KB, Moltar 21.7 KB) and "Saved to
src/modules/game/assets/portraits/player.webp." (and `moltar.webp`), written through the dev route;
the page did not reload, and its own list of `PORTRAITS` gained the file. Taken again after walking
with the weapon ready (Alice) and running (Moltar), each was the same bytes. These two were the
shipped files until Alice's new model (2026-12-30). Both were taken again then with the Fit tab's
own code in a scratch page, in the look phase 1 made: hers 14,994 bytes, the same twice, his 21,090.
Before the first two, eight takes compared his weapon lowered or ready, the camera on his left or
his right: lowered, from his right, showed the weapon clearest across the body of both.

At `/`, at 1280 × 900 light, at 390 × 844 with touch and in Russian in the dark theme: Alice shown
large with her name over her and her numbers beside her (under her on the phone), the two cards in a
column on her left (a row under her on the phone), each with the whole body, the name and the check.
Measured with the pictures held back (their requests failed) and then let through, nothing moved:
not the showcase, its picture, its name or its numbers, nor a card, its picture, its name or its
check. A click (a tap on the phone) on Moltar's card picked him and showed him large; the left and
right arrows moved the pick between them, the showcase following.

A throwaway third character (a copy of Alice's file as Zara, order 3; never committed): her card
showed a "Z" on the muted tile, and so did the showcase once she was picked. Portrait in the
workbench saved `zara.webp` (Alice's bytes: the same model and look), and her card and the showcase
showed it, with no code changed. With her file deleted and her picture left,
`game/infra/portraits.test.ts` failed on it; both were deleted.

Phase 6 of the drone plan (the Drones section): a scratch Vite config (its own cache, the
repository's `src` as `@`, the engine swapped for a stand-in with frozen enemies and her
untouchable, the pointer lock stubbed) serving a page with the real `LoadoutScreen` on `CONTENT`,
`DEFAULT_TUNING` and `PORTRAITS`, then the real `GameView` with the pick Start gave; headless
Chrome, muted; at 1280 × 900 and at 390 × 844 with touch, light and dark. With nothing kept, the
bar read "You play Alice with Assault rifle and Rocket launcher. Drones: Sentinel ×2.", and the
Drones section sat under the weapons: "Your drones", "Pick 2 drones to fly with you. A type can
fill more than one slot.", two slots of Sentinels, then Assault (the Sentinel: its S tile, 25, 25
/min, 60 m/s, 11 m, its three lines) and Support (the Medic: its M tile, 4 /s, 6 m, its three
lines). A press on the Medic put it in slot 2, the Sentinel's card badged Slot 1 alone and the
Medic's Slot 2, and the bar read "Drones: Sentinel and Medic."; on the phone the bar's two
sentences wrapped over two lines, Start under them, and the cards kept the tile beside the rest.
Slot 1's × left "Slot 2 Empty" and "Pick a drone for every slot: you need them all to play." in
red, in the slots' status line and in the bar. Enter on Start with a Sentinel and a Medic handed
the game `["sentinel", "medic"]`: the Sentinel lapped her with its cyan ring, and the Medic hung
high over her left shoulder with its green ring.

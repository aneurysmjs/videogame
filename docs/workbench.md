# The workbench (`src/modules/studio/`, `/workbench`)

Moved word for word from [CLAUDE.md](../CLAUDE.md), which keeps the rules most tasks need.

The admin's page for bringing content in, beside the game: a model from Meshy is checked,
fitted and watched in a fight, the camera set up, a level drawn and played, and the laser's
cuts timed on the device, without a line of code. **For the admin only**, as the editor is
(`WorkbenchPage`: `useAdminStatus`, a spinner while it is pending; anyone else gets a line saying
so, and a sign-in button when signed out); the header links to it for the admin. The route is
`src/routes/workbench.tsx` (`ssr: false`). **Save to project only under `pnpm dev`**, as in the
editor.

- **Its own copy of the definitions** (`Workbench`'s `content`), starting as the project's files
  (`CONTENT`), not the editor's draft, which it leaves alone. What it changes shows in the header
  (`ContentActions`: which files differ, Export, Save to project), and is lost on reload.
- **One tab at a time is mounted** (Base UI's tabs unmount the others), so one WebGL context is
  alive; the tabs share one `createAssetStore`, so a file is fetched once across them.
- **Assets** (`AssetsTab`, `lib/assets.ts`): every manifest entry, with its kind, size,
  triangles and its errors and warnings, from `checkModel` over the entry's `inspection` (see
  The manifest) with the clips its definition names now (or `mapClips` for a model nobody uses
  yet, as the intake does). Picking one shows its model (`ModelPreview`), its facts and clips,
  and every check. A bar on top: the first download, the characters from the manifest and the
  sounds measured through the store, against `BUDGETS.content` (the total `pnpm assets` gives).
- **Fit** (`FitTab`, `FitPreview`, `lib/fit.ts`, `infra/fit.schema.ts`): a character or a type of
  enemy, picked by its subject (`{ kind: 'character', id }` or `{ kind: 'enemy', id }`; Alice is
  picked first, `defaultCharacter`; the tab's work is the page's state only, so nothing saved
  under the old `player` subject is left to read), as the
  game draws it (`createFitPreview`: `loadModel`, `fitModel` with the definition's clips,
  `closeHands`, `createAnimator`, `createArmament`, moved by `stepPlayer` on an open floor drawn
  under it), standing, walking, running, backing up, jumping or going down; the weapon lowered,
  ready or aimed at a target to drag (`DragControls`), **the weapon's three points marked** on
  it (`Armament.points()`, in `POINT_MARKS`' colours, seen through the hands, with a legend:
  grip, support, muzzle). Its form is react-hook-form over
  `fitSchemaFor(kind, { clips, weapons })`, sliders (`SettingSlider`) from the game's own rows
  (`fitFields`: the look from `TUNING_FIELDS`, `HOLD_FIELDS`, `WEAPON_FIELDS`), and a picker per
  slot of `CLIP_FILES` from the model's clips (a slot with a file in `animations/` says the file
  wins). **Its Weapon group is the weapon the character carries**: a "Carries" picker (an enemy's one
  line, `weapon`; the player's first weapon of her `loadout`, `carriedWeaponOf`, and picking
  another puts it first, adding it to her `arsenal` when it is not there), and that weapon's bulk and three points, which go into the
  weapon's own definition (`fitWeapon`, `withWeapon`); picking another brings its numbers in
  at once (`weaponChoiceOf`, one `setValue`), and a weapon others carry says so ("Carried by
  Soldier and Runner: a change here changes it for each.", a type of drone named by its label
  too). The picker lists every weapon of `content/weapons/`, the Drone gun included, which no
  hands hold: picked, it is drawn from its look and points as any weapon is (decided on
  2026-12-23, phase 3 of the drone plan: left in the list). **The player's launcher has a hold
  of its own** (its "Hold of its own" group: `ownHold`, `HOLD_FIELDS`' rows, reset to the
  project's, for the first weapon of her `arsenal` with a place in her `holds`, `ownHeldOf`),
  and the preview's "In her hands" picks her weapon or that one. A change is seen on the weapon
  it is about (`shownBy`, pure): moving its hold puts it in her hands, and her hold, her weapon
  or its points put her weapon back. A weapon never moved off her hold stays without a place of
  its own, as it was. An enemy has no hold height (it is its eye, `contentProblems` says so), no
  hold of its own, and walks back at its walk's stride. Every valid
  change becomes the definition (`fitDefinition`: what the form does not hold is kept) and is shown
  at once; `contentProblems`, `clipProblems` and `weaponModelProblems` (a weapon drawn as a model
  not in `assets/weapons/`) over the workbench's definitions are listed above the form. A test holds what the form gives to the definitions' own schemas (the weapon's too), at
  both ends of every row. Each slider resets itself (a weapon's to the project's of that weapon);
  **Reset all**, beside the character picker (which stays in view while the sliders scroll), puts
  the whole character back as the project's files have it, and the weapons it carries and carried
  (`sameData`: disabled while nothing differs), by giving the workbench the project's definitions
  and starting the form again.
- **A character's portrait** (Portrait, under the preview beside Target in front; a character's
  only, none for an enemy; phase 7 of the owner's character system, 2026-12-23): his whole body as
  the loadout screen shows him (see [docs/loadout.md](loadout.md)'s "The characters' picker"), taken
  as the game draws him (`FitPreview`'s `portrait`): 512 × 768 (`PORTRAIT_WIDTH`,
  `PORTRAIT_HEIGHT`), on a transparent background (the floor, the ground patch, the target, its line
  and the points' marks hidden for that one render), standing at the first moment of his standing
  clip, the weapon he carries lowered whatever "In her hands" shows. It poses him with an animator
  and an armament of its own, which settle at once, so what the preview was doing changes nothing:
  taken twice, it is the same bytes. Encoded by the canvas (`toBlob('image/webp', 0.85)`): Alice's
  is 16.2 KB, Moltar's 21.7 KB, under `BUDGETS.portrait` (32 KB; at 0.9 they were 20.2 and 26.7, at
  0.8 13.9 and 18.3). A browser that makes no WebP (Safari gives a PNG) is refused, and the tab says
  so. The tab shows the picture and its size in KB as it is taken, then what became of it.
  - **The framing** (`portraitView`, `lib/portrait.ts`, pure and tested): one for every character,
    worked out from his drawn height (`look.height`) alone, so a shorter one is framed the same from
    nearer: from just under his feet (-0.03 of his height) to just over his head (1.05), two wide to
    three high, a 22° lens, level, the camera 30° round to his right, the side he holds his weapon
    on, so it shows across his body. (A first take framed his head and chest, 256 px square, the
    weapon out of frame; the owner asked for his whole body.)
  - **Under `pnpm dev`, saved at once**: `savePortrait` posts the bytes as they are (not base64) to
    `POST /__content/portrait?character=<id>` (`PORTRAIT_ROUTE`, under `CONTENT_ROUTE`, held there
    by a test; `config/vite/contentSave.ts`, `apply: 'serve'`), which writes
    `src/modules/game/assets/portraits/<id>.webp` when `portraitWrite` (`infra/portraitWrite.ts`,
    pure and tested) lets it: the id one of the project's characters (404 otherwise, an enemy's too,
    read from the files as they are now, so a new character's file is enough), the bytes a WebP
    (`RIFF`, then `WEBP`; 400 otherwise), within the budget (400 otherwise), and that one path. The
    tab says "Saved to src/modules/game/assets/portraits/moltar.webp."; the game's glob
    (`PORTRAITS`) takes the new file in, and the page does not reload.
  - **Elsewhere** (the deployed site, `pnpm preview`): nothing is saved; the button downloads
    `<id>.webp`, and the tab says to put it in `src/modules/game/assets/portraits` and commit it.
- **Camera** (`CameraTab`, `lib/camera.ts`): every setting of the camera (`CameraSettings`, see
  Camera) as a slider from its row (`CAMERA_FIELDS`), in five parts (`CAMERA_GROUPS`: the view,
  the mouse, how it follows, the drones, the shake: lob a grenade with 3 to feel it), beside
  **the real `createGame`** on the game's level (`GAME_LEVEL`, with the workbench's
  definitions and their tuning, drones flying), where the enemies only patrol and nothing hurts
  the player: a quiet place to walk, run, jump and look round. Its form is react-hook-form
  over the file's own schema (`cameraSettingsSchema`: numbers in, the same numbers out, so
  there is no second schema to disagree). Every valid change goes to the game running
  (`Game.setCamera`, never a new game) and into the workbench's definitions (`withCamera`:
  `camera.json` differs, in the header).
  - **A change is shown** (`shownView`, pure): moving a limit puts the camera at it (the tilt
    looking as far up or down as the mouse may), the normal view's own distance and tilt show
    the normal view, and what is seen from anywhere (the height it looks at, how far over her
    shoulder, the field of view, how fast the mouse turns it, how it follows, the drones' fade)
    leaves it where it is. It stays there while the sliders are used: the mouse is free then,
    and only a locked mouse tilts it (the tab does not lock it when it opens, for that reason;
    letting go of it pauses nothing). **Normal view** puts it back where a game starts.
  - **Nothing covers the character**: over the game there is only the crosshair and a small
    Click to play button while the mouse is free, not the game's list of controls
    (`ControlsHint`), which would lie over the lower half of the view, where she stands.
  - **What the rows cannot see is listed** (`cameraProblems`, as Fit lists its checks), and
    the game goes on with it: a drone with nothing to fade through is there or is not.
  - Each slider resets to the project's value; **Reset all** puts the whole camera back
    (`sameData`: disabled while nothing differs) and starts the form again. Escape on the game,
    with the mouse free, pauses it.
  - **The Arena plays with the workbench's camera too** (`arenaContent` keeps it), so a camera
    being fitted is the one a fight is then watched with.
- **Level** (`LevelTab`, `LevelMap`, `lib/levelEditor.ts`, `infra/level.schema.ts`): a level
  of the workbench's definitions from above, as an SVG (`LevelMap`, `role="application"`):
  drag a block to move it, its side handles to resize it, the spawn to move it, all snapped to
  `SNAP` (half a metre) and kept on the floor; the arrow keys move what is picked (Shift: four
  snaps), Delete removes it. Add a wall, pillar, barricade or block (at the middle); draw a
  patrol (click the floor for each point, Enter finishes, Escape gives up); give a block a
  kind, a prop (from `content.props`) or, a plain block, a height; resize the floor
  (`resizeFloor` keeps the spawn on it). A drag is a draft, taken to the definitions on
  release, so the checks run once a change, not once a pointer move. **Problems** are
  `validateLevel` over the level as drawn (`useDeferredValue`), listed with their check, and
  marked on the map: their blocks and patrols in red, their places as dots (each once); picking
  one shows only its marks. **New level** asks for a file name (`newLevelSchemaFor`: not taken)
  and a name. **Play here** opens the Arena on the level as drawn, an enemy on each patrol (the
  workbench's definitions, unsaved, are what it plays). Saving and Export are the header's, as
  for anything else: `contentChanges` lists a level drawn or changed (`levels/<id>.json`).
  Every edit is a pure function of the level (`moveBlock`, `resizeBlock`, `addBlock`,
  `restyleBlock`, `addPatrol`…), tested; the forms are react-hook-form over the schemas in
  `infra/level.schema.ts`, held to `levelDefinitionSchema` at both ends of every row. It does
  not edit `enemyTypes` or decor (the file does).
- **Arena** (`ArenaTab`, `lib/arena.ts`, `infra/arena.schema.ts`): the real `createGame` on a
  level of the workbench's definitions (`ARENA_LEVEL` unless another is picked, or the one
  Play here gave), with `arenaContent(content, { type, level, count })` (a roster of one: every
  enemy is that type, on the first `count` of the level's patrols, `arenaCount`) and the
  content's own tuning. Its **Character** field (`ArenaForm.character`,
  under Player, shown only from two characters) picks who is played: the first (Alice) as it
  opens, or Moltar, whom players also pick at `/`. The one picked carries her whole arsenal
  there, on keys 1 to 4 (`arenaLoadout(content, character, drones)`, since phase 5 of the
  loadout: her own is two), so every weapon is tried without the loadout screen; the bar and the
  controls hint list all four, and the HUD's max is her file's health (Moltar's "of 125"). **Its
  Drones switch** (off as it opens) flies her drones or none: a game starts with them as it
  says, and flipping it changes the drones of the game running (`Game.setDrones`, since phase 4
  of the drone plan: how many fly is a loadout's, no setting), never starting another. **While
  it is on, one picker a slot of hers** ("Drone 1", "Drone 2"…, as many as her
  `carries.drones`; `ArenaForm.squad`, since phase 5 of the drone plan), each listing every type
  of drone and opening on her own loadout's (`arenaSquad`: two Sentinels), so an admin flies a
  Medic, which no player can yet. A change flies at once (`setDrones` with the types in slot
  order), in the game running; no slot is ever empty. Picking another character opens the
  slots on his own drones, and his game starts with them. A Medic kept through a change swings
  round to its spot within a second (see [docs/game/enemies-and-drones.md](game/enemies-and-drones.md),
  The Medic). The character,
  the level, the type, how many and the seed start a new game (the seed only when asked: Restart, Enter,
  New); what the enemies do, the player untouchable, the drones and the speed (1, ½, ¼, ⅒) go
  to the game running through the handle. Pause, then One step (or Escape on the game). **The
  seed is short** (`MIN_SEED` to `MAX_SEED`, 1 to 999; every arena opens on 1, New picks
  another): it is what the game's chance is rolled from (`chance`, a hash, so 1 and 2 roll as
  differently as any two numbers), which decides only which type each enemy comes back as and
  when it makes its now-and-then sounds. With one type in the arena, only the sounds. Its HUD
  goes through `createLatest` stores, as the game's. Its Debug part has the **Physics debug**
  switch (`ArenaForm.debug`, off as it opens): on, every game it starts is drawn over (see The
  physics debug view), its legend at the top right.
- **Cuts** (`CutsTab`, `benchInPage` in `engine/cutBenchPage.ts`): Run the bench cuts the
  soldier (`BENCH_BODY`) from the workbench's store as `pnpm bench:cuts` does, with a turn for
  the page between cuts, and shows the report: the script's lines, in English like the checks'.
  Open on a phone, it times the phone. The heap is not measured in a browser. Its engine is
  loaded on the first run. On a narrow screen the tabs scroll sideways.
- **Done when it held**: in a browser, the player's hold was moved with a slider and the header said
  `player.json` (now `characters/player.json`) differed; the runner was watched at a quarter speed
  walking up, winding up and firing, cut in two by the laser, and shot down, its fall stepped
  through a step at a time. Levels: a pillar of the yard was dragged across the map, the header said
  `levels/yard.json` differed and the problems it made were listed and marked; Play here opened the
  arena on it as drawn. A new level was drawn (a wall, a pillar, a patrol), saved to the project
  through the dev server's route (the file passed `oxfmt --check`, and the level tests refused it
  for its problems, as they should), picked again and played. The camera: its distance moved with a
  slider drew the game from further off at once, the header said `camera.json` differed, the
  cursor's tilts each took the camera to the limit being moved, a drone hidden from further off than
  it fades from was listed as not right, Reset all put it all back, and the Arena opened next played
  with the camera as fitted. A real wheel turned a long way each way over the focused game left the
  view exactly as it was, and the page where it was. The locked pointer, in headless Chrome: Click
  to play locked it, the mouse turned and tilted the camera over her shoulder, looking down she
  faced the floor under the crosshair, real clicks in the Arena fired at what it was on, and letting
  go brought Click to play back with nothing paused. Moltar picked in the Arena's Character field
  started a new game with his four weapons on keys 1 to 4 (the rocket launcher on his right
  shoulder, as on hers) and the HUD at "125 of 125"; Alice picked again played her as before.

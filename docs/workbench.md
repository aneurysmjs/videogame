# The workbench (`src/modules/studio/`, `/workbench`)

Moved word for word from [CLAUDE.md](../CLAUDE.md), which keeps the rules most tasks need.

The admin's page for bringing content in, beside the game: a model from Meshy is checked,
fitted and watched in a fight, the camera set up, a level drawn and played, the laser's
cuts timed on the device, and a scripted fight timed frame by frame, without a line of code.
**For the admin only**, as the editor is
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
  **Video memory** is one of a model's facts (`modelVideoBytes` of its `inspection`, of its
  kind's line in `BUDGETS.video`), and over its line is one of its errors. Under the bar, the
  models of the heaviest game on the graphics card against `BUDGETS.game` (`gameVideo`: which
  level, played as whom, how many files), the sum `pnpm assets` prints. A surface's maps are a
  row of their own (kind Surface, used by the surfaces drawn with them, checked as a prop and
  by `checkSurface`), shown on their square.
- **Fit** (`FitTab`, `FitPreview`, `lib/fit.ts`, `infra/fit.schema.ts`): a character or a type of
  enemy, picked by its subject (`{ kind: 'character', id }` or `{ kind: 'enemy', id }`; Alice is
  picked first, `defaultCharacter`; the tab's work is the page's state only, so nothing saved
  under the old `player` subject is left to read), as the
  game draws it (`createFitPreview`: `loadModel`, `fitModel` with the definition's clips,
  `closeHands`, `createAnimator`, `createArmament`, moved by `stepPlayer` on an open floor drawn
  under it; lit by the game's own two lights and drawn with its look, `createLights` and
  `createPicture` of `engine/look.ts`, so a material looks here as it does in the game: the
  editor's draft of the look in this browser, or the project's), standing, walking, running, backing up, jumping or going down; the weapon lowered,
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
  is 15.0 KB (16.2 with her first model), Moltar's 21.1 KB (21.7 in the look before phase 1), under
  `BUDGETS.portrait` (32 KB; at 0.9 they were 20.2 and 26.7, at 0.8 13.9 and 18.3). A browser that
  makes no WebP (Safari gives a PNG) is refused, and the tab says so. The tab shows the picture and
  its size in KB as it is taken, then what became of it.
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
  - **Surfaces** (`LevelDress`, `lib/dressEditor.ts`, `lib/glbPicture.ts`): what the level's
    floor and each kind of its plain blocks wear (`WEARERS`), a select each: Plain colour or a
    surface of `content/surfaces/`, with a swatch of its colour map (read from the file's own
    bytes through the store, no three.js), how far it repeats and whether it is tinted. A
    surface whose maps are not in the project says where to put them. What `dressProblems`
    says of the dressing is listed. The workbench keeps its own copy of the dressing
    (`Workbench`'s `dressing`, the project's as it opens): a pick is `wear`, pure and tested,
    and Play here, the Arena and the Benchmark draw with it. **Saving and Export are the
    header's**: `dressChanges` lists each level whose dress differs (`dress/<level>.json`),
    written through `levelDressSchema` like any definition (`contentWrite.ts`); a dress that
    names nothing is written plain. With no surface in the project it says how to make one.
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
- **Benchmark** (`BenchTab`, `lib/bench.ts`, `lib/benchBot.ts`, `lib/benchSeats.ts`,
  `engine/benchRun.ts`, `engine/benchControls.ts`, `engine/benchGuests.ts`,
  `infra/bench.schema.ts`; phase 0 of the rendering plan, 2026-12-25): the combat benchmark. One
  seeded fight on a level, played by a script on **the real `createGame`**, every frame measured:
  the time from one frame to the next, the loop's work in its three parts (the rules, the views,
  the draw) and the GPU's own time, apart. What a change to the rendering is held against.
  - **Its form** (react-hook-form over `benchSchema`): Players (one with four drones, or eight
    with thirty-two), The other players' lights (off as it opens: see "Eight players"), Level (the game's as it opens, `GAME_LEVEL`), Canvas (`BENCH_CANVASES`:
    960 × 540 to 3840 × 2160, 1920 × 1080 as it opens), Length (full, a minute of the game, or
    short, a quarter of it, to try a change with), Seed (the arena's, 1 to 999; 7 as it
    opens), Renderer (`RENDERERS`: WebGLRenderer, what players get, as it opens;
    WebGPURenderer on WebGPU; WebGPURenderer on WebGL 2; phase 3 of the rendering plan, see
    [docs/game/content.md](game/content.md)'s "Which renderer draws is a choice"), Quality tier
    (`QUALITY_TIERS`: Low, Medium as it opens, whatever this browser's own tier is, High; phase
    4, see "How much of the picture is drawn is a tier" there) and Render scale
    (`renderScaleSchema`: empty for the tier's own, or a number from 0.5 to 2 which multiplies
    the pixel ratio the game draws at; the canvas keeps the pixels picked, so a scale of 0.5
    draws a quarter of them and the browser stretches them) and Time each view (off as it
    opens: the game then reads the clock round every view, `CreateGameParams.timeViews`, for
    the report's table of the views' time by what is drawn; that is work of its own in every
    frame, so a run that judges the frame's time leaves it off). Run the benchmark starts a run,
    and Stop calls it off. Its engine is loaded on the first run, and three.js's new renderer
    on the first run that picks it.
  - **A run is a timedemo.** Its game is made with `frameTime: STEP` (see
    [docs/game/step.md](game/step.md)): every frame is one step of the rules, whatever the
    display took (none while the game is slowed after a laser's kill), and what is drawn at
    random is rolled from the seed (`CreateGameParams.random`). So the same seed plays the same
    game and draws the same frames, on every run and on every machine: only the times differ. On
    a display of 60 a second a full run lasts its minute; with the display's cap off the same
    frames go by in 7 s (one player at 1920 × 1080 on the M1 Pro) to 23 s (eight at
    3840 × 2160).
  - **Its fingerprint says so** (`drawnFingerprint`): FNV-1a over every frame after the warm-up,
    its step and what it counted of what was drawn (draw calls, triangles, particles, shots,
    pieces and their triangles, lights), as eight hex digits. Two runs of one build with the same
    one drew the same frames. The draws into the shadow map are among the draw calls and are
    not read apart, so a run from before they were counted keeps its fingerprint. What the GPU holds (geometries, textures, programs) is left out: a
    browser may put it there a frame sooner or later. A change to the rules, the content or what
    the views draw changes it, as it should.
  - **Who plays** (`botStep`, `lib/benchBot.ts`): a script in place of the keyboard and the
    mouse, a pure function of the game as the last step left it. It reads no clock, rolls
    nothing and names no content (a weapon is told by what it fires, `weaponCategory`, an enemy
    by where it stands), so it plays any character, level and loadout. She carries her whole
    arsenal on her keys, as the Arena gives it, and four drones (`benchLoadout`, `benchSquad`:
    every type once, then the first armed type again: a Sentinel, a Medic, an Interceptor and a
    second Sentinel), and is untouchable, so the fight always reaches its end. She walks a way
    round the level (`routePlaces`: eight places round its middle, each where someone can stand;
    `routeRound`: each leg the way the enemies would walk it). The game reads her through
    `CreateGameParams.controls` (`createBenchControls`: a keyboard and a mouse that answer as the
    bot asks, one answer a state), so the real camera, the real aim and the real trigger are what
    is measured.
  - **Five stages** (`benchPlan`, `BENCH_SECONDS`: 3,600 steps at full length, each stage a
    second at the least):
    1. **Warm-up**, 5 s: she stands and looks all the way round, so everything is drawn once. It
       is summed up apart, and is not in the run's summary, its budget or its fingerprint.
    2. **Patrol**, 10 s: she walks, then runs, jumping now and then; the enemies only patrol.
    3. **Firefight**, 20 s: the enemies fight (`Game.setEnemyMode`). She holds her fire for the
       first quarter, then fires her gun in bursts at the nearest enemy, the second half through
       its scope.
    4. **Heavy**, 15 s: two rockets, a salvo of grenades charged until its circle reaches the
       enemy, then her laser swept across the nearest enemy for four seconds, and round again.
    5. **Aftermath**, 10 s: the enemies patrol again and she runs on, while the smoke clears and
       the pieces lie.
  - **How a run goes** (`startBenchRun`): the game is made paused. Nothing steps until every file
    is in and nothing new has been drawn for 90 frames and 2 s (`SETTLE`: the draw calls,
    triangles, geometries, textures and programs all unchanged), so the run's first step is the
    plan's first. It then plays the plan a frame a step, tells the enemies what to do as each
    stage begins, saves the canvas at the middle of each stage (`toBlob`, a PNG) and says where
    it is once a second. Played, it draws on for twelve frames and a quarter of a second (`LATE`)
    for the GPU's last answers, then sums it all up. Its game, its files and its canvas are
    released however it ends.
  - **What is measured** (`GameEvents.onFrame`, `MeasuredFrame`; see
    [docs/studio.md](studio.md)): for every frame, the wait for it since the one before (the
    animation frames' timestamps), the loop's work and its three parts, the GPU's answer for it
    (`engine/gpuTimer.ts`: Chrome and Edge; Firefox and Safari have no timer, and the report
    says so; on WebGPU three.js's own `timestamp-query`, a pass at a time and added up, which
    is another measure: see "Phase 3 held against it") and what it drew and held (draw calls,
    and of them those into the sun's shadow map, `shadowDraws`: one map, so one count;
    triangles, geometries, textures, programs, or shader modules on the new renderer,
    particles, shots in flight, pieces and their triangles, lights lit). **What each frame made
    for the GPU to draw with** is counted beside it (`createMadeTrace`,
    `engine/benchTrace.ts`): programs linked and shaders compiled on WebGL, pipelines and
    shader modules made on WebGPU, counted where the browser is asked for them, whatever
    draws. Each stage is summed up
    (`benchSummary`): the median, the 95th and 99th of a hundred, the worst and the mean of each
    time (`spreadOf`, by nearest rank: no value is made up), the frames over 25 and over 50 ms
    late, and **the longest frame**: its own work or the wait for it, whichever is more (a frame
    that took 60 ms to make is that long, though the next one's wait says 50 on a display of 60
    a second). The frame after a saved image waited for it to be read back, and is left out of
    the waits, the late frames and the longest.
  - **The budget** (`BENCH_BUDGET`, `budgetCheck`, over every stage but the warm-up): 95 frames
    of 100 within 16.7 ms of the one before, the loop's three parts within 8 ms and the GPU
    within 10 ms, and no frame longer than 50 ms. Each line says Met or Over, with 0.2 ms of
    slack (two ticks of a page's clock: a display's refreshes fall on the limits themselves).
  - **The report**: the fingerprint, who played, the frames and steps, the canvas, the frames a
    second on average, what drew it ("Drawn by": the renderer and the API it drew through, and
    that it is not what was picked where three.js fell back to WebGL 2), the GPU and what
    timed it, the page's clock, how long the start took and what was fetched, what was made
    for the GPU before the first step and after the warm-up, with the steps that made any
    (`madeLate`: a frame of the fight that makes a program or a pipeline waits for it), the
    budget, a table stage by stage, the five frames saved, and the whole run as a JSON file
    (`BenchResult`, `version` 2 since it names the renderer asked for and what each frame
    made: `renderer`, `start.made`, `summary.madeLate`, and 3 since it names the tier:
    `quality`, `benchQuality`: the tier, the render scale asked for, the device pixels a CSS
    pixel was drawn with, whether its frames went through the pipeline, `on`, `off` or
    `unsupported` where the tier asks for one and what drew has none, and the passes by name;
    and 4 since it names the light and shadow: `quality.shadows`, the map's side and whether
    it was fitted, `null` for none; `quality.lights`, the pool; `quality.lighting`, `tier`, or
    `renderer` where three.js's new renderer drew those a game always had in their place;
    `guestLights`; and `shadowDraws` in each stage's counts and in the samples;
    and 5 since it names what was drawn as copies of a shape, `copies` in each stage's counts
    and in the samples, and whether each view was timed, `viewTimes`, with each stage's
    `viewsBy` where they were;
    and 6 since it names what the game held on the graphics card as the run ended, `held`
    (`Game.held()`: its maps, what it draws into and its meshes, each a count and bytes,
    their sum, and `shared`, whether a file's maps were held once, as on today's renderer,
    or once a copy, as on three.js's new one);
    and 7 since it names the grid of light probes, `quality.probes` (its spacing across and
    upward and the probes along each way, `null` for none), and how long its bake took,
    `start.bake` in milliseconds (`null` for no grid; on the fixed clock the page's clock does
    not move, so it reads 0 there), and `held` counts the grid's light among the targets;
    and with every frame's numbers as
    columns, `benchSamples`, to work them out again). The report says the same on its lines
    "Quality", "Passes", "Sun's shadows", "Lights thrown at once", "On the graphics card"
    (phase 7) and "Light probes" (phase 9: the grid, and the bake's time beside it), and its table has a column of the shadow draws beside the draw calls. A second table, "The frame's work part
    by part", gives the rules, the views and the draw each at its median and its 95th
    percentile stage by stage, with the copies drawn (phase 6 of the rendering plan: the
    numbers that phase is held to). A third, "The views' time by what is drawn", is there
    only for a run that timed each view: a row a kind of view (`player`, `enemies`, `drones`,
    `shots`, `tracers`, `rockets`, `grenades`, `targeting`, `explosions`, `backblasts`,
    `pieces`, `beam`, `heat`, `chargeLaser`, every player's views of a kind together, and the
    game's own `lights` and `copies`), a column a stage, the median and the 95th percentile
    in microseconds, the costliest first. `commit` is `null` in a file from the
    tab: the build does not name its commit. A renderer that cannot start, or loses its device,
    ends the run, which says why.
  - **Eight players** (`benchSeats`, `guestSetup`, `createBenchGuests`): the game as above, and
    seven more players drawn into its scene (`Game.setOverlay`, see
    [docs/game/step.md](game/step.md)). Each is a whole game of her own: `stepGame` on a copy of
    the level, her spawn 5 m from the first player's, one enemy of her own on one of the level's
    patrols, a physics world of her own, her script 40 steps behind the one before, so they fire
    in turn. Each is drawn by the game's own views (`createGameViews`) from the first
    player's camera, from the same files, on the run's tier: what glows of theirs is drawn as
    the first player's is (`glows`). Two things they are not given, so the scene is
    lit as a game of one is: lights (a blast's, a flame's, a beam's: the glow on the ground a
    low tier gives stands in their place) and sounds. **The other players' lights** turns the
    first on (`guestLights`, off as the form opens, so the scene as every earlier run played
    it stays comparable): what they fire then offers light to the game's one pool
    (`engine/lightPool.ts`), which lights as many as the run's tier has, by the game's own
    rule (`pickLights`). No light is added: the pool is the tier's. Their rules' time is counted as rules, their shots and
    pieces with the game's. On the yard that is 8 players, 32 drones and 12 enemies. **Nothing
    of the network**: what eight players cost to step and to draw.
  - **The canvas is the pixels picked**, whatever the window is: its box is `canvasBox` (the
    pixels over the display's `devicePixelRatio`, two at the most, as the game draws), shown
    640 px wide by a CSS transform, and shut while no run is on.
  - **Reading the numbers**:
    - **The display holds a browser to its refresh rate.** In a window the wait from frame to
      frame says 16.7 ms (8.3 on a display of 120) whatever a frame cost, until one overflows:
      what a frame costs is the CPU's three parts and the GPU's time. To see how fast it could
      go, start Chrome with `--disable-gpu-vsync --disable-frame-rate-limit`.
    - **Compare a capped run with a capped one.** On the M1 Pro the same frames cost the CPU and
      the GPU about twice as much at 60 a second as flat out: with most of each frame idle, the
      chips slow down.
    - **With the cap off the GPU's answers come late**: a hundred frames and more (up to 200 ms),
      against one frame at 60 a second. The timer waits on 256 frames at once (`MOST_WAITING`).
    - **With the cap off and the GPU the limit** (3840 × 2160 on the M1 Pro), the draw's time
      holds the wait for the GPU, and the GPU's timer counts frames that overlap (8.6 ms a frame
      for eight players, with 5.9 from one frame to the next): there the frames a second are the
      measure. A frame that compiles something then waits for every frame queued before it (250
      ms for one that takes 75 at 60 a second).
    - **The clock**: a page that is not cross-origin isolated has one that ticks every 0.1 ms in
      Chrome (5 µs when it is). The site's pages are not, and the report says which it was.
    - **Headless Chrome** draws with the real GPU on a Mac (the report names it: "ANGLE Metal
      Renderer: Apple M1 Pro"). Where it names a software renderer, the numbers mean nothing.
  - **The baseline** (2026-12-25; commit `e3f7c3e` with this tab's code): an Apple M1 Pro (10
    cores, 32 GB, macOS 27.2, on power, other programs running), Chrome 159 headless on its real
    GPU, a cross-origin isolated page, the yard, seed 7, full length. Times are in milliseconds,
    each the middle one of three runs. Every table is in the rendering plan's doc, under its
    phase 0.
    - **The fingerprints**: `32561599` for one player and `98593899` for eight (`2d95dcf8` and
      `2abb9692` at the short length), the same in all 56 full runs: five canvas sizes, at 60 a
      second and with the cap off, a new Chrome profile. Seed 8 gave `d4790b14`.
    - **What is drawn.** One player: 99 draw calls a frame on average and 192 at the most,
      137,000 triangles and 221,000, 428 particles, 21 pieces of 24,906 triangles, 3 lights, 111
      geometries, 24 textures, 41 programs. Eight players: 244 draw calls and 379, 555,000
      triangles and 828,000, 991 particles, 414 geometries, 80 textures.
    - **With the cap off, what a frame costs.** At 1920 × 1080 one player runs at 496 frames a
      second: a frame every 1.76 and 95 of 100 within 3.31, the CPU's three parts 1.46 and 2.98,
      the GPU 1.65 and 2.80. Eight players run at 242: 3.78 and 5.95, the CPU 3.50 and 5.59, the
      GPU 2.46 and 4.59. At 2560 × 1440 they run at 360 and 225 frames a second, and at
      3840 × 2160 at 193 and 160. One player's frame grows with the pixels (about 0.55 ms a
      million past 1920 × 1080); eight players' is the CPU's until 3840 × 2160.
    - **At 60 a second, what the budget is held against.** Every frame came on time but the long
      ones below, in both scenes, at 1920 × 1080 and at 3840 × 2160. The CPU's three parts, 95 of
      100: 5.29 for one player and 5.66 for eight, of 8. The GPU, 95 of 100, of 10: 4.84 for one
      player at 1920 × 1080, at the line for eight there (8.5 to 11.4 over the three runs) and
      for one at 3840 × 2160 (8.3 to 10.4), over for eight at 3840 × 2160 (13.2 to 16.1). The
      same frames leave the GPU idle most of the time with the cap off: its time at 60 a second
      is that of a chip slowed down, and the frames a second above are how much room there is.
    - **The longest frame is over its 50 in every run**: 74 to 91. Two frames make it. The first
      through a scope (step 1505) takes 60 to 71 to draw: the lens draws the scene a second
      time, into a target, and what that needs is compiled on that frame. The laser's first
      killing cut (step 2506) takes 44 to 59 in the rules (the slicer) and 28 to 34 to draw (the
      pieces' programs). **On a new Chrome profile**, with no shader cache, as in a player's
      first game, they take 1,247 and 727, and her first rocket and her first salvo 60 to 68
      each.
    - **How far runs agree.** Three runs of a cell with the cap off were 0.8 to 9.0% apart at 95
      of 100, not the 5% the plan asked for: the machine was in use, and its times fall on
      levels a few percent apart that last minutes (three runs back to back were 1.3% apart,
      five were 7.1%). At 60 a second they are not steady at all: the same frames cost the CPU a
      median of 1.96 or of 2.87, as the chips slow down between frames. So a change is held
      against the baseline run again beside it, in turns, with the cap off; a run at 60 a second
      says whether the budget held.
  - **Phase 1 held against it** (2026-12-25; the picture's basics, see
    [docs/game/content.md](game/content.md)'s "The look of the picture"): the baseline's commit
    and the change, each on a server of its own, run in turns in one Chrome: six pairs a cell
    with the cap off, three at 60 a second, both scenes at 1920 × 1080 and at 3840 × 2160.
    - **The fingerprints are new**: `5931ab03` for one player and `999a4de1` for eight, the same
      in every run and under every look. Bodies are drawn as solids until they fade (see
      [docs/game/models.md](game/models.md)), so a see-through body's second pass is gone: 4
      frames of one player's 3,628 have one draw call fewer, and eight players draw 236 calls a
      frame on average and 372 at the most (244 and 379), 473,000 triangles and 688,000 (555,000
      and 828,000). 29 programs at the most, from 41: the scope's lens is drawn with the frame's
      own. One texture more, the surroundings.
    - **With the cap off, what the look costs.** One player: 480 frames a second against 486 at
      1920 × 1080 (the GPU's median 1.80 against 1.73, 4.5% more) and 180 against 188 at
      3840 × 2160 (8.29 against 7.67, 8% more). Eight players: 251 against 245 at 1920 × 1080
      (the draw's 95 of 100 2.27 against 2.55, the GPU's 4.01 against 4.33), and 152 against
      153 at 3840 × 2160.
    - **Its parts**, one player, four rounds of four in turns: filtering the textures and
      drawing bodies as solids cost nothing (3% more frames a second than the baseline at both
      sizes); the curve is within a run's noise of that; the surroundings are the cost, 4% of
      the frames a second at 1920 × 1080 and 6% at 3840 × 2160. At a strength of 0 the scene
      has none, and that cost is gone.
    - **At 60 a second every line of the budget is as it was.** Every frame on time; the CPU's
      three parts, 95 of 100, 5.5 to 5.8 in every cell, in both; the GPU, 95 of 100: 4.24
      against 4.29 for one player at 1920 × 1080, 7.80 against 7.92 at 3840 × 2160, 7.40
      against 7.76 for eight at 1920 × 1080, and over for eight at 3840 × 2160 as before:
      10.94 against 10.98 in those three pairs, and 11.12 against 10.91 in five more the day
      after. In the eight pairs it is from 0.10 less to 0.28 more, 0.12 more in the middle (1%);
      the GPU's mean is 0.05 more and its median no more.
    - **The first frame through a scope is no longer a long one**: 6 to 9 to draw, from 63 to
      79, since the lens compiles nothing of its own.
    - **The laser's first killing cut is 45 to 52, from 73 to 82** (2026-12-26, at 60 a second,
      17 runs of the change in turns with 15 of the baseline): its draw is 1.3 to 3.1, from 29
      to 35, since the pieces' four programs are made as the enemies come in
      ([docs/game/laser.md](game/laser.md)'s "The pieces' programs are made before the first
      cut"). What is left is the rules' own: 43 to 48 slicing, in both. The game is ready as
      soon (3.7 s in the middle against 3.6). Before that was built the look alone had made
      the frame longer, 78 to 85 against 75 to 81, by 0.8 to 8 in each of 12 pairs (2.4 in the
      middle): the programs compiled on it carried the surroundings' code and the curve's.
    - **So the longest frame of a run is on the budget's line of 50**, where it was 23 to 32
      over in every run: of the change's 17 runs, 10 met the line (45 to 50), 5 were over by
      0.4 to 2.2, and 2 had a stall elsewhere (117 and 200: a draw of 42 at step 2063 and of
      189 at step 1961, the rules and the views slow with it and no program made on those
      frames; their two cells, run twice more each, had none). No frame but the cut's is over
      25, the frames a saved image holds up aside. The fingerprints are the same with the
      specks: they are drawn in the warm-up.
    - **On a shader cache that had never seen the new programs** the cut took 1,020 before its
      programs were made early (727 for the baseline's on a new profile, in phase 0), and 51
      after, its draw 1.4, on each of two profiles new to them: that compile is now part of
      the load (ready in 5.4 and 6.3 s). The programs still made at first use, as in the
      baseline (steps 1501 to 1506, 2153 to 2177, 2393 to 2399), took 46 to 133 each on those
      runs, and under 25 on a warm cache.
    - **A 4096 px shadow map was not kept**: four pairs against 2,048, the cap off. One player
      at 1920 × 1080 lost 7% of the frames a second (6 to 11), the GPU's 95 of 100 a fifth
      longer; the other cells, less steady that hour, lost 3 to 6% in the middle. It changes
      1.1 to 1.5% of a frame's pixels, at the shadows' edges.
    - **The low tier** (`lowTier` then, no shadows, 1280 × 720, on this machine and no phone): one
      player 2% fewer frames a second, eight players 8% more. Its fingerprints went from
      `b865f37c` to `fd43d79c` and from `363c120f` to `350c2c83`, for the same reason.
  - **Phase 2 held against it** (2026-12-26; the cut's look, the particles and the scope's lens
    as node materials, see [docs/game/content.md](game/content.md)'s "What is drawn as nodes"):
    the baseline's commit (`25cabd3`) and the change, each on a server of its own, run in turns
    in one Chrome, both scenes at 1920 × 1080 and at 3840 × 2160: nine pairs a cell with the cap
    off and six at 60 a second. Three of each were run after the scope's programs were made at
    the start (below), and gave what the others had.
    - **What is drawn is the same**: the fingerprints stay `5931ab03` and `999a4de1`, with the
      same draw calls, triangles and geometries. One texture more (26 and 82): the node
      materials' own table of how a rough surface reflects, 16 px a side. One player's game
      holds 29 programs, as before. Eight players' holds 57, from 29: each of the eight games
      drawn into that scene has a cut look of its own, whose nodes hold its clock and its
      palette, so each has its four programs where their classic materials shared four. A game
      a player plays has one look.
    - **With the cap off, what the nodes cost.** One player: 479 frames a second against 487 at
      1920 × 1080 (1.2% fewer, 0.5 to 3.5 in the nine pairs) and 187 against 186 at
      3840 × 2160. Eight players: 237 against 253 at 1920 × 1080 (6% fewer in the middle, from
      17 fewer to 8 more: the draw's 95 of 100 is 2.68 against 2.32) and 160 against 160 at
      3840 × 2160, where the GPU's 95 of 100 is 21.75 against 21.55 (1.2% more in the middle,
      from 1.9 less to 5.2 more). three.js's handler works a node material's uniforms out
      again at every draw, comparing each block of them and sending what changed: in a
      profile, 0.15 to 0.2 ms of a frame of eight players' particles and pieces.
    - **At 60 a second every line of the budget is as it was**, in all 24 pairs. Every frame
      on time. The CPU's three parts, 95 of 100: for one player 0.07 and 0.05 more in the
      middle (the draw's 0.2 more); for eight players 0.37 and 0.41 more, 5.8 to 6.3 against
      5.5 to 5.8 of a budget of 8, all of it the draw (2.5 against 2.1). The GPU, 95 of 100:
      4.45 against 4.45 and 7.72 against 7.46 for one player, 7.98 against 8.04 for eight at
      1920 × 1080, and over for eight at 3840 × 2160 as before: 11.09 against 11.10, from 0.27
      less to 0.02 more in the six pairs.
    - **A game is ready later**: in 2.78 s against 2.68 for one player, 4.40 against 3.88 for
      eight. three.js writes each node material's shader in JavaScript the first time the
      material is drawn, 5 to 6 ms for a lit one: the pieces' warm-up draws 17 as one player's
      game comes in (about 90 ms) and 66 as eight players' does (about 270 ms, with 28
      programs more to link).
    - **The laser's first killing cut is as long**: 46.8 to 53.0 against 46.8 to 54.2 in 24
      runs of each at 60 a second, 43 to 52 of it the rules' slicing, in both. Its draw is 1.7
      to 2.2 against 1.3 to 2.0 for one player and 3.1 to 3.7 against 2.4 to 3.5 for eight: a
      piece first drawn as a node material is given blocks of uniforms of its own. It is the
      longest frame of every run at 60 a second, in both, but the one run below.
    - **The first frames through a scope are shorter than they were.** With the lens as nodes
      and nothing more, the frame the lens first shows on drew in 7.5 to 10.9 against 4.9 to
      7.8 (three.js writing the lens's shader), and one run of 12 took 131 there. So the
      scope's programs are made with the game's first frame
      ([docs/game/controls-and-camera.md](game/controls-and-camera.md)). In the 12 runs of
      each after that, the frame the eyepiece comes up on draws in 1.7 to 3.3 against 8.5 to
      12.3, the lens's first in 3.5 to 6.2 against 5.3 to 8.0, and the one after it in 2.3 to
      7.4 against 7.9 to 20.2.
    - **No program is linked on a frame where none was** (every link traced, in both): 32 in
      one player's run in both, the scope's three at the start now; 60 against 32 in eight
      players', the 28 more all with the first frames.
    - **A particle layer's shader is written the first time the layer is drawn**, 0.6 to 1.3 ms
      on the frame of its first particle, where a classic material only looked its program
      up: 10 layers on 9 frames of one player's run, 80 in eight players' (three on a frame at
      the most, 1.5 ms).
    - **The pictures**, on a fixed clock, which makes a frame repeat to the pixel: both scenes
      under the shipped look and under "As it was", and one player's on the low tier, 82 frames
      of each tree at 1920 × 1080. Four of the five marked frames are the same to the pixel
      in every set, and the fifth (step 2550, the cut's pieces in view) differs on 21 to 139 of its
      2,073,600 pixels, by 1 or 2 of 255 (one by 4). The three frames through a scope differ
      on 1 to 8 pixels, by 1. The six particle effects' close-ups, and another player's blast,
      differ on none. The cut's close-ups differ where the pieces are: a fresh cut on 0.91% of
      the frame's pixels (0.93% under "As it was"), four in five of them by 1 and one in eight
      by 2, 66 by more than 8 (72), the most 58 (90) where a spark crosses the glowing face; a
      cooled one on 1.25% (1.29%), 54 by more than 8 (58), the most 37 (38), a glint on a
      seam; on the low tier 0.27% and 0.22%. three.js's node materials light a surface with
      the same sums in another order than its GLSL: a stock material of each, side by side
      in the game's scene, differed on 0.43% of the pixels at the most, nearly all by 1.
    - **What a player downloads**: the JavaScript is 2,470 KB gzipped in all, from 2,383. The
      node system is a chunk of its own, 83.6 KB gzipped (292 KB), fetched with the engine,
      and three.js's core is 1.3 KB more (parts the classic renderer alone did not use). One
      copy of the core, as before. The first page is 37 bytes more: the new chunk's name,
      among what the engine's import preloads. The studio's previews do not fetch it.
  - **Phase 3 held against it** (2026-12-27; three.js's new renderer behind a switch, see
    [docs/game/content.md](game/content.md)'s "Which renderer draws is a choice"): the
    baseline's commit (`584adb6`), today's renderer on this tree, `WebGPURenderer` on WebGPU
    and on its WebGL 2 backend, each on a server of its own, run in turns in one Chrome 159:
    both scenes at 1920 × 1080 and at 3840 × 2160, full length, seed 7, twice with the cap off
    and twice at 60 a second, today's renderer run again beside each backend. **Neither
    backend is inside the budget as the plan defines it**, so a player's game stays on
    `WebGLRenderer`.
    - **Today's renderer is as it was.** The fingerprints stay `5931ab03` and `999a4de1` in
      every run, with the same draw calls, triangles and geometries, 29 programs for one player
      and 57 for eight, and programs linked on the same six frames after the warm-up (steps
      1559 or 1299, 2153, 2154, 2177, 2393, 2399). On a fixed clock 64 frames of 64 are the
      same to the pixel as the baseline's (both scenes, the shipped look and "As it was"), and
      16 of 16 on the low tier, which keeps today's renderer whatever is picked. The game
      server's bundle is the same byte for byte.
    - **What the new renderer draws.** `f3e8b84d` and `7deeb6fe`, the same on both backends:
      the frames of today's, with one draw call and one triangle more a frame (the frame
      drawn onto the canvas) and three more through the scope. It makes 48 pipelines and 72
      shader modules before the first step on WebGPU (40 and 72 on WebGL 2), the same for
      eight players as for one: eight cut looks share them, where today's renderer links 28
      programs more.
    - **GPU times are not comparable by each renderer's own timer.** Today's and the WebGL 2
      backend time a frame from its first command to its last
      (`EXT_disjoint_timer_query_webgl2`). On WebGPU three.js adds up its passes
      (`timestamp-query`), which overlap on the M1's tile-based GPU: 17.4 ms at 95 of 100
      where the whole frame, waited for, took 10.4. And with the cap off the page runs ahead
      of the GPU on WebGPU (its calls do not wait, where WebGL's do): one player at
      3840 × 2160 "runs" at 354 to 364 frames a second with the GPU up to 2 s behind. **So
      the GPU was timed the same way on all three**: each frame begun only once the GPU had
      finished the last (`queue.onSubmittedWorkDone()` on WebGPU, a fence on WebGL), at 60 a
      second, the wait for it measured ("waited for", below).
    - **With the cap off**, frames a second: one player at 1920 × 1080, 462 to 469 for
      today's, 472 to 511 on WebGPU, 324 to 325 on WebGL 2; eight players there, 226 to 256,
      158 to 166 and 149 to 168; eight at 3840 × 2160, 153 to 155, 158 to 160 and 91 to 92.
    - **At 60 a second, the CPU**, 95 of 100, of 8 ms: one player 3.9 to 5.8 for today's, 3.5
      to 5.8 on WebGPU, 4.6 to 5.6 on WebGL 2. Eight players: 5.9 to 6.1 for today's, 7.4 to
      7.8 on WebGPU and 7.5 to 9.3 on WebGL 2 (over at 3840 × 2160). In a profile of eight
      players' fight a step costs 6.0 ms on WebGPU against 3.9: three.js's new renderer's own
      code 1.0 more, its matrices 0.3, the browser's calls 0.6, and 0.25 looking through the
      scene for what came in hidden (`Drawer.ahead`).
    - **At 60 a second, the GPU, waited for**, the middle and 95 of 100. One player at
      1920 × 1080: 4.1 and 5.5 for today's, 3.0 and 4.3 on WebGPU, 5.7 and 8.9 on WebGL 2; at
      3840 × 2160, 7.5 and 9.4, 7.3 and 9.8, 10.0 and 18.0 (58 frames a second). Eight players
      at 1920 × 1080: 5.1 and 7.3, 3.8 and 5.9, 6.5 and 9.5; at 3840 × 2160, 8.1 and 9.5 to
      9.6 for today's, 7.6 to 7.7 and 10.3 to 10.4 on WebGPU (8% more at 95 of 100, in three
      pairs), 10.9 and 18.3 on WebGL 2 (54 frames a second). By their own timers: today's 4.1
      to 4.7, 7.2 to 8.0, 7.1 to 8.7 and 10.9 to 11.2 (over, as before); WebGPU 7.5 to 9.2,
      17.1 to 17.7, 9.1 to 11.1 and 17.4; WebGL 2 7.6 to 8.1, 16.9 to 30.2, 7.8 to 7.9 and
      30.1 to 32.4, with 9 to 48 frames over 25 ms for eight players at 3840 × 2160.
    - **The laser's first killing cut is 3 ms longer**, all of it the draw (three pairs to
      that frame at 60 a second, the slicing the same 42 to 47): one player 46.5 to 47.3 for
      today's (the draw 1.8 to 1.9), 49.0 to 50.0 on WebGPU (4.7 to 5.0), 49.0 to 49.7 on
      WebGL 2 (4.3 to 4.6); eight players 48.5 to 53.4 (3.3 to 3.8), 52.5 to 56.6 (6.4 to
      7.4) and 50.4 to 53.3 (6.2 to 6.8). Before the pieces' surfaces were made ready on every
      set of attributes a piece may hold (`createFragmentView`), three.js wrote five shaders
      on that frame and its draw took 11 to 13.
    - **Nothing is made on a frame of the fight where today's makes nothing**: on both
      backends pipelines are made after the warm-up on one frame, step 2399 (2 pipelines and 4
      shader modules, the first grenade's shell), where today's links programs too. That
      frame's work: 15 to 21 for today's, 10 to 14 on WebGPU, 19 to 28 on WebGL 2 (207 to 651
      with the cap off, at 3840 × 2160 the most). The first frames through a scope (steps
      1501, 1505, 1506) take 2.5 to 9.5 on both backends, against 3.0 to 15.4 for today's.
    - **Ready to play**: one player in 2.7 to 3.0 s for today's, 2.5 to 2.7 on WebGPU, 2.8 to
      3.1 on WebGL 2; eight in 4.2 to 4.9, 3.3 to 3.8 and 4.1 to 4.7. A browser profile made
      new for each run gave the same. The system keeps compiled shaders outside the profile,
      so a machine's first ever start was not measured.
    - **Memory**, the GPU process's footprint at its most over a run, less what it held
      before: one player at 1920 × 1080, 533 to 545 MB for today's, 613 on WebGPU, 583 on
      WebGL 2; eight at 3840 × 2160, 1,942 to 1,989, 2,186 and 2,237. The frame's target of
      half floats, four samples a pixel, is 265 MB at 3840 × 2160, twice today's 8-bit one
      (133 MB). The page's own heap is within a tenth.
    - **The pictures are not the same**: no frame of 64 on either backend, each of which
      repeats itself to the pixel. Fog is mixed in light, before the curve: every fogged pixel
      differs, the close-ups in fog by 12 to 17 of 255 on average. See-through layers are
      blended in light: a fading body and a shield are lighter, the laser's beam has no white
      core. Edges are smoothed in light, and a shadow's edge is speckled another way. Out of
      fog the marked frames differ on 4 to 14% of their pixels, 0.3 to 3% by more than 8 (the
      frame lit by the laser on 40 and 89%). The two backends differ from each other on 1 to
      3%, at edges. Accepted as they are on 2026-12-27, for the renderer only an admin
      picks.
    - **What a player downloads**: the first page is about 270 bytes more, gzipped (267 and
      274 in two builds, 333.2 KB from 332.9): about 140 in the game's page (`GameView` given
      what fetches a renderer, and its way for a failure to reach the page), 94 in the list
      of the engine's files, which are four more, 25 to 30 in the entry. The engine is 1.3 KB
      more (456.9 KB from 455.6). The new
      renderer's chunk is 84.6 KB, fetched only when picked, with one copy of three.js's core
      in the build and in the dev server.
    - **Today's renderer as the site builds it is no slower than the base commit's**
      (2026-12-27, the condition the pictures were accepted on). The grid's runs were on dev
      servers, where both trees read three.js's built files; the site's build now reads the
      node materials from three.js's source (`threeNodeSources`), which those runs never
      timed. So the scratch page was built from each tree as its site is built, and the two
      played in turns, the base first on odd turns. With the cap off, frames a second, the
      base and this tree: one player 470.1 and 470.2 at 1920 × 1080 (six pairs, the
      difference 0.0% ± 0.7) and 185.2 and 186.7 at 3840 × 2160 (four pairs); eight players
      243.4 and 250.1 (six pairs, 2.8% ± 3.4) and 152.2 and 152.4 (four). At 60 a second at
      1920 × 1080, seven pairs: the CPU's 95 of 100, 5.54 and 5.56 for one player, 6.97 and
      6.78 for eight; the GPU's, 4.35 and 4.37, and 7.65 and 7.80 (0.15 ± 0.15 more); the
      cut's frame 47.8 and 46.2, and 49.7 and 49.7. Every budget line is met or missed alike
      but the longest frame's, which the cut holds at its 50 ms on both: over in 2 of 18 runs
      at 60 a second for the base, in 3 of 18 for this tree. What is asked of the GPU is the
      same: draw calls, triangles, particles, pieces and lights on each of the 3,600 steps
      of every run, 29 and 57 programs, and the shaders' texts, 57 of one player's 64 byte
      for byte, the other seven but for the number in the name three.js gives the curve's
      function (`fn40`, `fn38`). On the built pages 64 of 64 frames are the same to the
      pixel. Ready to play: 2.81 s and 2.81 for one player, 4.41 and 4.33 for eight. Memory,
      as above: 532 to 543 MB and 524 to 531 for one player, 1,951 to 1,994 and 1,993 to
      1,994 for eight at 3840 × 2160; the page's heap at most 68 to 70 MB and 70 to 73, and
      124 on both for eight.
    - **A start that fails, a device lost and two games in a row, on the real GPU** (headless
      Chrome, a page that mounts the engine alone, both backends). The GPU's process crashed
      under a game being drawn (`Browser.crashGpuProcess`), and the WebGL 2 context lost by its
      own switch: `onFailure` was told once, no frame was drawn after it, and disposing threw
      nothing. No adapter behind WebGPU: it drew through WebGL 2, and `drawnBy` said so. No
      adapter and no WebGL 2 context: told once, no frame. Made and disposed at once, made
      again, played, disposed twice, then a third played at 60 a second: every device ended
      `destroyed`, every context lost, no canvas left, no error. **A draw that throws** was
      found there: a canvas that gave no context though the device was given threw on every
      frame, 600 times in ten seconds, and the page was told nothing (three.js's new loop asks
      for the next frame before it calls the game's, where today's asks after and so stops).
      `nodeDrawer` now stops a frame at its first throw and tells it as a failure: one frame,
      told once. That guard came after the grid; one run of each scene with it in, on WebGPU
      at 1920 × 1080, sat among the three before it (the work's 95 of 100 at 5.96 ms against
      6.00 to 6.24 for one player, 7.00 against 6.78 to 7.29 for eight; the cut's frame 50.1
      and 54.5).
    - **Firefox and Safari** were not driven: started from a shell, Firefox 162 stops at a
      system prompt and `safaridriver` exits. By hand: `pnpm dev`, sign in as an admin, open
      `/workbench`, the Benchmark tab, pick the renderer and run each scene; the report's
      "Drawn by" names what drew.
  - **Phase 4 held against it** (2026-12-27; the tiers and the high tier's pipeline, see
    [docs/game/content.md](game/content.md)'s "The pipeline"): the baseline's commit
    (`62bfa04`) and this tree, each built as its site is built, each on a static server of
    its own, played in turns in one headless Chrome: both scenes at 1920 × 1080 and at
    3840 × 2160, full length, seed 7; `main` and Medium in seven pairs at 60 a second and
    three with the cap off, High three times each, most other cells once. **Medium and Low
    are `main`, and High is not inside the budget as the plan defines it**, so Medium stays
    the default.
    - **Medium and Low draw as `main`.** The fingerprints stay `5931ab03` and `999a4de1`
      (`fd43d79c` on Low), with the same draw calls, 29 and 57 programs, and programs linked
      on the same six frames. On a fixed clock 64 frames of 64 are the same to the pixel
      (both scenes, the shipped look and "As it was"; 16 marked steps a set, this phase's
      own: phase 3's 32 were not kept), 16 of 16 on Low, and the online match's view on both
      with no pixel different. The game server's bundle is the same byte for byte but for
      its region comments.
    - **And play as fast.** At 60 a second at 1920 × 1080, Medium less `main`, pair by pair:
      the CPU's 95 of 100, 0.28 ± 0.57 ms more for one player (5.58 against 5.46 in the
      middle) and 0.02 ± 0.10 for eight (6.29 and 6.29); the GPU's, 0.14 ± 0.71 less (4.74
      against 4.61) and 0.09 ± 1.10 less (7.97 against 8.29). With the cap off, frames a
      second, Medium and `main`: 471 and 473 for one player (0.0% ± 0.5 apart), 240 and 240
      for eight (3.3% ± 6.7); at 3840 × 2160, 189 and 187, and 159 and 157. Low against
      `main`'s low tier, two pairs: 582 and 580 with the cap off; at 60 the CPU's 4.51 and
      4.29, the GPU's 3.52 and 4.04. Every line is met in every run on both but the longest
      frame's for eight players on Medium, once (51.7 ms, the cut, which sits at the line on
      `main` too).
    - **High at 1920 × 1080**: `9549bdf6` and `044fabc6`, 18 draw calls more a frame (117
      and 254), 43 and 72 programs, 40 and 69 of them made before the first step. Every
      frame comes on time and the CPU's line is met (4.20 and 7.16 at 95 of 100). **The
      GPU's line is missed**: by the tab's timer 17.08 (15.71 to 17.21) for one player and
      20.84 (16.86 to 21.23) for eight, of 10. The longest frame is over for eight players
      in 2 runs of 3 (51.0, the cut: its draw is 4.2 to 4.7 ms against 3.2 to 3.6). With the
      cap off, 275 frames a second for one player and 184 for eight.
    - **The tab's timer reads a span on a frame of several passes**: from the first pass's
      start on the GPU to the last one's end, with the page's own work between them. With
      the cap off it reads 8.05 ms in the middle on frames that come every 3.64. So the GPU
      was also timed as in phase 3, waited for behind a fence at 60 a second, the middle and
      95 of 100: one player 4.75 and 7.17 on Medium, 7.41 and 11.20 on High; eight players
      7.24 and 9.45, and 7.94 and 10.86. Over the line by that measure too, by less.
    - **What each pass costs**, one player at 1920 × 1080 with the cap off, a run each, in
      ms a frame: Medium 2.22; the pipeline with no pass (light into half floats, one
      sample, the output) 0.30 more; anti-aliasing, four samples, 0.62; the bloom 0.66; the
      grading nothing measurable; High 3.88 in all. Ambient occlusion would be 0.84 more
      (212 frames a second from 258), which with the grain it leaves on the tiled floor is
      why no shipped tier runs it. By the timer at 60 the bloom reads dearest (18.49 with it
      and no anti-aliasing, 7.72 with anti-aliasing and no bloom): it is thirteen small
      draws, and the timer reads their span.
    - **At 3840 × 2160 High holds at a render scale of 0.5**, not at 1. At full scale: 79
      frames a second for one player and 66 for eight with the cap off (Medium 189 and 159),
      and 59 at 60 a second for eight, the CPU's 95 of 100 at 9.20. At 0.5 (the frame drawn
      at 1920 × 1080 and stretched): 257 and 172 with the cap off; waited for, 6.43 and
      10.92 for one player against Medium's 8.80 and 11.84, and 7.97 and 11.33 for eight
      against 8.85 and 11.51. At 0.6: 8.30 and 11.69, and 8.74 and 12.63 (worse for eight;
      154 frames a second with the cap off). By the tab's timer no scale of 0.5 or more
      reads as low as Medium (17.12 against 9.33, 17.62 against 13.10).
    - **The frames with a name**, their work at 60 a second for one player on `main`, Medium
      and High: the first through a scope (step 1505) 4.6 to 5.5, 4.7 to 6.3 and 5.0 to 5.9;
      the first blast (2153) 7.4 to 17.5, 7.6 to 16.7 and 10.1 to 12.4; the cut (2506) 45.4
      to 49.7, 45.2 to 47.6 and 45.4 to 46.6. High links programs after the warm-up on five
      of today's six frames (not on step 2393, which takes 6.0 to 7.5 against 9.8 to 19.1)
      and on no other.
    - **Ready to play**: one player in 2.70 s on `main` and on Medium and 2.74 on High;
      eight in 4.40, 4.08 and 4.29.
    - **Memory**, the GPU process's footprint at its most over a run, less what it held
      before: one player at 1920 × 1080, 536 MB on `main`, 537 on Medium, 710 on High; eight
      at 3840 × 2160, 2,062 on Medium, 2,714 on High, 1,721 on High at 0.5.
    - **The pictures on High are not Medium's**, and none of the differences is accepted
      yet. Under the shipped look 89 to 100% of a frame's pixels differ, by 3.5 to 11.3 of
      255 on average for one player; under "As it was" 3 to 94%, by 0.05 to 6.3. Each cause
      alone: the grading, every pixel by 3.4 to 5.0; blending and glows in light (the
      pipeline with no pass), 4 to 90% by 0.25 to 5.6; anti-aliasing in light, 2 to 4%, at
      edges; the bloom at 0.1, 11 to 64% by 0.7 to 3.6; the fog, under 1% of pixels, about
      one and a half times as strong in light. Health bars, markers, the salvo's aids and
      the debug view's lines have Medium's pixels inside them. The scope's lens under "As it
      was" is Medium's within one level on all but 4 of 196,313 pixels.
    - **Disposal and resize on the real GPU**: two games in a row on High, each disposed
      twice: no error, both contexts lost, and what is left undeleted is what Medium leaves.
      Resized in mid-game from 1920 × 1080 to 1280 × 720, the target of light followed.
    - **What a player downloads**: the first page is 1,075 bytes more, gzipped (342,247 from
      341,172): 643 the tier's words in three languages, 255 the look's six numbers, 177 in
      three shared chunks. The composer and the passes are 12.9 KB in a chunk of the
      engine's that the first page does not name; all the JavaScript is 19.9 KB more.
    - **Chrome's energy saver** caps every page at 30 frames a second on battery at 20% or
      less, headless too: two runs caught it and were thrown out. It is off in the profiles
      that timed the rest (`performance_tuning.battery_saver_mode.state` at 0 in the
      profile's `Local State`).
    - **Not driven**: Firefox, Safari and a phone; and the Preferences page in a real
      browser (it is for a signed-in player; tests hold it).
  - **Phase 5 held against it** (2026-12-27; light and shadow as a tier's, see
    [docs/game/content.md](game/content.md)'s "Light and shadow are a tier's"): the baseline's
    commit (`f2b2297`) and this tree, each built as its site is built, each on a static server
    of its own, played in turns in headless Chrome, full length, seed 7. **Medium and Low are
    `main`; the high tier's map is finer for 0.3 ms of one player's GPU wait; the pool stays
    at four.** The first session ran on battery (88% down to 9%) and the second on mains
    power, but for 22:39 to 23:34, on battery from 77% to 53% with nothing capped: a bullet
    says which where it matters. Numbers in pairs are `main`'s, then this tree's, at the
    middle of their runs; a wait behind the fence is its median and its 95th percentile.
    - **Medium and Low draw as `main`.** On a fixed clock 64 frames of 64 are the same to the
      pixel (both scenes, the shipped look and "As it was"), 16 of 16 on Low. The
      fingerprints stay `5931ab03`, `999a4de1` and `fd43d79c`, and the same programs are made
      on the same frames: 24 before the first step and 8 after for one player, 52 and 8 for
      eight.
    - **Medium plays as fast**, at 1920 × 1080. With the cap off, seven pairs on battery:
      one player 479.9 and 480.3 frames a second, eight players 241.3 and 252.0; two more on
      mains, 471 and 473, 240 and 252. At 60 a second, seven pairs on mains, every frame
      presented: the page's work at the 95th percentile 5.67 and 5.60 ms for one player, 6.39
      and 6.41 for eight; the GPU's timer 4.80 and 4.85, 8.04 and 8.04. Behind the fence, six
      pairs (two on battery): the GPU waits 4.20 and 5.75 ms against 4.31 and 5.87 for one
      player, 5.31 and 7.40 against 5.35 and 7.55 for eight. That is 0.04 to 0.17 ms more
      on average by pair, the pairs changing sign, where two runs of one site differ by 0.3
      to 0.5: not told from noise. Ready to play in 2.71 s on both for one player, 4.20 and
      4.18 for eight.
    - **The longest frame sits on its line on both.** At 60 a second it is the cut on step
      2506 (43 to 48 ms of rules), three refreshes of the screen long: 45.5 to 49.2 ms over
      `main`'s seven Medium runs for one player and 45.4 to 51.0 over this tree's, 48.2 to
      50.0 and 48.0 to 49.7 for eight. The other frames with a name are level too: the first
      blast (2153) 14.3 and 15.2 ms of work on Medium, 12.3 and 13.8 on High; step 2399 20.7
      and 19.5, 19.3 and 19.6. One High run of this tree waited 100 ms for a frame on step
      364 with 3 ms of the page's work in it: the browser's, not the game's. With the cap
      off the longest frames are steps 2153 and 2393 on both, where a draw waits for the
      GPU's queue: 133 and 138 ms on High.
    - **Shadow draws.** With `info.autoReset` off three.js sums a frame's shadow draws with
      the rest. Counted apart on Medium and High: 52 of 99 draw calls a frame on average for
      one player (94 of 192 at most), 124 of 236 for eight (171 of 372). The fitted box adds
      2, the yard's two corner blocks that `main`'s box leaves out. None on Low.
    - **The routes for the sun's shadows**, on Medium, one player, the cap off: frames a
      second, then cm a pixel of the map near her on the yard. The map as ever: 480, 2.9.
      A map of 4096 pixels on the same box: about 430, 1.5. three.js's `SunLight` (two
      cascades to 90 m): 405, 3.0, with 98 shadow draws where there were 49. A near map
      beside the whole-level one: 406, 0.9 to 1.2, and it reads the renderer's private
      fields. A box that follows her alone loses the far shadows. Built: one map, fitted.
    - **Its size on High**, at 1920 × 1080, `main`'s High then this tree's. With the cap off,
      seven pairs on mains: 283 and 272 frames a second for one player (10 fewer, in every
      pair), 185 and 182 for eight (inside the spread). At 60 a second, seven pairs (most on
      battery): the GPU's timer at the 95th percentile 16.10 and 17.05 ms for one player
      (more in every pair), 17.50 and 17.30 for eight; the page's work 5.56 and 5.54, 7.02
      and 6.93. Behind the fence, five pairs (three on battery): the GPU waits 6.37 and 8.95
      ms against 6.74 and 9.24 for one player (0.3 more at the median, in every pair), 7.36
      and 10.33 against 7.46 and 10.35 for eight. So the map costs one player 4 frames in
      100 with the cap off and 0.3 ms of the GPU's wait, and eight players nothing told from
      noise; High meets the GPU's line behind the fence for one player and misses it by 0.3
      ms for eight, as `main`'s High does.
    - **At 4096 pixels a side**, on mains: with the cap off 253 frames a second where 3072
      gave 266 for one player (three pairs, 13 fewer in each) and 176 where it gave 178 for
      eight; at 60 a second the GPU's timer 17.77 and 16.39 ms (one run each); behind the
      fence 6.79 and 9.50 ms for one player (four runs), 7.40 and 9.84 for eight (three), not
      told from 3072 there. In the first session's fence runs 4096 waited 10.00 and 13.19 ms
      for one player; that did not come back on mains and its cause was not found. High
      ships 3072 for what the cap off shows for one player and for its memory (below).
    - **3840 × 2160**, one pair a cell, on mains. With the cap off: Medium 192 and 192 frames
      a second for one player, 159 and 161 for eight; High 81 and 78, 74 and 73; High at a
      render scale of 0.5, 278 and 266 (two pairs), 194 and 184. Behind the fence: Medium
      8.16 and 11.25 ms against 8.22 and 12.14, then 8.72 and 12.02 against 9.13 and 12.59;
      High 13.58 and 17.11 against 13.33 and 16.58, then 14.41 and 17.95 against 14.67 and
      17.71; High at 0.5, 6.70 and 9.49 against 7.30 and 9.78, then 8.14 and 10.60 against
      7.29 and 9.90. At 60 a second the GPU's timer at the 95th percentile: Medium 10.06 and
      10.51 ms, then 19.87 and 14.31; High 33.72 and 33.71, then 72.71 and 77.45; High at
      0.5, 15.70 and 14.29, then 18.75 and 16.57. Medium misses the GPU's line at this size
      on both sites, High at 1 holds on neither, and High at 0.5 is under the line behind the
      fence with the new map.
    - **What the fitted map would cost Medium** (3072 pixels, at 1920 × 1080; Medium, then
      Medium with it; on battery): with the cap off 469 and 449 frames a second for one
      player (three pairs), 239 and 235 for eight; at 60 a second the GPU's timer 4.85 and
      4.74 ms, then 8.04 and 7.58; behind the fence 4.31 and 5.87 against 4.56 and 5.99,
      then 5.35 and 7.55 against 5.60 and 7.85. Medium keeps the map a game always had
      (decided 2026-12-28): it is the default wherever the main pointer is no finger, and
      only this machine was measured.
    - **The pool**, on Medium with the cap off (the first session, on battery), frames a
      second for one player and for eight: 4 lights 479 and 241; 8 dark 434 and 245, lit 433
      and 241; 16 dark 310 and 223, lit the same. A dark light costs what a lit one does.
      Behind the fence with eight players the GPU waits 5.25 and 7.33 ms with 4, 6.05 and
      8.81 with 8, 9.14 and 12.88 with 16, over its line. On High, on mains, a pool of 8
      runs at 250 frames a second where 4 gave 266 for one player, and waits 7.43 and 10.04
      ms behind the fence against 6.74 and 9.24; with eight players 8.39 and 11.55 against
      7.46 and 10.35. Its GPU timer at 60 a second is 21.42 and 19.47 ms where 4 gave 17.05
      and 17.30. The pool stays at four on every tier.
    - **The guests' lights** (the form's new switch, off by default): with a pool of 16, the
      most lit at once in the eight-player scene is 13 (step 2669), 3.7 on average through
      the heavy stage, at 223 frames a second on Medium. With medium's four the scene plays
      at 243 with them and 241 without. On High with a pool of 16 and the guests' lights on,
      on mains, against High as it ships: at 1920 × 1080, 162 frames a second with the cap
      off against 182, the GPU's timer 23.21 ms at 60 against 17.30, the wait behind the
      fence 10.06 and 14.30 against 7.46 and 10.35; at 3840 × 2160 at a render scale of 0.5,
      168 against 184, 21.69 against 16.57, 9.75 and 13.63 against 7.29 and 9.90. Over the
      GPU's line at both sizes, where Medium is under it at the first. The phase was closed
      without its line on sixteen lights (2026-12-28).
    - **Memory**, the GPU process's footprint at its most over a run at 1920 × 1080, less
      what it held before, on mains: High, one player, 740 MB on `main` and 798 on this
      tree; High, eight players, 1,710 and 1,739; Medium, eight players, 1,511 and 1,485.
      By its size the 3072 map is 75 MB (a colour and a depth of 4 bytes a pixel each),
      where 2048 is 34 and 4096 would be 134.
    - **High against `main`'s High**, on a fixed clock, the shipped look and "As it was": 64
      frames of 64 differ, in 0.1% to 3.2% of their pixels (0.9% at most by more than 8
      levels of 255), every one an outline along a shadow's edge. The map is the cause and
      nothing else: with High's shadows set back to `main`'s by an override, 32 frames of 32
      are `main`'s High to the pixel. For one player the finer pixels alone (3072 on the
      upright box) change 0.1% to 2.2% of a frame and the fitted box alone (2048 pixels) 0.2%
      to 2.5%. Accepted as it is on 2026-12-28.
    - **The interface keeps its pixels.** Of the 55,113 pixels it draws in the one-player
      frames and the 360,202 in the eight-player ones, none differs where the world under it
      is the same; 636 and 5,298 differ, see-through parts over a shadow's edge. The debug
      view's lines: 51,221 pixels, 736 differ, none over the same world.
    - **On the GPU**, two games in a row on High, each let go of twice, with a resize at
      step 700, leave what `main`'s High leaves: both contexts lost, nothing thrown, the
      second game's fingerprint the same. High makes its six late programs on the steps
      `main`'s High does (1559, 2153, 2154, 2177 and two at 2399 for one player); before the
      first step `main` links one depth program for skinned casters twice and this tree once.
    - **No rule changed.** The rules' hash is `9f038ea763f44781` and the content's
      `60b5549e94841334`, as on `main`, and the game server's bundle is `main`'s byte for
      byte, its region comments aside: a merge redeploys no server.
    - **The first page** names the same 23 files, each as long as on `main` to the byte.
      Gzipped they are 341,743 bytes against 341,725: 18 more, from the new names of the
      chunks they name. The engine's chunk is 43,928 bytes gzipped against 43,477, the tiers'
      605 against 415, the editor's 13,818 against 13,690, the workbench's 35,422 against
      35,115; all the JavaScript is 2,925 more.
    - **Not driven**: Firefox, Safari and a phone. The sixteen lights were never all lit at
      once (13 at most), and one run stands behind each 3840 × 2160 cell.
  - **Phase 6 held against it** (2026-12-28; effects and crowds at scale, see
    [docs/game/content.md](game/content.md)'s "What there are many of is drawn in copies"):
    the baseline's commit (`b8cbe7f`) and this tree, each built as its site is built, each
    on a static server of its own, played in headless Chrome, full length, seed 7. **Eight
    players are 146 draws a frame where they were 236 and one player 58 where there were 99;
    with the cap off the page's submit is 0.27 ms a frame less at the median for eight
    players and 0.15 for one; at 60 a second each tier meets, at the middle of its runs,
    every line of the budget `main`'s meets, at 1920 × 1080 and for High at a render scale
    of 0.5 at 3840 × 2160; the frames differ from `main`'s in a few hundred pixels, accepted
    as they are on 2026-12-28; no particle effect was moved.** Counts and pixels are from a
    fixed clock and repeat to the digit. Numbers in pairs are `main`'s, then this tree's. The
    timed runs are on mains power, from a queue that stops itself off the mains: the laptop
    was on battery until 12:03, from 12:21 to 12:24 and from 13:27 to 15:07, and on the
    mains from then to the last run at 19:17. What was run on battery is a preview kept
    apart, and none of it is quoted below. A pair is `main` and this tree one after the
    other, the first of the two changing from pair to pair.
    - **Where the draws came from**, on `main`, counted draw by draw with eight players on
      Medium (236 a frame, 124 of them into the shadow map): the drones 65 (31 into the
      map), the enemies 59 (34), the level 43 (27; 38 of them plain blocks), the eight
      players 39 (23), the pieces of cuts 10 (7), the interface 7, the particles 5.5 (blasts
      2.8, the rockets' smoke 1.2, backblasts 0.7, a hot barrel 0.6, the grenades' smoke
      0.2), rockets 2.3, impacts 1.1, the scope's lens 0.9, grenades 0.8, tracers 0.3, shots
      in flight 0.2. The lasers' sparks and the bright lines of their cuts, two instanced
      meshes a player shown with nothing in them, are about 18 more calls a frame that set a
      program and draw nothing (no draw call counted). For one player, 99 (52): the level
      43, the enemies 24, the drones 13, the pieces 8, her 5. Low is Medium less the shadow
      map's (112 and 47). High is Medium and 19 more: 2 blocks more into its fitted map and
      the pipeline's own 17 (256 and 119).
    - **What it draws now**, a frame after the warm-up, on average and at most:

      | Tier, players | Draws, `main` | Draws, this tree | Into the shadow map | Triangles         | Copies     |
      | ------------- | ------------- | ---------------- | ------------------- | ----------------- | ---------- |
      | Low, one      | 47.1 · 98     | 32.3 · 81        | none                | 75,370 → 75,657   | 6.8 · 16   |
      | Low, eight    | 112.2 · 214   | 75.0 · 149       | none                | 256,837 → 280,756 | 89.8 · 113 |
      | Medium, one   | 99.3 · 192    | 58.2 · 149       | 52.2 → 26.0         | 136,957 → 137,269 | 6.8 · 16   |
      | Medium, eight | 236.2 · 372   | 146.2 · 259      | 124.0 → 71.2        | 472,665 → 496,609 | 89.8 · 113 |
      | High, one     | 118.6 · 209   | 75.6 · 164       | 54.2 → 26.0         | 136,999 → 137,286 | 6.8 · 16   |
      | High, eight   | 255.6 · 389   | 163.5 · 274      | 126.0 → 71.3        | 472,707 → 496,627 | 89.8 · 113 |

      By stage with eight players on Medium: the patrol 183 and 112, the firefight 228 and
      136, the heavy stage 295 and 185, the aftermath 216 and 140. The drones are 11.8 draws
      a frame where they were 65.3 (3.6 into the map where there were 31.3): three for every
      drone that is all there and one into the map, then three and one more for each drone
      fading by the camera, one or two of the thirty-two at a time. The level is 6.7 where
      it was 42.8. Shots in flight, tracers and impacts were 1.6 together and are 1.4.

    - **How fast, the cap off**, on mains power, `main` and this tree in turns: twelve pairs
      on Medium (seven, then the five rounds of the parts' queue), seven on High, two on
      Low. The middle of each site's runs, `main` → this tree, times in ms:

      | Tier, players | Frames a second | The page's work, median | Its 95th percentile | Rules, median | Views, median | Submit, median | Submit, 95th percentile |
      | ------------- | --------------- | ----------------------- | ------------------- | ------------- | ------------- | -------------- | ----------------------- |
      | Low, one      | 605 → 630       | 1.09 → 0.98             | 2.72 → 2.68         | 0.18 → 0.17   | 0.24 → 0.23   | 0.52 → 0.43    | 2.17 → 2.15             |
      | Low, eight    | 283 → 317       | 2.95 → 2.59             | 5.40 → 4.99         | 0.54 → 0.51   | 1.06 → 0.99   | 1.26 → 1.02    | 2.13 → 1.83             |
      | Medium, one   | 478 → 494       | 1.58 → 1.43             | 3.20 → 3.15         | 0.23 → 0.22   | 0.28 → 0.28   | 0.85 → 0.70    | 2.55 → 2.54             |
      | Medium, eight | 248 → 262       | 3.41 → 3.18             | 5.90 → 5.64         | 0.59 → 0.57   | 1.20 → 1.21   | 1.56 → 1.31    | 2.59 → 2.31             |
      | High, one     | 266 → 274       | 3.27 → 3.21             | 5.19 → 5.23         | 0.31 → 0.30   | 0.39 → 0.39   | 2.46 → 2.40    | 4.38 → 4.43             |
      | High, eight   | 184 → 211       | 4.82 → 4.10             | 7.41 → 6.66         | 0.74 → 0.65   | 1.37 → 1.33   | 2.65 → 2.02    | 3.97 → 3.37             |

      **The fall is in submit, and the rules and the views are level.** For eight players on
      Medium submit is 0.27 ms less at the median and 0.29 at the 95th percentile, lower in
      twelve pairs of twelve, and 17 frames a second more (ten of twelve); for one player
      0.15 ms less at the median, in twelve of twelve. By stage with eight players, submit
      at the median: the patrol 1.18 → 1.03, the firefight 1.61 → 1.32, the heavy stage
      2.08 → 1.80, the aftermath 1.39 → 1.23; the views 1.16, 1.16, 1.38 and 1.24 on both.
      On High with the cap off the card is the slower of the two, and the page waits for it
      inside submit: its fall there is not the draws' alone. There the GPU's timer reads
      frames that overlap, and more of them as they come faster (11.08 → 17.61 ms at the
      95th percentile for eight on High): it is no measure with the cap off.

    - **Each part's time on its own**, Medium, the cap off, five rounds on mains power with
      every site in turn (`main`, every part off, the blocks, the drones, the shots with the
      tracers and the impacts, all of them). Eight players, the middle of five runs, and the
      middle of the five differences from `main` in its own round:

      | On                      | Draws a frame, average · most | Frames a second | Submit, median   | Submit, 95th percentile | The page's work, 95th percentile |
      | ----------------------- | ----------------------------- | --------------- | ---------------- | ----------------------- | -------------------------------- |
      | `main`                  | 236.2 · 372                   | 249             | 1.54             | 2.58                    | 5.85                             |
      | Nothing                 | 236.2 · 372                   | 245             | 1.58 (0.05 more) | 2.57 (level)            | 5.89 (0.05 more)                 |
      | The blocks              | 200.2 · 333                   | 251             | 1.47 (0.06 less) | 2.45 (0.10 less)        | 5.80 (0.05 less)                 |
      | The drones              | 182.4 · 298                   | 250             | 1.44 (0.10 less) | 2.48 (0.10 less)        | 5.77 (0.10 less)                 |
      | Shots, tracers, impacts | 236.0 · 372                   | 245             | 1.57 (0.03 more) | 2.58 (level)            | 5.98 (0.08 more)                 |
      | All                     | 146.2 · 259                   | 262             | 1.31 (0.27 less) | 2.31 (0.29 less)        | 5.64 (0.27 less)                 |

      With every part off the tree draws what `main` draws, and its page works 0.09 ms more
      at the median for eight players in four rounds of five (0.05 of it in submit, 0.03 in
      the views) and nothing more for one player; why was not looked for. Against that
      build, the blocks take 0.11 ms off submit at the median and the drones 0.15, in five
      rounds of five each. **The shots, tracers and impacts take off nothing told from
      noise**: 0.2 draws a frame on average, and the frame with the most draws has none of
      them. What they change is the most of them at once (27 draws on `main`, 2 here) and
      that nothing is made as an impact lands. The three were switched together: a bar
      serves a shot and a tracer alike. For one player the blocks are the whole fall: submit
      0.85 → 0.73 at the median with them alone and 0.70 with all, the drones 0.83, the
      shots 0.86 (99.3 draws a frame on `main`, 63.3 with the blocks, 94.3 with the drones,
      99.2 with the shots). The blocks are 274 triangles and one program more, the drones
      23,091 triangles and three programs more with eight players, the shots two programs
      more.

    - **The views by what is drawn**, timed one by one on this tree (the Benchmark tab's
      Time each view; three runs a scene on mains power, Medium, the cap off; the clock's
      step in an isolated page is 5 microseconds). A frame's median · 95th percentile in
      microseconds, every player's views of a kind together:

      | View                        | Eight players, a whole run | Eight, the heavy stage | One player, a whole run | One, the heavy stage |
      | --------------------------- | -------------------------- | ---------------------- | ----------------------- | -------------------- |
      | Enemies                     | 420 · 545                  | 430 · 555              | 150 · 255               | 175 · 300            |
      | The players                 | 370 · 470                  | 340 · 495              | 60 · 115                | 70 · 125             |
      | Drones                      | 65 · 90                    | 65 · 95                | 10 · 25                 | 10 · 25              |
      | Hot barrels' smoke          | 65 · 90                    | 70 · 100               | 10 · 20                 | 10 · 25              |
      | Blasts                      | 35 · 195                   | 135 · 235              | 5 · 65                  | 20 · 105             |
      | Rockets and their smoke     | 45 · 95                    | 70 · 115               | 5 · 25                  | 15 · 40              |
      | The salvo's aim             | 20 · 295                   | 30 · 415               | 0 · 5                   | 0 · 175              |
      | Grenades and their smoke    | 25 · 70                    | 40 · 95                | 5 · 10                  | 5 · 30               |
      | The laser's beam and sparks | 20 · 75                    | 45 · 95                | 5 · 25                  | 5 · 60               |
      | Backblasts                  | 20 · 55                    | 40 · 70                | 5 · 20                  | 5 · 30               |
      | The charge's laser          | 25 · 40                    | 25 · 40                | 5 · 10                  | 5 · 10               |
      | Shots in flight             | 15 · 30                    | 15 · 25                | 5 · 10                  | 5 · 10               |
      | Pieces of cuts              | 10 · 25                    | 15 · 30                | 0 · 10                  | 5 · 15               |
      | The copies' buffers         | 5 · 10                     | 5 · 10                 | 5 · 10                  | 5 · 10               |
      | Tracers                     | 5 · 15                     | 5 · 10                 | 0 · 5                   | 0 · 5                |
      | The pool of lights          | 5 · 10                     | 5 · 10                 | 0 · 5                   | 5 · 10               |
      | All views                   | 1,270 · 1,805              | 1,455 · 2,090          | 285 · 570               | 375 · 750            |

      **So no particle effect was moved to the vertex shader.** The six that place particles
      (blasts, rockets, grenades, backblasts, hot barrels, the beam) are 0.4 ms of a frame
      together for eight players at the heavy stage's medians, where the page works 4.6 ms
      and 6.5 at the 95th percentile against a line of 8, and 0.06 ms for one player. Moving
      them all would move no line of the budget and no count (a kind of layer is one draw
      already). Two thirds of the views' time is the characters: posing 5 enemies and 8
      players, which no part of this phase touches.

    - **At 60 a second, against the budget**, on mains power, `main` and this tree in turns:
      seven pairs on Medium and on High, four on Low with eight players and two with one.
      The middle of each site's runs, `main` → this tree, in ms, each beside its line:

      | Tier, players | The page's work, 95th percentile (8) | The GPU's timer, 95th percentile (10) | The longest frame (50) | Runs with every line `main` meets met |
      | ------------- | ------------------------------------ | ------------------------------------- | ---------------------- | ------------------------------------- |
      | Low, one      | 5.65 → 5.57                          | 2.75 → 2.74                           | 49.2 → 49.9            | 2 of 2 → 2 of 2                       |
      | Low, eight    | 5.72 → 5.56                          | 5.04 → 5.34                           | 47.8 → 46.4            | 4 of 4 → 4 of 4                       |
      | Medium, one   | 5.87 → 5.80                          | 4.26 → 4.42                           | 48.5 → 48.2            | 7 of 7 → 6 of 7                       |
      | Medium, eight | 5.99 → 5.76                          | 8.17 → 7.14                           | 47.9 → 47.1            | 7 of 7 → 6 of 7                       |
      | High, one     | 5.61 → 5.65                          | 16.44 → 16.72                         | 46.2 → 47.8            | 7 of 7 → 6 of 7                       |
      | High, eight   | 6.46 → 6.03                          | 17.41 → 17.00                         | 48.9 → 48.4            | 7 of 7 → 6 of 7                       |

      Every frame comes on time on both (16.67 ms from one to the next at the 95th
      percentile in every run). **At the middle of its runs each tier meets every line
      `main`'s meets**, and High misses the GPU's line by this timer on both, as it did. The
      page's work is lower in seven pairs of seven for eight players on Medium (0.19 ms) and
      on High (0.44) and for one on Medium (0.08), and level for one on High (0.03 more,
      lower in two of seven). The GPU's timer is 1.00 ms lower for eight on Medium, in seven
      pairs of seven, and 0.37 lower on High (five of seven). **For one player it is a
      little higher**: 0.14 ms on Medium, in seven pairs of seven, and 0.40 on High (six of
      seven), where the line is missed by 6 ms on both; for eight on Low 0.40 higher, in
      three pairs of four. Why was not found; behind the fence, where a frame's wait is its
      own, the card's wait is not told apart (below).

    - **The longest frame is the cut's on both** (step 2506: 41 to 47 ms of rules, which are
      `main`'s byte for byte), three refreshes of the screen long. Over `main`'s 28 runs on
      Medium and High it is 45.6 to 50.1 ms, on its line. Over this tree's it is 46.2 to
      50.1 in 24, and **52.2 to 53.5 in one run of seven in each of the four cells**: in
      those four the cut's own rules ran about 5 ms longer than in the cell's other runs
      (46.7 and 47.4 ms with eight players where the others ran 41.3 to 42.8, 51.0 and 49.9
      with one where they ran 43.2 to 47.4), after thirty steps that ran as they always do.
      Rules that run 3 ms or more past their usual come on some step about as often on both
      sites (0.46 steps a run over `main`'s 106 runs of every measure, 0.60 over this tree's
      104), and one fell on the cut on `main` with the cap off (52.1 ms). Over every run at
      60 a second on mains power, both sizes and every tier, the longest frame is over its
      line in 3 of `main`'s 48 runs (50.2, 50.2 and 53.4 ms) and in 5 of this tree's 48;
      phase 3 found its base over in 2 runs of 18 and its tree in 3. Whether four of 28
      against none of 28 in these four cells is more than that was not settled. The other
      frames with a name are level: the first blast (2153) 12.4 and 11.9 ms of work for
      eight on Medium, 13.9 and 14.3 for one; step 2399 17.7 and 18.1, 20.5 and 19.8; on
      High 11.1 and 11.5, 13.4 and 13.8, then 17.1 and 15.4, 18.8 and 17.7, with one program
      fewer made there.
    - **At 60 a second the rules and the views read longer on this tree at the 95th
      percentile though neither changed** (the views 2.01 → 2.32 ms for eight on Medium, in
      seven pairs of seven; level with the cap off and behind the fence). Frame by frame it
      is a share of frames in which every part runs slower together, the unchanged rules
      too: in the firefight 9.0% of this tree's frames against 1.1% of `main`'s have views
      over 1.4 times `main`'s middle on that step, and in them the rules take 1.45 times as
      long, the views 1.74 and submit 1.10 (it is 0.84 otherwise). With the cap off 0.8% and
      0.7% of frames are such, behind the fence 0.1% and 0.0%. So at 60 a second the split
      of a frame's work is read with the cap off, as above, and the budget's line is the
      whole page's work, which fell.
    - **Behind the fence** (the card waited for after every frame, so a wait is one frame's
      own), on mains power, the same pairs. The card's wait at the median and at the 95th
      percentile, and the page's own part of the frame at its 95th percentile, `main` → this
      tree, in ms:

      | Tier, players | The card's wait, median | Its 95th percentile (10) | Pairs with this tree's lower | The page's part, 95th percentile |
      | ------------- | ----------------------- | ------------------------ | ---------------------------- | -------------------------------- |
      | Low, one      | 3.19 → 3.38             | 4.29 → 4.43              | 1 of 4                       | 3.06 → 2.64                      |
      | Low, eight    | 4.13 → 4.08             | 5.90 → 5.81              | 2 of 4                       | 5.20 → 5.02                      |
      | Medium, one   | 4.28 → 4.21             | 5.90 → 5.78              | 4 of 7                       | 2.72 → 2.55                      |
      | Medium, eight | 5.40 → 5.52             | 7.77 → 7.94              | 3 of 7                       | 5.72 → 5.54                      |
      | High, one     | 6.59 → 6.67             | 9.48 → 9.63              | 3 of 7                       | 3.01 → 2.79                      |
      | High, eight   | 7.35 → 7.48             | 10.39 → 10.80            | 3 of 7                       | 6.48 → 6.15                      |

      The page hands its frame over sooner in every pair on Medium and High. **The card's
      wait is not told apart**: the pairs' differences go both ways and two runs of one site
      differ by more (for eight on High 9.83 to 10.93 ms on `main` and 9.74 to 11.18 here,
      on the line of 10 on both as phase 5 found it). On Medium and High the frame from its
      start to the card's end, the page's part and the wait together, is 0.15 to 0.32 ms
      shorter on average, in 25 pairs of 28. **On Low** (four pairs a scene) the first two
      pairs read the wait 0.2 to 0.4 ms longer here in both scenes. Two pairs more with
      eight players read it 0.5 shorter. For one player it is longer in three pairs of four,
      by 0.2 ms, where `main`'s own runs move by as much (3.13 to 3.38 ms at the median),
      and no part is behind it: with one part on at a time, two rounds in opposite orders,
      the wait at the median is 3.14 and 3.18 with every part off, 3.11 and 3.38 with the
      blocks, 3.25 and 3.39 with the drones, 3.08 and 3.27 with the shots, 3.11 and 3.37
      with all.

    - **3840 × 2160**, on mains power. **High at a render scale of 0.5**, the cell the phase
      is held to: four pairs behind the fence and at 60 a second, three with the cap off.
      With the cap off 186 → 198 frames a second for eight players and 276 → 282 for one.
      Behind the fence the card waits 7.24 → 7.32 ms at the median and 9.86 → 9.87 at the
      95th percentile for eight (9.83 to 10.01 over `main`'s runs, 9.84 to 10.34 over this
      tree's) and 6.42 → 6.40 and 8.45 → 8.73 for one: under the line of 10 on both. At 60 a
      second the page's work is 6.51 → 6.07 ms and 5.59 → 5.58 at the 95th percentile, the
      GPU's timer 17.27 → 16.79 and 16.52 → 16.67 (missed on both, as at 1920 × 1080), and
      the longest frame 49.3 → 49.4 and 47.4 → 48.1 (the cut; over its line in one of this
      tree's four runs with eight players, 51.5). **Medium**: with the cap off, where the
      card is the limit and frames a second are the measure, five pairs: 192.8 → 196.8 for
      one player, 4 more here in five pairs of five, and 161.8 → 163.1 for eight (more in
      four of five). Behind the fence 9.76 → 9.82 and 13.20 → 13.03 ms for eight (two
      pairs). **For one player the wait behind the fence reads at levels** (eight pairs):
      `main`'s runs at 8.1 ms at the median (three) or 8.7 to 8.9 (five), this tree's at 8.1
      (two), 8.6 (one) or 9.3 to 9.6 (five). So 8.72 → 9.26 at the middle of the runs and
      11.50 → 12.77 at the 95th percentile, longer here in five pairs of eight and shorter
      in three. The higher level is not something this tree draws: the build with every part
      off makes `main`'s own WebGL calls, counted by name over a run (2.59 million), and
      read 9.40 and 9.64, where the build with the drones alone read 8.12 and 8.64. What
      sets the level was not found. At 60 a second the GPU's timer is 13.97 → 14.47 ms for
      eight (two pairs, over the line on both) and 9.68 → 9.98 for one, on the line: 9.53
      and 9.84 on `main`, 10.29 and 9.68 here, where phase 5 read `main` at 10.06. **Low**,
      two pairs behind the fence and one otherwise: 229 → 245 and 318 → 329 frames a second
      with the cap off; behind the fence 7.48 → 7.46 and 10.71 → 10.84 ms for eight,
      6.08 → 5.93 and 8.83 → 9.11 for one; at 60 a second the GPU's timer 11.53 → 13.10 for
      eight (over the line on both) and 7.23 → 7.34 for one. **High at 1**, one pair, `main`
      first: 73 → 74 and 80 → 82 frames a second; behind the fence 13.99 → 14.04 and
      16.75 → 17.04 for eight, 13.15 → 13.11 and 15.81 → 15.86 for one. On neither site is the
      GPU's line in reach there (its timer reads 34 to 50 ms), as before.
    - **Ready to play**, from the page's start to the first step, the middle of every run on
      mains power: Medium 4.25 → 4.24 s for eight players and 2.70 → 2.73 for one (26 runs a
      site), High 4.32 → 4.27 and 2.73 → 2.75, Low 4.08 → 4.10 and 2.63 → 2.65. Not told
      apart: two runs of one site differ by 0.2 to 0.6 s.
    - **With the cap off the longest frames are the ones that make a program late, and they
      are longer here**: for one player 89.5 → 126.9 ms on Medium (steps 2153 and 2393),
      143.8 → 206.6 on High and 110.0 → 139.5 on Low; for eight on High 49.7 → 111.8 (steps
      1299 and 2153), and on Medium the cut on both (48.2 → 47.9). The build with the blocks
      alone has them (119 and 122 ms where `main`'s are 80 and 89). The same frames are
      level where the page does not outrun the card: behind the fence 8.6 and 7.5 ms on step
      2153 and 11.1 and 11.7 on 2393 for one player on Medium, and at 60 a second 13.9 and
      14.3, 16.8 and 19.6 with their ranges overlapping. With the cap off a frame that links
      a program waits for every frame the page has queued before it, as phase 0 recorded,
      and a page that works less queues more. No player runs with the cap off.
    - **The copies are the game's** (`createCrowd`): the benchmark's seven guests are given
      the host's crowd as they are given its pool of lights, so all eight players' drones
      are in the same three meshes. A game of one makes the same crowd and fills it with
      four.
    - **One mesh serves every look** of a shot, a tracer and an impact: a look is a size and
      a colour, which a copy has. A mesh a look would be as many draws as looks in flight
      for the same triangles, and as many programs' worth of state to set.
    - **An impact's material.** On `main` each impact makes a `MeshBasicMaterial` and a mesh
      and lets go of both 0.15 s later: 9 ms of a run of eight players in the material's
      making (2.7 microseconds a frame, from a sampling profile on the dev server), and
      three.js asks its program cache 1,185 times in a run where this tree asks 875. No
      program is compiled either way. Here a flash is a copy: nothing is made as it lands.
    - **A drone that fades** is drawn by its own three meshes, as every drone was: its
      see-through materials, its place among the frame's see-through things and its programs
      are `main`'s, and its first see-through frame makes none in a fight (the late programs
      below are `main`'s). So is a drone on its first frame, and one past the capacity.
    - **The order of see-through things.** The flashes are one mesh, and one mesh has one
      place: before every other see-through thing (`IMPACTS_FIRST`), the flashes among
      themselves farthest first. With their middle as the place instead (three.js's own way)
      the frame of step 1500 differed from `main`'s in 1,174 pixels; first, in 352.
    - **Culling.** A set of copies is never culled (`frustumCulled` off): with eight players
      the card is handed 24,000 triangles a frame more (5%), 23,000 of them drones out of
      view, and clips them. The merged blocks are drawn whenever any of the level is in
      view: 274 triangles more. Neither shows in the card's time: where the card is the
      limit (3840 × 2160 with the cap off) the frames a second are level or a little up.
    - **Capacity**: 32 drones, 64 bars, 64 flashes, made with the game. The eight-player
      scene has 32, 8 and 19 at their most. A drone past it is drawn by its own meshes; a
      bar or a flash past it is not drawn (`add` answers `false`), and tests hold both.
    - **What read a mesh a block, a drone or a shot**: nothing outside their own views. The
      beam meets enemies' posed meshes and the level's boxes as rules (
      `engine/beamMeet.ts`), the camera and the physics debug view read the level's boxes
      and Rapier's colliders, the scope's lens draws the scene again (the copies are in it),
      the Level tab draws a map of its own (`LevelMap`), and the Arena and Camera tabs are
      the game. A block that names a prop keeps its own box until its model is in.
    - **Paused and at a quarter speed.** The views are brought up to date every frame, so a
      copy is added again every frame whatever the clock does. Held on 11 more frames a tier
      and scene (paused 12 frames at steps 1506, 1560, 2161 and 2520; frames 6 and 26 at a
      quarter speed from steps 1300, 2177 and 2396, and frame 90 from 2177): with every part
      off they are `main`'s to the pixel, and with them on they differ as the running frames
      do.
    - **Programs.** Before the first step Medium links five more (the merged blocks', the
      shells', their shadow's, one for the eyes, the bands and the bars together, the
      flashes'), Low and High four. After the warm-up Medium and Low make what `main` makes
      on the same steps (8 and 7 programs: steps 1299 or 1559, 2153, 2154, 2177, 2393 and
      2399), and High five where `main` makes six: the shadow program of the grenades'
      shells, made as the first grenade flies, is now the drones' shells', made at load.
      Over a run of eight players three.js looks a program up 11,754 times where `main` does
      12,397, sets one 613,744 times where `main` does 958,595, and asks for a shadow's
      material 269,185 times against 467,508.
    - **On the GPU**, two games in a row, each let go of twice, with a resize at step 700
      for one player (Medium and High) and without one for eight: what is left is what
      `main` leaves (both contexts lost, nothing thrown, the second game's fingerprint the
      first's). A game of eight holds 2,003 buffers on the card where `main`'s holds 2,337,
      and one player's 373 against 495.
    - **Fingerprints**, `main`'s then this tree's (they count draw calls and triangles, so
      every one moves): Low `fd43d79c` and `26c18753` for one player, `350c2c83` and
      `e126c662` for eight; Medium `5931ab03` and `e1190a6a`, `999a4de1` and `5e16d03c`;
      High `c6a903eb` and `377225f6`, `d64b1459` and `cdfacfed`. With every part off they
      are `main`'s.
    - **The picture, against `main`'s same tier**, on a fixed clock at 1920 × 1080: 16
      marked frames and the 11 paused and slowed ones, one player and eight, the shipped
      look and "As it was" for the marked ones: 86 frames a tier. With every part off, every
      frame held is `main`'s to the pixel (Medium and High). With them on, 2 of 86 are on
      each tier, and the rest differ in three ways, **accepted as they are on 2026-12-28**
      (decided, below):
      - **A block's foot on a grid line.** The floor's grid lines lie in the planes of the
        faces of blocks that stand on them: a line and a face at the same depth, on `main`
        too. Which of the two shows along the foot now falls differently, since the merged
        mesh's corners are worked out in other arithmetic. Up to 580 pixels of a frame, most
        by more than 8 levels of 255, and most of what differs: with the grid hidden on both
        sites the frame of step 1560 differs in 1 pixel where it differed in 554.
      - **An edge or a level of shading.** A block's or a drone's outline crosses one of a
        pixel's four samples differently, and a drone's shell is a level off at a pixel here
        and there: over the 16 frames of eight players the drones differ in 424 pixels, 394
        of them by one level.
      - **A flash's place among see-through things**, above: where a flash and a muzzle's
        flash, a beam or a fading drone overlap. 280 pixels at step 1500, none in most
        frames. The bars are `main`'s to the pixel.
      - **On High the bloom spreads any of the three that lies under light past white**: the
        same pixels, and one level more or less round them. Eight frames of 86: step 1500
        (138,045 pixels, 177 by more than 8 levels) and step 1506 through the scope
        (131,123, none by more than 8), paused there (211,789), a flash's place each; step
        2520, one player and eight, and paused there (4,499 to 9,644), a foot under her
        beam; a quarter speed from step 2396 (2,738), a glowing drone's edge. Each was
        traced to its part by the builds with one part on.
      - Low and Medium differ in 586 pixels of a frame at most (579 by more than 8 levels),
        High in 587 outside those eight frames.
    - **The interface** draws 356,024 pixels in the eight-player frames on Medium and 54,288
      in the one-player ones. None differs for one player. For eight 36 differ: 27 over a
      world that differs under them, and 9 along one block's edge that hides part of a
      grenade's aim (step 2730). On High 31 of 360,202, 3 of them over the same world. The
      admin's physics debug view draws its lines along the blocks' edges, in the planes of
      their faces, and they fall differently as the grid's do: 5,989 of its 659,805 pixels.
    - **three.js's new renderer** draws the copies and the merged blocks on both backends
      with the same classic materials (nothing thrown, 148 draws a frame where `main`'s 238,
      the same 89.8 copies in the record), and its frames differ from `main`'s on it as
      today's renderer's do (369 to 900 pixels a frame on WebGPU).
    - **Memory**, the GPU process's footprint at its most over a run at 1920 × 1080, less
      what it held before, two runs a site in turns on mains power: Medium, eight players,
      1,513 and 1,544 MB on `main`, 1,514 and 1,531 here; High, eight players, 1,733 and
      1,748 against 1,741 and 1,756; High, one player, 814 and 829 against 824 and 822. Not
      told apart.
    - **No rule changed.** The rules' hash is `9f038ea763f44781` and the content's
      `60b5549e94841334`; the game server's bundle is `main`'s byte for byte apart from
      region comments, so a merge redeploys no server; every part of `pnpm check` passes
      (4,303 tests) and `pnpm build` passes. **The first page** names the same 23 files,
      each as long as on `main` to the byte: 342,244 bytes gzipped against 342,232, 12 more,
      from the new names of the chunks they name. The engine's chunk is 45,120 bytes gzipped
      against 43,941 (1,179 more), the studio's own (its words and the readout) 87,130
      against 86,311, the workbench's 35,928 against 35,505, and all the site's JavaScript
      2,938 more.
    - **Not driven**: Firefox, Safari and a phone; only this M1 Pro was measured. The resize
      in the games made twice was made for one player, not for eight. The shots, the tracers
      and the impacts were switched on together, never one alone. Why the tree with every
      part off works 0.09 ms more than `main` for eight players was not looked for. One pair
      stands behind Low and High at 1 at 3840 × 2160 at 60 a second and with the cap off,
      and two behind Medium at 60 a second there. What sets the level of the card's wait
      behind the fence for one player on Medium at 3840 × 2160, why one player's GPU timer
      reads 0.1 to 0.4 ms more at 60 a second, and whether the cut's frame is over its line
      more often here than on `main`, were not settled.
    - **Decided on 2026-12-28**, by the owner's "go with your recommendations". Recommended
      and so decided: a block's foot on a grid line and the edges and levels of shading are
      accepted as they are, and the impacts stay as built, one mesh drawn before every other
      see-through thing, with the shots and the tracers instanced as the phase asked.
      Recorded the same day as following from those: a flash's place among see-through
      things, with what High's bloom spreads of it (it comes of the impacts as built); the
      debug view's lines (the grid lines' cause); the pixels of the interface along a
      block's edge (an edge's). No particle effect is moved. No recommendation had been made
      on two things, which that answer does not decide: the longest frame's line stays open
      (above), and the first page's 12 bytes stand. The lasers' empty meshes are left for
      another phase.
  - **Phase 7 held against it** (2026-12-29; assets as content grows, see
    [docs/game/content.md](game/content.md)'s "What a game holds on the graphics card is
    counted" and "Surfaces"): the baseline's commit (`e999dfd`) and this tree, each built as its
    site is built, each on a static server of its own, played in headless Chrome, full length,
    seed 7. **A game of eight players holds 283 MB on the graphics card on Medium where it held
    1,290, and one player's 267 where it held 334, because a file's maps now go up once a game;
    video memory has a budget a file and a game, in `pnpm assets`, a test and the Assets tab;
    with no surface named every frame is `main`'s to the pixel on every tier (258 of 258); no
    map was made smaller, no tier caps one and no KTX2 was built, the numbers not asking; no
    surface ships, for want of pictures, and the whole path is proven on the wall's picture on
    the yard, in a copy of the tree; at 1920 × 1080 each tier meets every line of the budget
    `main`'s meets, no frame time is longer than `main`'s by more than its own runs differ, and
    eight players are ready to play 0.8 s sooner; at 3840 × 2160 on High at a render scale of
    0.5 it meets every line `main`'s meets, and one reading on Medium with eight players leans
    against it, not settled.** The timed runs are on mains power, from a queue that waits by
    itself off them: the laptop was on them from 01:59 to 04:29, from 09:22 to 13:52 and from
    14:07 on, on 2026-12-29 (see "Timed runs" below). Counts, bytes and pixels are from a fixed
    clock and repeat to the digit; they do not depend on the power, and were read on battery.
    Numbers in pairs are `main`'s, then this tree's. MB is a million bytes.
    - **Video memory on `main`, counted.** The benchmark's page recorded every call that gives
      the card something to hold (a texture's storage and each picture put in it, a render
      buffer's storage, a buffer's data) with its size, and what was let go of (a ledger,
      `?ledger=1`: the page's own, in no build of the site). At 1920 × 1080, at step 2,520, in
      MB:

      | Tier, players | Models' maps, `main` | Models' maps, this tree | Sun's map | Other pictures | Render buffers | Buffers | All, `main` | All, this tree |
      | ------------- | -------------------- | ----------------------- | --------- | -------------- | -------------- | ------- | ----------- | -------------- |
      | Low, one      | 14 · 279.6           | 11 · 212.5              | none      | 5.3            | 9.7            | 5.8     | 300.4       | 233.3          |
      | Medium, one   | 14 · 279.6           | 11 · 212.5              | 33.6      | 5.3            | 9.7            | 5.8     | 334.0       | 266.8          |
      | High, one     | 14 · 279.6           | 11 · 212.5              | 75.5      | 65.0           | 113.5          | 5.8     | 539.4       | 472.3          |
      | Low, eight    | 56 · 1,219.1         | 11 · 212.5              | none      | 5.3            | 9.7            | 21.8    | 1,255.9     | 249.3          |
      | Medium, eight | 56 · 1,219.1         | 11 · 212.5              | 33.6      | 5.3            | 9.7            | 21.9    | 1,289.5     | 282.9          |
      | High, eight   | 56 · 1,219.1         | 11 · 212.5              | 75.5      | 65.0           | 113.5          | 21.9    | 1,495.0     | 488.4          |

      A map of 2,048 px is 22.4 MB with its mipmaps, one of 1,024 px 5.6: the game's are nine of
      the first (three characters) and two of the second (the wall). The other pictures are the
      surroundings (4.2), the scope's square, the skeletons' bones and, on High, what the
      pipeline draws into; the render buffers are the four samples a pixel of the scope's square
      and, on High, of the frame's light and its depth (99.5 of the 113.5).

    - **What was held more than once.** Every view parses its own copy of a model, and each
      copy's maps went up. One player's game held 14 maps where its files have 11: Moltar's
      model draws two types of enemy (the Soldier and the Rocketeer), so its three were there
      twice. The benchmark's eight players held 56: 18 copies of a character's three (each
      guest's own model and her enemy's, beside the first player's four) and the wall's two.
      Nothing else was found twice in a game. A second renderer holds a model's maps again: a
      preview in the editor or the workbench (`studio/engine/modelPreview.ts`) is a context of
      its own and shares nothing with the game's, 67.6 MB a character while it is open (counted
      from the file, not measured here).
    - **A file's maps go up once a game** (`shareMaps`): 11 maps on every tier, for one player
      and eight. Eight players hold 1,007 MB less and one player 67 MB less, at every tier. At
      load 9 maps of 2,048 px go up where 12 did for one player and 54 for eight; the page was
      in those calls for 134 ms where it was for 211, and for 157 where it was for 1,017 (High,
      one run a site with the ledger on: a count of calls, not a timing).
    - **What a test holds, and what only the benchmark sees.** A file's cost, its kind's line
      and the game's are sums over the manifest, held in Node (`lib/videoMemory.test.ts`,
      `lib/gameModels.test.ts`, `infra/assetFacts.test.ts`, which fails over either budget). The
      count in the page is three.js's objects' sizes times bytes a pixel: jsdom holds its sums
      and which objects it finds, on textures and targets made by hand
      (`engine/census.test.ts`), and that a later copy's textures are pointed at the first's
      pictures (`engine/sharedMaps.test.ts`, on hand-made files: jsdom decodes no picture). That
      the card is given a file's maps once, when, and what the GPU process grows by, takes a
      GPU: the ledger and the footprint, in the benchmark's page.
    - **The budgets** (`BUDGETS.video`, `BUDGETS.game`). A character 70 MB: each takes 67.6
      (three maps of 2,048 px and its mesh), so a fourth map does not fit without the line being
      moved on purpose. A prop, a weapon and a surface 18 MB: three maps of 1,024 px are 16.8
      (the Iron Reaper takes 17.0, the wall 11.2). The models of one game 384 MB: the heaviest
      today is 214 (the yard as Alice: her model, the two its enemies are drawn with, the wall),
      which leaves room for surfaces on the floor and the blocks, one more character and two
      weapons' models, and not for a second new character. With what a game draws into, that is
      a game under 700 MB on the card at 1920 × 1080 on High. **Where a phone on Low stands is
      not measured**: Low holds 233 MB for one player, 212.5 of it the models' maps, and would
      hold 82 with every map capped at 1,024 px.
    - **The game's own count against the ledger** (`Game.held()`, in the record as `held`), at
      the run's end, in MB, the count then the ledger: one player 231.2 and 232.4 on Low, 264.7
      and 266.0 on Medium, 470.2 and 471.5 on High; eight players 249.5 and 250.7, 283.0 and
      284.3, 488.5 and 489.8. The 1.3 between them is a second depth three.js keeps for the
      scope's square (1.1) and buffers. The first count missed the scope's square, 16 MB on
      High: three.js tells of a target given a new size as it tells of one let go of, and the
      count forgot it there (`createTargetsKept`, now told apart by the size, with a test).
    - **The GPU process's footprint** (macOS's `footprint` on Chrome's GPU process: its most
      over a run less what it was before the page, two runs a site in turns; the tool's MB are
      2^20 bytes; a size, not a time, and read on battery), `main`'s two then this tree's two:
      eight players 1,487 and 1,511 against 530 and 535 on Low, 1,540 and 1,546 against 533 and
      565 on Medium, 1,751 and 1,744 against 774 and 770 on High; one player 565 and 565 against
      498 and 509, 612 and 559 against 451 and 494, 812 and 815 against 747 and 741. The dressed
      yard's is the tree's: 773 for eight on High, 743 and 512 for one on High and Medium. So
      the process grows by 970 to 990 less for eight players and by 60 to 110 less for one
      (Medium's four runs for one player are 60 apart, so its number is the least sure): what
      the ledger says went, 1,007 and 67 MB, 960 and 64 of the tool's. **Where the rest of the
      process is**: on both sites 220 to 320 of the growth is nothing the game asked the card to
      hold. By the tool's own kinds, for one player on High mid-run on this tree (756 in all, 61
      of it there before the page): 568 is graphics memory (329 as `IOAccelerator`, 239 owned
      and not mapped) where the ledger counts 450, and the 118 over is what the ledger cannot
      see, the canvas's own drawing buffer, which the browser makes, and what the driver keeps
      of its own (not told apart here: the tool names no owner); 58 is `IOSurface`, the surfaces
      a page shares with the compositor; and about 120 is ordinary memory, 45 of which was there
      before the page.
    - **A map's size by its use.** Texels over a model's height, from each file's mesh and maps
      (`scripts/`' own reading, the triangles' areas on the maps against their areas in space):
      Alice 1,848 (about 1,030 a metre of her), the runner 1,777 (1,015 a metre), Moltar 1,427
      (890 a metre); the wall 197 a metre; the Iron Reaper 851 a unit of its file. At 1920 ×
      1080 a metre at a distance of `d` metres covers 935 over `d` pixels (a field of view of
      60°), so at rest, 3.2 m behind her, a pixel covers 3.5 texels of her maps: a frame reads
      between their 1,024 and 512 px levels. Their 2,048 px level is read in part within 1.8 m
      of the camera and alone within 0.9 m; through the 3.5× scope, whose lens shows the zoomed
      view pixel for pixel, within 6.4 m and 3.2 m; and at 3840 × 2160 at rest (1.8 texels a
      pixel). The wall's maps are read at full size within 4.7 m. So no map is larger than a
      frame ever reads, and each one's top level is read on the largest canvas and close up.
    - **Maps made smaller, measured and not built** (`?mapcap=<px>`, the benchmark's page alone:
      every picture decoded is made no larger a side by the browser before the game has it, so
      no code of the game changed). Capped at 1,024 px the models' maps are 61.5 MB in place of
      212.5 (151 less on every tier), and of a frame's pixels 0.8 to 1.9% change on High and 1.0
      to 3.3% on Low and Medium (the most through the scope, step 1506), by 1.0 to 1.1 levels of
      255 on average, nine pixels or fewer by more than 8, and by 19 at most. Capped at 512 px
      they are 15.4 MB, and 3 to 7% of a frame's pixels change, 25 to 27% through the scope
      (where the wall's maps are halved too), 0.2% of them by more than 8 and by 37 at most.
      **No file was made smaller and no tier caps a map**: a game is inside its budget without
      it, and the 2,048 px level is read at 3840 × 2160. It is the first thing to build if a
      phone's memory asks, for Low first, and it needs the owner's yes: it changes what a tier
      draws. The sheets are `cap-1024-<tier>.png` and `cap-512-<tier>.png`.
    - **When a map goes up, and which frame pays.** Every model's map goes up on the frames its
      model first comes in on, before the first step: for one player 87 and 43 ms of uploads on
      two frames in a row (9 maps of 2,048 px), on every tier. None goes up at first sight
      later: after the first step no call puts a picture of more than 12 pixels a side on the
      card, bar the squares three.js sets aside without filling when the scope is first raised
      (step 1,500). **What is written every frame** (phase 6 counted 6.5 `texSubImage2D` and 25
      `bufferSubData`; here 5.8 and 28.4 for one player on High, 20.5 and 77.1 for eight, the
      same on `main`): the skeletons' bones, a texture of 12 × 12 floats a body drawn, 13 KB a
      frame for one player and 46 for eight; and buffers, 23 KB a frame and 179: the copies'
      places and colours (`engine/copies.ts`: the drones', whole each frame, and the shots',
      tracers' and impacts' two whole buffers of 10 and 12 KB), the particle effects' attributes
      (the live particles' ranges, 30 to 56 bytes a write) and the grenades' copies. No map and
      no mesh.
    - **KTX2: not built, the numbers not asking.** It would answer an upload at first sight
      (there is none: every map is up before the first step) or a game over its memory (with a
      file's maps held once the heaviest game's models are 214 MB of 384, and a capped map is
      the cheaper answer to a phone). It would cost a transcoder in every player's page, an
      encoder installed on this machine, and a second form of every map.
    - **A surface's path, proven on the wall's picture** (`assets-raw/worn-concrete.png`, the
      only picture there is; in a copy of the tree, by the commands a real surface takes).
      `node scripts/make-surface.mts` straightened the slab's front (`--corners`, `--aspect 2`)
      and made a square of 512 px that repeats, with its normal map;
      `pnpm asset:add … --kind surface --tile 2.3` checked it, shrank it and wrote
      `assets/surfaces/worn-concrete.glb` (84 KB: a colour map of 43 KB and a normal map of 40
      KB, WebP; 2.8 MB on the card), its manifest entry and
      `content/surfaces/worn-concrete.json`; and `content/dress/yard.json` named it for the
      floor and the four kinds of block. `assets/` was then 9.32 MB of 12. The yard drew in it
      on every tier, the same from the dress's file as from the page's switch (`?wear=`),
      repeating every 2.3 m on the floor, on a pillar and on a wall alike, unbroken from block
      to block.
    - **What a surface does to the counts.** One player's frame is 31 draws on Low where it was
      32, 57 on Medium where it was 58 and 74 on High where it was 76 (the floor's grid of lines
      is gone: one draw, two on High); with the blocks alone dressed the counts are `main`'s
      (the blocks' one draw, with another material); eight players' 145 on Medium and 162 on
      High where they were 146 and 164. It holds 2.8 MB more on the card, on every tier, for one
      player and eight (two maps of 512 px, once a game). 84 KB more is fetched (7,805,316 bytes
      against 7,720,868). Tinted, each block keeps its colour over the maps, darker by the maps'
      grey.
    - **Where a surface is named.** `content/surfaces/` and `content/dress/` are in no
      `Content`: with the proof's files in the copy of the tree the rules' hash and the
      content's are `main`'s, and the game server's bundle is `main`'s byte for byte apart from
      region comments. Had none of that held, the phase would have stopped here.
    - **The editor writes what the game reads.** The Level tab's Surfaces picks a surface for
      the floor and each kind of block; Export and Save to project carry `dress/<level>.json`
      through the dress's schema; `dressProblems` is listed there and run on what ships by a
      test. Held in jsdom (`LevelDress.test.tsx`, `contentDiff.test.ts`, `contentWrite.test.ts`,
      `contentSave.test.ts`); not driven in a browser, where the workbench asks for an admin's
      sign-in. **`contentProblems` was left as it is**: a dress is no `Content`, and its check
      is `dressProblems`, with the same three users.
    - **What reads a block's or the floor's look**: nothing outside `createWorld`. The Level
      tab's map draws from the level's data, the debug view from the colliders, the camera and
      the rules from the boxes. A dressed mesh is named (`DRESSED_NAME`, `FLOOR_NAME`) as the
      plain blocks' is.
    - **Programs.** This tree links, before the first step and after it, the programs `main`
      links, on the same steps, on every tier, for one player and eight (after the first step:
      steps 1559, 2153, 2154, 2177, 2393 and 2399 for one player on Low and Medium). The dressed
      yard links one or two more, all before the first step: the surface's own, and for one
      player the plain floor's a second time (it is let go of with the plain floor and asked for
      again by what shares it). None is late, and High's late programs are `main`'s (five, at
      steps 1299, 2153, 2154, 2177 and 2399 with eight players).
    - **On the GPU**, two games in a row, each let go of twice, with a resize at step 700 for
      one player (Low, Medium and High) and without one for eight (Medium and High), on this
      tree and on the dressed yard: what is left is what `main` leaves (both contexts lost,
      nothing thrown, the second game's fingerprint the first's). Before it is let go of a game
      of eight on High holds 66 textures where `main`'s holds 111, and the dressed yard's two
      more.
    - **Fingerprints** are `main`'s on every tier, for one player and eight (they count draws
      and triangles, and nothing drawn changed): `26c18753`, `e1190a6a` and `377225f6` for one
      player on Low, Medium and High, `e126c662`, `5e16d03c` and `cdfacfed` for eight. The
      dressed yard's are its own (a draw fewer): `a702a704`, `93f1ebf7`, `bf874ef5`, and
      `c4e3c609` and `3cf1e028` for eight on Medium and High.
    - **The picture, against `main`'s same tier**, on a fixed clock at 1920 × 1080: 16 marked
      frames for one player and eight, with the shipped look and "As it was", on Low, Medium and
      High, and eleven paused and slowed frames a tier and scene. With no surface named and no
      map changed, **258 of 258 frames are `main`'s to the pixel**, on the final build. The two
      changes meant, each on its own, were shown and wait on the owner:
      - **Where a surface is** (the yard in the wall's concrete, the proof alone: nothing of it
        ships). The floor's flat green and its grid of lines become the maps; a plain block's
        colour becomes the maps, or tints them. Shown near, at a slant to the horizon, far,
        across the edge of the sun's shadow, under her beam, through the scope and where the
        maps repeat: `surface-<tier>.png`, whole frames in `surface-whole-<tier>.png`, eight
        players in `surface-whole-high-eight.png`, the floor alone, the blocks alone and tinted
        in `surface-parts-high.png`. Causes: the maps' colour in place of a flat one, lit as the
        flat one was (the sun's shadow falls on it, her beam's light on it on High, the lens
        shows it); the normal map's shading; the grid's lines gone from a dressed floor. The
        picture's stains come back every 2.3 m in a grid, most of all on the floor: it is one
        slab's photo, and no floor's. Everything a surface does not cover is `main`'s: the wall
        (a prop) is the same to the pixel.
      - **Where a map is made smaller** (the cap above, the page's switch alone): a body's
        finest detail softens, the most through the scope. `cap-1024-<tier>.png`,
        `cap-512-<tier>.png`.
    - **The interface** draws on the dressed yard the pixels it draws on `main`: 54,288 over the
      16 frames for one player on Medium against 53,774, and 360,201 against 360,255 for eight
      on High. Much of it is see-through, so its pixels show the world behind them: 99.98% and
      100% of them are no further from `main`'s than the world behind them is, and the same way.
      On this tree, with no surface, the frames with no interface are `main`'s to the pixel too.
    - **three.js's new renderer** draws this tree as it draws `main`, to the pixel, on WebGPU
      and on its WebGL 2 backend (64 frames: 16 for one player and eight on each). It uploads a
      texture for each copy whatever they show, so nothing is saved there: the count gives 1,219
      MB of maps for eight players, and the record says `shared: false`. It draws the dressed
      yard by the same path (a standard material), with no node of ours.
    - **Timed runs**, on mains power. One queue timed frames with the cap off, at 60 a second
      against the budget and behind the fence, both scenes at 1920 × 1080 and 3840 × 2160, each
      part's cost on its own (the surface on the floor, on the blocks, on both; the maps capped)
      and loading, warm and cold. It runs only on the mains, waits by itself off them and drops
      a run the mains left during. The laptop was on them from 01:59 to 04:29 on 2026-12-29,
      from 09:22 to 13:52 and from 14:07 to the last run at 15:00; off them it was unplugged,
      asleep the first time, and nothing ran. 613 runs are in, `main` and this tree one after
      the other, the first of the two changing from pair to pair. One run was cut by the power
      going (eight players on Medium at 60 a second, this tree's seventh) and made again nine
      hours after its pair: that pair is in the table and noted under it. Every run of this tree
      drew `main`'s fingerprints.
      - **With the cap off** at 1920 × 1080, seven pairs on Medium and High and two on Low:

        | Tier, players | Frames a second | Pairs with this tree's higher | The page's submit, median (ms) |
        | ------------- | --------------- | ----------------------------- | ------------------------------ |
        | Low, one      | 628.0 → 627.1   | 1 of 2                        | 0.41 → 0.41                    |
        | Low, eight    | 310.3 → 304.4   | 1 of 2                        | 1.02 → 1.05                    |
        | Medium, one   | 501.6 → 502.1   | 2 of 7                        | 0.70 → 0.72                    |
        | Medium, eight | 261.9 → 267.1   | 5 of 7                        | 1.31 → 1.27                    |
        | High, one     | 282.5 → 282.7   | 4 of 7                        | 2.40 → 2.37                    |
        | High, eight   | 197.7 → 200.6   | 7 of 7                        | 2.10 → 2.07                    |

        Level for one player. For eight on Medium and High this tree is 1.5 to 2% ahead, in
        twelve pairs of fourteen. What changed for them is that every copy of a model draws with
        its file's one set of maps, where each drew with its own; that this is the cause, and
        whether the card or the driver gains by it, was not measured apart. Two pairs on Low do
        not show it.

      - **Behind the fence** (the card waited for after every frame, so a wait is one frame's
        own) at 1920 × 1080, seven pairs on Medium and High and four on Low. The card's wait at
        the median and at the 95th percentile, and the page's own part of the frame at its 95th
        percentile, in ms:

        | Tier, players | The card's wait, median | Its 95th percentile (10) | Pairs with this tree's lower | The page's part, 95th percentile |
        | ------------- | ----------------------- | ------------------------ | ---------------------------- | -------------------------------- |
        | Low, one      | 3.15 → 3.17             | 4.25 → 4.28              | 1 of 4                       | 3.05 → 3.05                      |
        | Low, eight    | 4.38 → 4.27             | 5.74 → 5.71              | 2 of 4                       | 5.06 → 5.02                      |
        | Medium, one   | 4.10 → 4.35             | 5.47 → 5.69              | 3 of 7                       | 2.52 → 2.51                      |
        | Medium, eight | 5.26 → 5.24             | 7.48 → 7.42              | 5 of 7                       | 5.33 → 5.32                      |
        | High, one     | 6.45 → 6.41             | 8.79 → 8.81              | 5 of 7                       | 2.72 → 2.71                      |
        | High, eight   | 7.38 → 7.35             | 9.92 → 9.98              | 4 of 7                       | 5.93 → 5.90                      |

        **Not told apart**: the pairs' differences go both ways, and two runs of one site differ
        by more (for one player on Medium `main`'s runs read 5.40 to 5.90 ms at the 95th
        percentile and this tree's 5.32 to 5.88; the middle of the pairs' differences is 0.02).
        Every tier is under the line of 10 on both sites but eight players on High, on it on
        both as phases 5 and 6 found it (9.44 to 10.41 on `main`, 9.35 to 10.36 here).

      - **At 60 a second, against the budget**, at 1920 × 1080, seven pairs on Medium and High
        and two on Low, in ms; every frame came 16.67 ms after the last on both sites:

        | Tier, players | The page's work, 95th percentile (8) | The GPU's timer, 95th percentile (10) | The longest frame (50) | Runs over it |
        | ------------- | ------------------------------------ | ------------------------------------- | ---------------------- | ------------ |
        | Low, one      | 5.44 → 5.28                          | 3.79 → 3.22                           | 47.7 → 48.3            | none         |
        | Low, eight    | 5.60 → 5.69                          | 5.58 → 5.69                           | 49.8 → 47.2            | 1 → 0 of 2   |
        | Medium, one   | 5.82 → 5.85                          | 4.30 → 4.30                           | 48.3 → 50.0            | 2 → 2 of 7   |
        | Medium, eight | 5.82 → 5.76                          | 7.60 → 7.86                           | 47.1 → 47.2            | none         |
        | High, one     | 5.85 → 5.62                          | 16.41 → 16.56                         | 48.0 → 47.3            | 0 → 2 of 7   |
        | High, eight   | 6.11 → 6.07                          | 16.79 → 17.19                         | 48.2 → 48.5            | none         |

        **Low and Medium meet the page's line and the card's on both sites. High meets the
        page's and misses the GPU's timer on both, as since phase 4** (the card's own time is
        behind the fence, above: under its line for one player, on it for eight). For eight on
        Medium the six pairs made together read the GPU's timer at 7.66 → 7.65; the seventh run
        of this tree, made alone nine hours later, read 9.23. **The longest frame is the laser's
        cut on both** (step 2,506, 42 to 51 ms of it the rules, which are `main`'s to the byte):
        over its line in 3 of `main`'s 32 runs and in 4 of this tree's 32, where phase 6 found 3
        and 5 of 48. The two sites are not told apart on it, and no part of this phase is in
        that frame's rules.

      - **3840 × 2160.** One pair a measure on every tier came with the queue, and four behind
        the fence on Medium. Phase 6 found the card's time in these cells to read at levels that
        change from run to run, and the first pairs disagreed, so 64 more runs were made from
        14:07 to 15:00 for High at a render scale of 0.5 and for Medium. With them both sites
        read at both levels, and neither is above the other across the cells.
        - **High at a render scale of 0.5**, the cell the phase is held to: four pairs behind
          the fence and at 60 a second, three with the cap off. At 60 a second the page's work
          is 6.22 → 6.18 ms for eight players and 5.48 → 5.40 for one at the 95th percentile,
          under its line on both sites in every run; the GPU's timer reads 18.44 → 19.09 and
          18.23 → 18.52, missed on both as at 1920 × 1080; the longest frame is 48.6 → 49.2 and
          47.4 → 48.5, the cut, over its line in one run of four on each site with eight
          players. **So this tree meets every line `main`'s meets there.** Behind the fence the
          card waits 9.02 → 7.70 ms at the median and 11.02 → 10.53 at the 95th percentile for
          eight players (shorter here in three pairs of four; `main`'s runs 10.00 to 11.36, this
          tree's 10.49 to 11.05), and 7.45 → 8.17 and 9.60 → 9.83 for one (longer here in three
          pairs of four; 9.31 to 9.81 and 9.44 to 10.27). The two scenes go opposite ways: not
          told apart. For eight players both sites read over the line of 10 that afternoon,
          where phase 6 read today's `main` at 9.87 (9.84 to 10.34), and `main`'s own morning
          run read 10.00 against 10.97 to 11.36 after 14:00. With the cap off 194.5 → 189.4
          frames a second for eight (this tree's five runs 188.5 to 201.5, `main`'s three 192.7
          to 214.5) and 268.3 → 265.5 for one (this tree's 253.1 to 285.9, `main`'s 261.3 to
          277.4).
        - **Medium.** Behind the fence for eight players, eight pairs: the card waits
          9.16 → 9.67 ms at the median and 11.84 → 13.18 at the 95th percentile, longer here in
          six pairs of eight (the first four, then two of the next four). The runs of both sites
          lie at two levels, about 8.5 to 9.2 and 9.4 to 10.0: three of `main`'s eight are at
          the higher and six of this tree's. For one player, four pairs: 9.00 → 9.05 and
          12.60 → 12.59, two pairs each way. With the cap off, five pairs: 158.7 → 160.5 frames
          a second for eight (higher here in four of five) and 192.7 → 192.4 for one, where
          three pairs are within 0.3 and two of this tree's runs read lower (155.1 and 187.0).
          At 60 a second, three pairs: the page's work 5.93 → 5.64 and 5.25 → 5.32 ms, the GPU's
          timer 13.01 → 13.26 for eight (over its line on both sites in every run) and
          9.46 → 10.03 for one (on it: 7.44 to 10.39 on `main`, 9.89 to 10.77 here, where phase
          6 read 9.5 to 10.3). **Eight players' wait behind the fence leans against this tree
          and is not settled**: six pairs of eight is what chance gives one time in seven, it is
          one cell of some forty, nothing this tree draws differs (the frames are `main`'s to
          the pixel and the draws the same), and the cell next to it, High at 0.5, leans the
          other way. No budget line rests on it: no player's page draws eight players' models.
        - **Low**, one pair: 221.2 → 231.9 and 311.0 → 303.3 frames a second with the cap off;
          behind the fence 6.01 → 6.19 and 8.91 → 9.63 ms for eight, 4.94 → 4.99 and 7.70 → 7.57
          for one; at 60 a second the GPU's timer 10.82 → 12.43 for eight (over its line on
          both, as phase 6 found) and 7.44 → 7.58 for one. **High at 1**, one pair: 69.4 → 71.7
          and 76.7 → 74.2 frames a second; behind the fence 14.44 → 14.39 and 17.41 → 17.38 for
          eight, 13.44 → 14.82 and 16.39 → 19.59 for one. On neither site is the GPU's line in
          reach there (its timer reads 34 to 57 ms), as before. A single pair in these cells is
          not a finding.
        - **The dressed yard on High at 0.5**, two rounds beside this tree: behind the fence
          7.50 → 7.41 and 7.35 → 7.49 ms at the median for eight players (10.23 → 10.45 and
          10.37 → 10.05 at the 95th percentile) and 6.64 → 6.70 and 6.65 → 6.58 for one; at 60 a
          second the page's work 6.06 → 5.95 and 6.00 → 6.04 for eight and the GPU's timer
          18.35 → 17.11 and 17.12 → 17.91; with the cap off 200.8 → 215.4 and 200.9 → 201.2
          frames a second for eight and 285.9 → 280.0 and 284.8 → 279.3 for one. Not told apart
          from this tree, but one player's 2% with the cap off.
      - **Each part on its own**, at 1920 × 1080: three rounds on Medium and High and two on
        Low, the sites in turns, each against this tree in the same round. Numbers are this
        tree's, then the part's.
        - **The surface** (the proof's, 512 px, the yard dressed in it). With the cap off one
          player's frames a second fall with the floor dressed, in every round: 503 → 482 on
          Medium (0.09 ms a frame), 284 → 280 on High, 620 → 614 on Low; the blocks alone take
          7, 3 and 5 away, and both 23, 5 and 12. With eight players the cap off tells nothing
          apart (267 → 264 on Medium, 201 → 201 on High). Behind the fence the card waits longer
          for eight players with floor and blocks both dressed, in every round: 5.17 → 5.44 ms
          at the median on Medium, 7.37 → 7.74 on High and 4.19 → 4.61 on Low, and 7.26 → 7.61,
          10.22 → 10.60 and 5.74 → 6.19 at the 95th percentile. For one player 4.68 → 4.69,
          6.49 → 6.52 and 3.27 → 3.38: longer by 0.1 to 0.2 in most rounds, inside what a site's
          own runs move by (this tree's 4.01 to 4.82 on Medium). The page's own part is level
          (5.32 → 5.28 for eight on Medium). At 60 a second, two rounds, the dressed yard meets
          every line this tree meets: on Medium the page's work is 5.83 → 5.71 and 5.85 → 5.77
          and the GPU's timer 7.55 → 8.41 and 4.14 → 4.54, under its line; on High the timer is
          16.53 → 17.97 and 16.41 → 17.35, over it on both. So one surface of 512 px costs the
          card 0.3 to 0.4 ms a frame with eight players and about 0.1 with one. A surface of
          1,024 px was not timed. The dressed build with nothing worn is this tree's: its
          fingerprints, and no time told apart.
        - **The maps capped at 1,024 px** (the page's switch alone): no time is told apart. With
          the cap off 267 → 268 and 503 → 505 frames a second on Medium and 284 → 284 for one
          player on High; for eight on High 201 → 213, inside what that cell's rounds move by
          (the build with the floor dressed read 208 there). Behind the fence 5.17 → 5.15 and
          4.68 → 4.20 ms at the median on Medium, 7.37 → 7.72 and 6.49 → 6.72 on High,
          4.19 → 4.02 and 3.27 → 3.34 on Low, and capped at 512 px on Low 4.26 and 3.18. **A cap
          buys memory (151 MB at 1,024 px) and no frame time on this machine.**
      - **Ready to play**, from the page's start to the first step. Over every full run at 1920
        × 1080 (21 a site on Medium and High, 8 on Low): **eight players are ready 0.8 s
        sooner**, 4.39 → 3.58 s on Medium, 4.47 → 3.57 on High and 4.20 → 3.35 on Low, and the
        runs of the two sites do not meet (4.28 to 4.66 on `main` on Medium, 3.45 to 3.68 here).
        One player is 0.02 to 0.05 s sooner: 2.70 → 2.66, 2.71 → 2.69 and 2.66 → 2.61, inside
        the runs' spread. What this tree does not do at load is put a file's maps on the card
        again for each copy; the files fetched (7,720,868 bytes) and the pictures decoded are
        `main`'s.
      - **Loading timed on its own**, warm (the browser's caches hold the files and the
        programs), four runs a site in turns, the game stopped at step 700: ready in 4.35 → 3.48
        s for eight players on Medium and 4.37 → 3.54 on High; for one player 2.69 → 2.65 and
        2.72 → 2.67 (on Medium the four runs of a site do not meet: 2.68 to 2.72 against 2.64 to
        2.67). The dressed yard is ready in 3.50 and 3.50 s for eight and 2.66 and 2.69 for one,
        as this tree, and fetches 7,805,316 bytes, 84,448 more. **Cold** (a browser of its own
        each run, on a profile made for it and thrown away: no file and no program kept), one
        player on Medium, three runs a site in turns: 2.82 → 2.79 s, the dressed yard 2.80; each
        site's first cold run is its slowest (4.19, 3.68 and 3.16 s, in the order they ran).
      - **The pictures' decodes, timed.** One player's 14 pictures are decoded within 0.17 to
        0.18 s of the first one's start on both sites on Medium (0.38 to 0.57 s after the page's
        start, warm). Eight players' 56 on Medium take 1.33 s from the first to the last on
        `main` (0.78 to 2.11 s after the start) and 0.51 s here (0.78 to 1.28 s): the same
        decodes end sooner where the page is not putting each copy's maps on the card beside
        them. The game's four files hold 11 pictures by their sizes, so decoding a file's
        pictures once a game would take 3 of one player's 14 decodes away and 45 of eight
        players' 56: for eight players some part of that half second, and for one player next to
        nothing. The dressed yard decodes two more (16 and 58).
      - **The frames with a name**, at 60 a second, the page's work in ms at the middle of the
        runs: the first blast (step 2,153) 12.1 → 12.5 for eight players on Medium and
        14.3 → 11.8 for one; step 2,399, 18.0 → 17.9 and 18.9 → 20.1; on High 11.6 → 11.0 and
        13.9 → 13.8, then 15.6 → 15.5 and 17.1 → 17.0. Behind the fence, where a frame is its
        own: 9.4 → 9.3 and 8.7 → 8.3, then 16.1 → 15.7 and 15.4 → 15.3 on Medium. Level.
        **Programs made late are `main`'s**, on the same steps in every run of both sites (six
        steps on Low and Medium: 1,299 for eight players or 1,559 for one, then 2,153, 2,154,
        2,177, 2,393 and 2,399; five on High, without 2,393), and the dressed yard makes none
        later than this tree does.
    - **No rule changed.** The rules' hash is `9f038ea763f44781` and the content's
      `60b5549e94841334`; the game server's bundle is `main`'s byte for byte apart from region
      comments, so a merge redeploys no server; every part of `pnpm check` passes (4,582 tests)
      and `pnpm build` passes. `pnpm assets` passes: `assets/` is 9.23 MB of 12, and the
      heaviest game's models 214.04 MB of 384. **The first page** names the same 23 files and
      its code is `main`'s to the byte, bar the lists of chunks three of them preload: 342,324
      bytes gzipped against 342,234, 90 more, all of it the names of three new chunks
      (`surface`, `videoMemory`, `surfaces`) in the lists of `badge` (37), `index` (32) and
      `routes` (14), and a byte here and there for the chunks' new names. The store
      (`infra/assetStore.ts`), which is on that page, is `main`'s: the first way of sharing put
      52 bytes in it, and was moved into the engine.
    - **Not driven**: Firefox, Safari and a phone; only this M1 Pro was measured. The
      workbench's Level and Assets tabs in a browser (an admin's sign-in). A preview's context
      beside a game's. The resize in the games made twice was made for one player, not for
      eight. A surface of 1,024 px, a surface with a roughness map, and two surfaces on one
      level were not drawn: the proof is one surface of 512 px.
    - **Decided on 2026-12-29**: the owner took every suggestion as it was made, the first time
      before the timed runs and the second after them. The budgets stay as made (a character 70
      MB on the card, a prop, a weapon and a surface 18, the models of a game 384). No map is
      made smaller, no tier caps its maps and no KTX2 is built; were a phone's memory to ask,
      Low capped at 1,024 px is first. The dressed yard's look, a block's tint and no grid on a
      dressed floor are accepted as a mechanism alone: nothing of it ships, and the look is
      judged again on real pictures. `dressProblems` stays beside `contentProblems`. The first
      page's 90 bytes of new names are accepted. Decoding a file's pictures once a game is left
      until a page draws eight players' models, which no player's page does today (timed above:
      45 of their 56 decodes, some part of half a second). Eight players' wait behind the fence
      on Medium at 3840 × 2160 is left as it is, not settled: no budget line rests on it, and
      sixteen more pairs would tell.
    - **Still open.** The pictures of the floor and the blocks, the owner's to give
      (`assets/surfaces/README.md` says what each must be): two to begin with, ground for the
      floor and concrete or plate for the blocks.
  - **Phase 8 held against it** (2026-12-29 and 30; characters that hold up close, see
    [docs/game/models.md](game/models.md)'s "A suit's lights are a mask in the file"): the
    baseline's commit (`5f1ca82`) and this tree, each built as its site is built, each on a static
    server of its own, played in headless Chrome, full length, seed 7. **No model was given, so none
    came in and no shipped file changed: what is built is what the code needs for a model that holds
    up close, proven on copies of today's three that are in no build. A suit's lights are a small
    grey mask in the model's file: they glow on High, through the bloom, and are paint on Low and
    Medium, where the mask never goes up to the card; both flashes cover the whole body as they did,
    and the pieces of a cut have their lights out. With today's models every frame is `main`'s to
    the pixel on every tier (258 of 258), and what a game holds, links and frees is `main`'s to the
    count. At 1920 × 1080 each tier meets every line of the budget `main`'s meets, as does High at a
    render scale of 0.5 at 3840 × 2160, and no frame time is longer than `main`'s by more than
    `main` differs from itself: three readings leaned against this tree, and none repeated with
    `main` run a second time beside them. A suit's lights and occlusion cost no frame time that
    shows. Occlusion is read by three.js as a file gives it and nothing was built for it: on today's
    models it is hard to see. Triangles were measured and none added: both enemies at 15,000 put the
    killing cut over 50 ms in sixteen runs of sixteen, so an enemy stays at 10,000; Alice is never
    cut, and hers cost the card: eight of her at 30,000 triangles miss the GPU's line on Medium in
    three runs of three, at 18,820 two of three meet it, and what shows up close (her head, hands
    and shoulders) asks for about 15,000. The longest frame, the killing cut, is over 50 ms in 4 of
    `main`'s 84 runs at 60 a second and in 3 of this tree's 111, none of them among the 78 run
    beside `main`.** The timed runs are on mains power, from queues that wait by themselves off them
    and drop a run the mains left during: 909 runs from 17:13 on 2026-12-29 to 05:38 on 2026-12-30,
    the laptop on the mains and its lid open through every one. The lid was closed and the charger
    taken at 05:39:44, which ended the last queue two runs in (her copy of 15,000 triangles: one
    run, not a finding). Counts, sizes and pixels come from a fixed clock, repeat to the digit and
    do not depend on the power. MB is a million bytes.
    - **No model was given, so none came in.** `assets-raw/` holds a drone, the exosuit, the Iron
      Reaper, the wall and a photo of worn concrete: no new model of Alice and no picture of her. No
      shipped file changed (`assets/` is 9.23 MB of 12 as it was), and the phase is what the code
      needs for a model that holds up close, proven on copies of today's three that are in no build
      of the site: the runner with its suit's strips keyed into a map of lights and put through the
      intake's own shrink, Alice with a patch keyed the same way (she has no lights painted: it
      lands on her face, and proves the player's path, not a look), each model with occlusion baked
      into its roughness and metal map's red channel, Alice at 30,000 triangles and both enemies at
      15,000 (each triangle split, which adds none of the shape a new model would have: it measures
      the cost, not the look), and a walk backward for her in a file of its own. What a file must be
      to come in and to hold up close is in `assets/characters/README.md`.
    - **Where the three models stand, counted** (`pnpm assets`, and each file read):

      | Model                       | File            | Triangles, vertices | Clips                                 | Maps              | On the card | Left of 70 MB |
      | --------------------------- | --------------- | ------------------- | ------------------------------------- | ----------------- | ----------- | ------------- |
      | Alice (`player`)            | 2,052,080 bytes | 10,000, 9,435       | 7, and her death in a file of its own | three of 2,048 px | 67.62 MB    | 2.38          |
      | Moltar (`moltar`)           | 2,385,820 bytes | 10,000, 9,913       | 7                                     | three of 2,048 px | 67.64 MB    | 2.36          |
      | The runner (`enemy-type-2`) | 2,882,752 bytes | 10,000, 8,671       | 8                                     | three of 2,048 px | 67.59 MB    | 2.41          |

      Each is one mesh of one material on 24 bones, with a colour map, a normal map and a roughness
      and metal map. None has a map of lights, and none has occlusion: the red channel of each
      roughness and metal map is white (254 of 255 on average). Alice is hardly metal anywhere (1.1
      of 255 on average), Moltar and the runner about half (111 and 138). The colour maps are dark
      (40 to 59 of 255 on average). By the bone that moves each triangle most, Alice's head and neck
      have 2,192 of her 10,000 (2.4 times their share of her surface), her hands 409, her shoulders
      579; Moltar's head 473, his hands 813, his shoulders 1,100; the runner's head 818, its hands
      749, its forearms 2,045.

    - **What "up close" is.** The camera rests 3.2 m behind her with a field of view of 60°: she is
      about half the picture's height, and a pixel covers 3.5 texels of her maps. A wall behind her
      brings it in, to 0.35 m at the nearest; she is drawn solid down to 1.6 m and is gone by 0.7 m,
      so 1.6 m is the nearest she is seen whole: twice the pixels each way. Her portrait is 512 ×
      768 px of her whole body, and the Fit tab's preview is as near as its camera is put. An enemy
      is nearest through the PTR41's scope, 3.5×: at 10 m it is drawn as it would be at 2.9 m.
      Sixteen marks and eleven paused frames show none of that but the scope, so **33 close-ups were
      added** (the benchmark page's `near`, in no build of the site: the game's own camera is put
      near someone for one frame, so the tier's whole pipeline draws them close): her from behind at
      3.2 m and at 1.6 m, from the front and each side at 1.6 m, her head from the front and from
      behind at 1 m, her hands and her shoulders (steps 152 to 168); a soldier from the front, the
      back and the side at 3 m and its chest and head at 1.2 m (300 to 306); a runner from the
      front, the back and the side at 3.2 m and its chest at 1.6 m (600 to 606), as a shot hits it
      and flashes (849 to 852), shot dead, falling and fading (1010 to 1160), and under her beam
      until it kills it (2140 to 2240).
    - **Where today's models' faults show**, in those frames on High: Alice's colour map has light
      and shade painted in (a shine on her jacket's leather and shadows on her face that stay where
      they are as the sun moves round her: 154, 156, 158); her hair is one closed lump with spikes
      of a single triangle (154, 160); her fingers are one mass with lines painted on (156); the
      paint of her neck and collar is smeared (158). Her outline holds at 1.6 m: shoulders and
      sleeves show no corners. The enemies read very dark in the yard, their hands are lumps, and
      the runner's lights are thin painted strips (600 to 606). `her-near-<tier>.png`,
      `her-crops-high.png`, `her-crops2-high.png`, `enemies-near-high.png`. In `her-near-<tier>.png`
      the frame at 158 cuts her head low and the one at 162 shows her hip, not her hand: the
      framing's fault, not the model's.
    - **The glow: four ways, counted against the 70 MB.** A fourth map of the others' side does not
      fit: 22.4 MB beside 67.6. One of 1,024 px (5.6 MB) does not either. What fits:
      A small map of lights (built): 512 px is 1.4 MB with its mipmaps, which leaves a mesh 1.49 MB:
      an enemy's 15,000 triangles on any vertices, her 30,000 on 27,355 vertices at most. In the
      file it is a few strips of grey, 1,336 bytes more for the runner's copy and 1,004 for Alice's
      as lossless WebP. It goes up to the card on High alone.
      A mask in a channel a map already has (the roughness and metal map's red, white in every file
      today): nothing more on the card. But the standard material reads no light from that channel,
      so every body would need a node material of ours, on every tier: three.js writes a lit node
      material's shader in JavaScript at a body's first draw, 5 to 6 ms each
      ([docs/game/content.md](game/content.md)), and every character's pixels would change with it.
      Not built.
      The material's own colour: it lights the whole body, not its strips, unless the file's mesh is
      two materials, which is a second draw a body and a second look for the pieces of a cut. Not
      built.
    - **Why the map of lights is not the material's emissive map.** The emissive colour is the
      flashes': her body red as she is hurt (`playerView.ts`), an enemy's white as it is hit
      (`enemies.ts`). three.js multiplies that colour by the emissive map, so with a map there a
      flash would show on the lights alone. The intake makes the file's emissive map a grey mask
      (`maskLights`, `infra/assetShrink.ts`); as the file is loaded the mask is taken off the
      material and the emissive colour set back to black (`lightSuit`), so both flashes cover the
      whole body as they did (the runner's copy hit by a shot, step 850: the flash is over all of
      it, its lights showing faintly through). Hers was drawn as well (the benchmark page's `hurt`,
      in no build of the site: she is hurt at step 150, her copy with a map of lights beside this
      tree): on Low and Medium the seven frames through the flash are this tree's to the pixel, and
      on High the flash covers her whole body in both (279,597 pixels redder than before the hit at
      step 154 with the map, 279,530 without), her lights still glowing through it.
      `hurt-flash-high.png`. Where a bloom is, the mask is the material's light map: three.js adds
      it to the light the paint is lit by, so a strip glows in its own painted colour, `GLOW.lights`
      (8) times its paint, over the screen's white and so into the bloom. A light map lights paint
      only where it is not metal: the lights' paint must not be.
    - **What a suit's lights look like on each tier** (the runner's copy and Alice's, against this
      tree's with no mask). On Low and Medium they are paint: the mask never goes up to the card,
      and every frame is the unmasked copy's to the pixel (33 of 33 close-ups on Medium; 170 of 172
      of the marks and paused frames on Low and Medium, the two others a pixel that flickers on
      `main` itself, below). So a phone on Low pays nothing for them, a file's 1.3 kB aside; no
      phone was driven. On High the strips glow with a halo: 20 of the 33 close-ups differ (every
      one with the runner in it; up to 27% of a frame's pixels at 1.6 m with the halo, the strips
      brighter by 157 to 215 levels of 255), and 53 of the 86 marks and paused frames, by 5 to 94
      pixels a frame (the runner is far in those). They glow under her beam as well (2166), stay lit
      through the death of a body shot dead and fade as it fades (1010 to 1160: a choice, and the
      owner's), and are out on the pieces of a cut (below). The light over an enemy's head, its
      mood, is as it was. `runner-lights-high.png`, `runner-lights-states-high.png`.
    - **A lit body's programs are made at load and kept.** A material with a light map is drawn with
      programs of its own: three of them, the solid one and the fade's two. The first runs of the
      runner's copy on High made them again at step 2744: three.js lets a program go when the last
      material drawn with it is let go of, and the enemies' view lets an enemy's own materials go as
      its body is replaced, so when the last runner on the field went, so did its programs. Every
      other body shares one family of programs, which the next body always keeps. Now a lit model's
      stand-ins hold its three from the moment the model is in until the game is let go of (`isLit`,
      `keepFades` in `engine/fade.ts`, `keepLooks` in `engine/standIn.ts`; no stand-in is made for a
      model with no map of lights, so nothing is drawn or kept that `main` does not). With it the
      runner's copy makes three programs more than this tree before the first step on High (48 or 49
      against 45 or 46: `main`'s own count moves by one, run to run), and after it the same five as
      `main`, at steps 1559, 2153, 2154, 2177 and 2399. On Medium it makes what `main` makes (29,
      and 8 after). The same with the player's body the lit one (Alice's copy): 49 against 46 for
      one player and 77 against 74 for eight on High, the same five after, and this tree's own on
      Medium; eight players' copies have one mask on the card between them (1,398,100 bytes).
    - **Occlusion: read by three.js as the file gives it, and not built.** The standard material
      reads a file's occlusion from the red channel of its texture with the first set of
      coordinates, so a roughness and metal map that carries it costs nothing more on the card and
      no second set. The shrink keeps it (`pnpm characters`, `assetShrink.ts`: the reference and the
      channel), and WebP at the shipped quality keeps its shape: it is off by 2.7 to 3.2 levels of
      255 (root mean square), and the roughness and metal beside it by 0.1 to 0.35 more than they
      were. A map with it is larger, the channel no longer being flat: 209 to 266 kB for Alice, 343
      to 392 for Moltar, 396 to 426 for the runner, 136 kB for the three. Baked for each of today's
      models in scratch (the rest pose, each texel's share of the sky it sees), it averages 0.80 to
      0.90. three.js darkens with it the light that comes from all round (phase 1's surroundings),
      not the sun's: in the 33 close-ups it changes 0.4 to 13.7% of a frame's pixels on every tier,
      by 1.0 to 2.7 levels on average and 55 at most. **On today's models it is hard to see**: they
      are dark, and where it falls (her face under her fringe and her chin, the hollows of the
      enemies' armour) their colour maps are shaded already. `occlusion-her.png`,
      `occlusion-enemies.png`. **Not built**: Meshy's files carry no occlusion, so reading it means
      a bake in the intake, and today's colour maps have their shade painted in, so on them it
      darkens twice. It is to decide on Alice's new model, whose colour map is to have none.
    - **What triangles cost besides drawing.** An enemy's are paid at every cut (`pnpm bench:cuts`,
      five runs each, on Moltar's model and on its copy of 15,000 triangles): a cut is 4.46 to 5.00
      ms on average at 10,000 (4.46 to 4.70 at the median) and 6.19 to 6.56 at 15,000 (5.99 to
      6.14), posing the body for it 0.77 ms and 0.91, one ray of her beam against it 0.09 ms and
      0.13 to 0.15 (`engine/beamMeet.ts`: a step's rays 0.18 to 1.17 ms, and 0.27 to 1.67), and 30
      cuts in a row leave 20,894 triangles and 28,230, of the 150,000 `PIECE_BUDGET` allows. **So a
      cut of an enemy at 15,000 triangles is about 1.5 ms longer, a third**, and the killing cut at
      step 2506 is the frame nearest the 50 ms line. No enemy's file changed, so no cut is longer
      than it was; a new enemy's model keeps the cut by coming in at 10,000 triangles, or by being
      cut as a mesh apart from the one drawn (not built). Alice is never cut, and no beam is aimed
      at her: her triangles cost drawing and skinning alone. On the card her copy of 30,000 is 68.32
      MB (21,397 vertices) and its file 2,602,720 bytes (550,640 more); Moltar's and the runner's of
      15,000 are 67.82 and 67.76 MB, 137,216 and 136,172 bytes more: all inside a model's 3.5 MB and
      a character's 70 MB, and `assets/` would be 10.05 MB of 12 with the three.
    - **The hashes, and the way that moves neither.** A character's `clips`, `hold`, `holds`,
      `height` and strides are content, and the content's hash counts them. A model's file is not:
      it is found by its path (`characters/<id>/model.glb`) and by the clips' names its definition
      gives. So a new model moves no hash if it keeps the file's path, has clips of the names the
      definition names (the README lists them for each model), is fitted by the loader to the
      definition's height as today's is, and is of today's build, so that the `hold` still puts the
      weapon in its hands. The intake's `--clip <slot>=<name>` writes the definition's `clips`,
      which is content: a clip Meshy names otherwise is to be renamed in the file before the intake,
      not mapped. What cannot be promised before a model is in is the `hold`: a body with longer
      arms or wider shoulders needs it fitted again in the Fit tab, and that moves the content's
      hash and redeploys the game server. Nothing of the kind was done: both hashes are `main`'s.
    - **The motion.** Which clip plays is chosen in two places: what a body is doing is a rule
      (`gaitOf`, `lib/character.ts`, which the game server does not run and the rules' hash does not
      cover), and which of the file's clips shows it is the engine's (`createAnimator`,
      `engine/character.ts`: idle, walk, run, the walk backward, the jump, the death, and the same
      with the weapon up). A clip in a file of its own is found by its slot's name (`CLIP_FILES`:
      `characters/<id>/animations/<slot>.glb`), which is no key of content. Proven on a walk
      backward for Alice in `animations/back.glb` (20,604 bytes, fitted with
      `scripts/take-animation.mts`): she backs up with it where today the walk plays backward, and
      neither hash moves. No clip was added to the game and no new way of moving was built: none was
      asked for.
    - **Fitting.** Nothing to fit came in. The Fit tab's preview, the portrait and the Arena load a
      model through `loadModel` (`engine/character.ts`) as the game does, with no bloom told: a
      suit's lights are paint there, and a portrait drawn from a model with lights is drawn so.
      `portraits/<id>.webp` did not change. None of the three was drawn with a scratch copy: a
      preview is the studio's page, which the benchmark's page does not have.
    - **The intake** (`pnpm asset:add`, `pnpm characters`). A file's emissive map becomes the mask:
      grey (the brightest of its three channels), 512 px at most, lossless WebP, and the same again
      if the file goes through twice. The other maps are compressed as they were, the emissive slot
      passed over, so the mask is never made lossy; the colour map stays sRGB and the three others
      are read as numbers, the mask among them. The video memory's line counts the mask
      (`modelVideoBytes` reads every texture of the file): the runner's copy is 68.98 MB of 70 and
      Alice's 69.02, and a file whose map of lights could not be made small enough to fit is refused
      as any file over its line is. Held on files made by hand (`infra/assetInspect.test.ts`,
      `infra/testModel.ts`'s `TEST_LIGHT`).
    - **What reads a character's mesh or look, and what it does with lights.** The slicer reads the
      posed mesh and the body's material for the pieces' look (`engine/cutLook.ts`: its three maps):
      a wreck's material has its lights out (`lightsOut`), so the pieces of a cut are lit as
      `main`'s are. Held on the card: with the soldiers drawn with the runner's copy, masked and
      not, the frames differ while the body lives (35,251 pixels at step 2490) and are the same to
      the pixel from the killing cut on (2507 to 2590). The beam reads positions alone
      (`engine/beamMeet.ts`). The flashes are above. The death's fade is drawn with the lit body's
      own two programs, kept as above. The scope's lens draws the same scene with the same
      materials. The online view (`engine/createOnlineGame.ts`, untouched) is told of no bloom, so
      lights are paint there on every tier, High among them: a scratch page of it draws this tree as
      `main` to the pixel on Low, Medium and High, and Alice's copy with a mask as this tree. The
      previews are above.
    - **On the GPU, two games in a row**, each let go of twice, with a resize at step 700: this tree
      holds and frees what `main` does, to the count. On High a game has 54 framebuffers, 2 render
      buffers, 40 textures, 43 programs and 189 buffers, and 3, 0, 4, 1 and 1 are left when it is
      let go of (the benchmark page's own); on Medium 40, 0, 26, 26 and 182, and the same left. With
      the runner's copy on High there are 42 textures and 45 programs while it plays (the mask, and
      the bones of the model its stand-ins are drawn from) and the same left after. `Game.held()` at
      a run's end is `main`'s on this tree (470.2 MB for one player on High, 18 maps of the
      models'); the runner's copy holds 1.40 MB more on High (the mask, once a game: 1,398,100
      bytes, and 1,405,012 for eight players with their bones' textures) and nothing more on Medium
      and Low.
    - **The picture, against `main`'s same tier**, on a fixed clock at 1920 × 1080: 16 marked frames
      for one player and eight, with the shipped look and "As it was", on Low, Medium and High, and
      eleven paused and slowed frames a tier and look. With today's three models **258 of 258 frames
      are `main`'s to the pixel**, on the final build, and the 33 close-ups are the same before and
      after the stand-ins were built. **No picture of the game changed, so none waits to be
      accepted.** What a new model would change was drawn on the copies, each against this tree, and
      is the owner's to see before a model is made, not to accept: a suit's lights (above),
      occlusion (above), and triangles: Alice's copy of 30,000 changes her own nine close-ups on
      Medium and one more (2.2 to 12.8% of a frame's pixels, by 1.9 to 4.2 levels on average), and
      the enemies' of 15,000 change 28 of the 33. To the eye each copy is today's model: every new
      corner is posed and shaded by itself, so the shine of her jacket's leather and of the enemies'
      plates shifts along the old triangles' edges, and an outline moves by a pixel in places
      (`alice30k-near-<tier>.png`, `enemy15k-near-medium.png`, each with the difference eight times
      brighter). A split adds no shape: what 30,000 triangles look like on her head, hands and
      shoulders waits for a model made with them.
    - **One pixel flickers on `main`, and it is not this tree's.** A run of this tree on High, and
      later one of the runner's copy on Low, each differed from `main` by one pixel at steps 2154
      and 2161. Sixteen runs of `main` against itself on each of Low and High show it: one run of
      the sixteen on each tier has a pixel or two off there (at 820, 928 by one level and at 804,
      918 by five on Low; at 833, 922 by one and at 804, 918 by two on High). Its cause in `main`
      was not found. The hold's 258 are runs where it did not show.
    - **three.js's new renderer** draws this tree as it draws today's models, and draws a suit's
      lights as paint: `Drawer.glows` is false there, since no bloom is, so the mask is never a
      light map. On WebGPU and on its WebGL 2 backend the runner's copy and Alice's are this tree's
      to the pixel on High (steps 150, 600 and 1010). The readout and the benchmark's record say
      which renderer drew, as they did.
    - **Timed runs**, on mains power. One queue timed frames with the cap off, behind the fence and
      at 60 a second against the budget, both scenes at 1920 × 1080 and 3840 × 2160, each part's
      cost on its own (a build each: the runner's copy with its map of lights, the three with
      occlusion, Alice at 30,000 triangles, both enemies at 15,000, one more clip of hers) and
      loading, warm and cold. It runs only on the mains, waits by itself off them and drops a run
      the mains left during. The laptop was on them from the first run at 17:13 on 2026-12-29 to the
      last at 01:41 on 2026-12-30: no run was dropped. 717 runs are in it (216 with the cap off, 216
      behind the fence, 152 at 60 a second, 133 loads), `main` and this tree one after the other,
      the first of the two changing from pair to pair. Every one of this tree's 228 runs drew
      `main`'s fingerprints and made `main`'s late programs. Three shorter queues followed it the
      same night, each below: the repeat with `main` against itself, her triangles against the
      budget, and the longest frame once more.

      **With the cap off** at 1920 × 1080, seven pairs on Medium and High and four on Low:

      | Tier, players | Frames a second | Pairs with this tree's higher | `main`'s runs  | This tree's runs | The page's submit, median (ms) |
      | ------------- | --------------- | ----------------------------- | -------------- | ---------------- | ------------------------------ |
      | Low, one      | 597.4 → 599.9   | 3 of 4                        | 596.7 to 598.7 | 595.5 to 601.5   | 0.43 → 0.43                    |
      | Low, eight    | 291.9 → 289.5   | 1 of 4                        | 290.8 to 292.8 | 288.0 to 304.5   | 1.03 → 1.03                    |
      | Medium, one   | 486.1 → 484.3   | 1 of 7                        | 476.2 to 489.8 | 479.5 to 487.0   | 0.72 → 0.72                    |
      | Medium, eight | 254.8 → 255.6   | 5 of 7                        | 250.4 to 255.6 | 254.3 to 268.7   | 1.29 → 1.28                    |
      | High, one     | 269.2 → 269.6   | 4 of 7                        | 265.7 to 270.7 | 255.4 to 270.9   | 2.37 → 2.34                    |
      | High, eight   | 197.2 → 195.0   | 1 of 7                        | 187.6 to 207.8 | 190.9 to 200.6   | 2.09 → 2.12                    |

      Level: this tree's is the higher in some cells and the lower in others, and in none by more
      than a site's own runs differ. With today's models it draws what `main` draws, call for call
      (the fingerprints, above). Eight players on High read 2 frames a second under `main` in six
      pairs of seven, so that cell was run again with `main` against itself (the repeat, below): it
      did not repeat.

      **Behind the fence** (the card waited for after every frame, so a wait is one frame's own) at
      1920 × 1080, seven pairs on Medium and High and four on Low. The card's wait at the median and
      at the 95th percentile, the page's own part of the frame at its 95th percentile, and the whole
      frame (the page's part and the wait, on average), in ms:

      | Tier, players | Wait, median | Wait, p95     | Page, p95   | The frame     | Pairs with this tree's frame longer | `main`'s frames | This tree's frames |
      | ------------- | ------------ | ------------- | ----------- | ------------- | ----------------------------------- | --------------- | ------------------ |
      | Low, one      | 3.36 → 3.42  | 4.50 → 4.63   | 2.72 → 2.61 | 5.14 → 5.16   | 3 of 4                              | 5.09 to 5.40    | 5.13 to 5.21       |
      | Low, eight    | 4.54 → 4.64  | 6.57 → 6.58   | 5.62 → 5.67 | 8.16 → 8.19   | 2 of 4                              | 8.15 to 8.20    | 8.11 to 8.32       |
      | Medium, one   | 4.65 → 4.56  | 5.96 → 5.97   | 2.48 → 2.51 | 6.16 → 6.02   | 1 of 7                              | 5.64 to 6.78    | 5.54 to 6.53       |
      | Medium, eight | 5.73 → 5.73  | 7.86 → 7.86   | 5.83 → 5.82 | 9.33 → 9.33   | 4 of 7                              | 8.79 to 10.23   | 8.71 to 10.19      |
      | High, one     | 7.02 → 8.08  | 9.31 → 9.60   | 2.78 → 2.82 | 8.99 → 9.61   | 6 of 7                              | 8.35 to 9.52    | 8.49 to 10.01      |
      | High, eight   | 7.82 → 8.08  | 10.59 → 10.89 | 6.54 → 6.38 | 12.09 → 12.49 | 6 of 7                              | 11.36 to 12.16  | 11.37 to 12.92     |

      On Low and Medium the frames are level. **On High this tree's frame read 0.4 to 0.6 ms longer
      than `main`'s in six pairs of seven**, for one player and for eight, though it draws the same
      calls with the same programs and holds the same bytes, and though the same site read 8.64 and
      11.47 ms in the parts' rounds some hours later (below). No reason was written for it: both
      cells were run again with `main` against itself (the repeat, below), and **it did not
      repeat**.

      **At 60 a second against the budget** (`BENCH_BUDGET`: a frame's 95th percentile 16.7 ms, the
      page's work 8, the GPU 10, the longest frame 50) at 1920 × 1080, the same pairs:

      | Tier, players | The page's work, p95 | GPU, p95      | Longest frame | Lines met, `main` and this tree | `main`'s longest frames | This tree's  |
      | ------------- | -------------------- | ------------- | ------------- | ------------------------------- | ----------------------- | ------------ |
      | Low, one      | 5.57 → 5.63          | 2.89 → 2.67   | 46.3 → 46.2   | all four, all four              | 45.1 to 47.4            | 45.6 to 46.5 |
      | Low, eight    | 5.89 → 5.86          | 5.17 → 5.34   | 47.3 → 47.9   | all four, all four              | 46.8 to 47.6            | 47.3 to 48.8 |
      | Medium, one   | 5.69 → 5.70          | 4.40 → 4.38   | 46.9 → 47.0   | all four, all four              | 45.9 to 48.2            | 46.4 to 48.2 |
      | Medium, eight | 6.15 → 6.20          | 9.30 → 9.36   | 48.3 → 48.0   | all four, all four              | 47.5 to 50.1            | 46.9 to 49.0 |
      | High, one     | 5.59 → 5.63          | 16.93 → 16.67 | 46.7 → 46.2   | all but the GPU's, the same     | 45.5 to 47.7            | 44.9 to 46.9 |
      | High, eight   | 6.45 → 6.42          | 17.10 → 17.24 | 48.4 → 48.6   | all but the GPU's, the same     | 47.0 to 49.6            | 47.7 to 49.7 |

      Every frame's 95th percentile is 16.67 ms on both. **Every run of this tree meets every line
      `main`'s run of the same tier meets**: all four on Low and Medium, and all but the GPU's on
      High, which `main` misses by as much (the card's own timer; it is 16 to 21 ms on both, this
      tree's lower in five pairs of seven for one player and higher in four of seven for eight). The
      longest frame is the killing cut at step 2506 on both; the runs over its line are counted
      below.

      **At 3840 × 2160**, four pairs a measure on High at a render scale of 0.5, which the phase is
      held to, and two on the others, where two pairs say level or not and no more:

      | Tier, players      | Frames a second, cap off | The frame behind the fence (ms) | GPU at 60 a second, p95 (ms) | Longest frame (ms) | Lines met, `main` and this tree                                                                                    |
      | ------------------ | ------------------------ | ------------------------------- | ---------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------ |
      | High at 0.5, one   | 281.1 → 281.1            | 8.50 → 8.52                     | 16.65 → 16.65                | 46.9 → 47.3        | all but the GPU's, the same                                                                                        |
      | High at 0.5, eight | 195.8 → 197.1            | 11.55 → 11.53                   | 17.14 → 17.27                | 48.3 → 49.4        | all but the GPU's, the same                                                                                        |
      | Low, one           | 323.6 → 326.0            | 7.50 → 7.49                     | 7.55 → 7.44                  | 46.8 → 45.4        | all four, all four                                                                                                 |
      | Low, eight         | 231.1 → 237.0            | 10.74 → 10.68                   | 11.83 → 12.07                | 47.3 → 47.8        | all but the GPU's, the same                                                                                        |
      | Medium, one        | 197.2 → 196.4            | 10.54 → 10.19                   | 10.45 → 10.34                | 47.7 → 46.5        | all but the GPU's, the same                                                                                        |
      | Medium, eight      | 162.8 → 163.1            | 12.76 → 13.44                   | 12.76 → 14.52                | 47.2 → 47.5        | all but the GPU's, the same                                                                                        |
      | High, one          | 81.6 → 81.6              | 15.31 → 15.33                   | 34.61 → 34.95                | 45.7 → 46.1        | all but the GPU's, the same                                                                                        |
      | High, eight        | 74.2 → 74.2              | 18.82 → 18.82                   | 52.32 → 51.37                | 49.7 → 49.2        | `main` once all but the GPU's and once its longest frame over as well (50.3 ms); this tree all but the GPU's twice |

      **On High at a render scale of 0.5 this tree meets every line `main`'s meets**, and is level
      with it in all three measures (the frame behind the fence within 0.02 ms, four pairs). On
      Medium with eight players both pairs leaned against this tree (the frame behind the fence 0.7
      ms longer, the GPU's 95th percentile at 60 a second 1.8 ms higher): two pairs are not a
      finding, so that cell was run again as well (the repeat, below), and it did not repeat either.

    - **The repeat, with `main` against itself.** The three readings that leaned against this tree
      were run again from 02:10 to 03:47 on 2026-12-30: `main`, this tree, and `main` a second time,
      built again from the same commit into a folder of its own and served from a port of its own,
      the first of the three changing each round. Seven rounds at 1920 × 1080 and six at 3840 ×
      2160; the middle run of each site, with its lowest and highest:

      | Cell                                                         | `main`                 | This tree              | `main` again           | Rounds with this tree over `main` | With `main` again over `main` |
      | ------------------------------------------------------------ | ---------------------- | ---------------------- | ---------------------- | --------------------------------- | ----------------------------- |
      | High, one, the frame behind the fence (ms)                   | 8.55 (8.45 to 8.76)    | 8.51 (8.38 to 8.74)    | 8.46 (8.37 to 8.68)    | 3 of 7                            | 2 of 7                        |
      | High, eight, the frame behind the fence (ms)                 | 11.56 (11.45 to 11.63) | 11.46 (11.43 to 11.71) | 11.49 (11.45 to 11.63) | 3 of 7                            | 3 of 7                        |
      | High, eight, frames a second with the cap off                | 195.6 (195.0 to 196.6) | 196.9 (194.8 to 212.1) | 196.9 (193.3 to 212.0) | 6 of 7                            | 5 of 7                        |
      | Medium, eight, 3840 × 2160, the frame behind the fence (ms)  | 12.94 (12.34 to 13.72) | 13.07 (12.28 to 13.57) | 13.16 (12.54 to 13.72) | 3 of 6                            | 3 of 6                        |
      | Medium, eight, 3840 × 2160, the GPU at 60 a second, p95 (ms) | 13.67 (11.99 to 14.56) | 13.29 (11.76 to 14.63) | 12.32 (11.36 to 14.49) | 2 of 6                            | 2 of 6                        |

      **None of the three leans repeated.** On High behind the fence this tree is within 0.1 ms of
      `main` and of `main` again, in rounds that go both ways; with the cap off it is `main` again's
      to the frame. At 3840 × 2160 on Medium each site's own runs are 1.3 to 3 ms apart, `main`'s as
      this tree's, which is why two pairs said nothing there. `main` served twice differs from
      itself by as much as this tree does from it, so nothing here says the first seven pairs' 0.4
      to 0.6 ms on High were this tree's; what made them was not found. Every run of the three drew
      the same fingerprint, and at 60 a second each met the lines the others met, but for one run of
      `main`'s whose longest frame was 51.5 ms.

    - **Each part's cost, a build each**, beside this tree in the same round (three rounds on Medium
      and High, two on Low; a part's site is this tree with one model changed in scratch). What a
      frame is longer by behind the fence, the page's part and the card's wait together, in ms:

      | Part                        | Low, one | Low, eight | Medium, one | Medium, eight | High, one | High, eight |
      | --------------------------- | -------- | ---------- | ----------- | ------------- | --------- | ----------- |
      | This tree's frame           | 4.90     | 7.64       | 5.75        | 8.89          | 8.64      | 11.47       |
      | The runner's map of lights  | +0.12    | −0.05      | 0.00        | +0.07         | −0.18     | +0.03       |
      | Occlusion, the three models | +0.13    | −0.21      | −0.06       | +0.06         | −0.09     | +0.04       |
      | One more clip of hers       | +0.07    | −0.04      | +0.08       | −0.04         | −0.10     | −0.05       |
      | Alice at 30,000 triangles   | +0.02    | +1.16      | +0.44       | +2.03         | +0.28     | +2.01       |
      | Both enemies at 15,000      | +0.22    | +0.31      | +0.27       | +0.68         | +0.05     | +0.80       |

      A clip draws nothing, and the lights' copy draws on Low and Medium what this tree draws, to
      the pixel: the 0.1 to 0.2 they read by is what two or three rounds differ by, and nothing
      under it is a finding. **So a suit's lights and occlusion cost no frame time that shows**, on
      any tier; the glow's is under that floor on High, where the map of lights is read and the
      strips bloom, at 1920 × 1080 and at 3840 × 2160 at a render scale of 0.5 (−0.18 and −0.08 ms
      in two rounds). With the cap off the lights' copy is 2 to 6 frames a second under this tree's
      196 and 276 on High in five rounds of six, which is inside what this tree's own runs differ by
      (268 to 282 for one player): not settled, and no budget line rests on it. **Triangles cost**:
      eight of her at 30,000 make a frame 2.0 ms longer on Medium and High and 1.2 on Low (each is
      skinned, and drawn again into the sun's map where there is one), one of her 0.3 to 0.4 on
      Medium and High and nothing that shows on Low; both enemies at 15,000 make it 0.7 to 0.8 ms
      longer for eight players and 0.05 to 0.3 for one. On the card her copy is 1.32 MB more a
      player (10.5 for eight: every copy's mesh is its own) and the enemies' 0.98 and 3.27.

    - **The enemies at 15,000 triangles put the killing cut over the line.** At 60 a second, four
      rounds beside this tree on Medium and High, the frame at step 2506 is 52 to 59 ms where this
      tree's is 46 to 50 (53 once): 54.1 against 47.2 for one player on Medium, 55.5 against 47.5
      for eight, 52.8 against 46.7 and 56.2 against 48.6 on High. **All sixteen runs are over 50 ms,
      where one of this tree's sixteen is.** It is 6 to 10 ms more, not the 1.5 of one cut: that
      step cuts the body more than once, and makes the pieces' meshes and their points for the
      physics. The card's part is longer too with eight players (7.3 to 9.3 ms at the 95th
      percentile on Medium). So no enemy's model was raised, and a new one comes in at 10,000
      triangles unless it is cut as a mesh apart from the one drawn.
    - **Her triangles against the budget.** She is never cut, so hers cost the card and not the
      page: the page's work is the same at every count (6.0 to 6.1 ms at the 95th percentile for
      eight players on Medium). At 60 a second at 1920 × 1080, this tree beside her copies of 18,820
      and 30,000 triangles, three rounds, the first of the three changing each round (03:47 to 04:47
      on 2026-12-30). The GPU's 95th percentile in ms, the middle run and the three; the line is 10:

      | Scene, tier           | 10,000, today's             | 18,820                      | 30,000                      |
      | --------------------- | --------------------------- | --------------------------- | --------------------------- |
      | Eight players, Medium | 8.25 (8.22, 8.25, 8.28)     | 8.76 (8.67, 8.76, 10.23)    | 10.81 (10.70, 10.81, 10.97) |
      | One player, Medium    | 4.77 (4.24, 4.77, 5.52)     | 4.88 (4.52, 4.88, 4.93)     | 5.10 (4.88, 5.10, 5.47)     |
      | Eight players, High   | 18.15 (17.79, 18.15, 20.01) | 18.20 (17.25, 18.20, 19.60) | 17.81 (15.66, 17.81, 18.26) |
      | One player, High      | 16.90 (16.09, 16.90, 21.67) | 16.89 (16.10, 16.89, 17.68) | 17.53 (16.70, 17.53, 19.57) |

      **Eight of her at 30,000 triangles miss the GPU's line on Medium in three runs of three**, a
      line this tree meets by 1.7 ms in these rounds and by 0.6 in the first queue's pairs (9.36).
      At 18,820 two runs of three meet it, 0.4 to 0.5 ms over this tree's, and one misses it
      (10.23). One player meets every line at every count (5.1 ms of 10 at 30,000), and on High the
      GPU's line is missed at every count as since phase 4, her triangles not telling in it. Behind
      the fence eight players' frame is 0.99 ms longer at 18,820 on Medium (8.86 → 9.85) and 0.83 on
      High (11.66 → 12.49), one player's 0.09 on Medium, and at 30,000 they are 2.0 and 0.4 (above):
      **0.013 ms a frame for each 1,000 triangles of each player drawn**, on Medium and High, where
      a body is drawn twice (the picture and the sun's map), and 0.007 on Low. In the file 1,000
      triangles are 27 kB and on the card 0.03 MB: her copy of 15,000 is 2,186,732 bytes (134,652
      more than today's) and 67.79 MB, of 18,820 2,299,152 and 67.93, of 30,000 2,602,720 and 68.32,
      all inside a model's 3.5 MB and a character's 70 MB.

      **Where they show, and what each place costs.** By the bone that moves them her head and neck
      have 2,192 triangles today, her hands 409, her shoulders 579. Her head and neck twice over
      (2,192 more), her hands five times over, enough for fingers that are apart (1,636 more), and
      her shoulders twice over (579 more) are 4,400 triangles: 0.03, 0.02 and 0.01 ms a frame for
      one player, 0.46 together for eight, 120 kB of the file and 0.15 MB on the card. That is a
      body of about 15,000. Meshy takes one count for the whole body, so what is asked of it is the
      count; her pictures (hands open, fingers apart, her hair's shape) are what make it spend them
      there.

      **A copy of 15,000 was made and queued for the same cell, and has one run**: the lid was
      closed at 05:39:44 and the charger taken with it, two runs into that queue: it waited by
      itself off the mains and was stopped there (one run cut short, one dropped, the rest not
      made). Its first run read 8.76 ms, and this tree's, the next, 8.49. One run is not a
      finding: 15,000 is where the costs above put her, not a count that was held against the
      line.

    - **The longest frame, counted.** By the budget's own verdict (50 ms, and the two ticks of a
      page's clock `bench.ts` allows over it), over all the night's runs at 60 a second: `main` is
      over in 4 of its 84 (two of 52 at 1920 × 1080, 51.0 and 50.6 ms for eight players on Medium
      and High; two of 32 at 3840 × 2160, 50.3 and 51.5), and this tree in 3 of its 111 (three of 81
      at 1920 × 1080: 53.4 for one player on Medium in the parts' rounds, 58.0 and 50.4 for eight on
      Medium and High in one round of her triangles' queue; none of 30 at 3840 × 2160). Where the
      two ran side by side (the first queue's pairs, the repeat, and four pairs more a cell from
      05:01 to 05:36, made for this count: both scenes on Medium and High) `main` is over in 4 of 84
      and **this tree in none of 78**: all three of its own are in rounds that had no run of `main`
      beside them. Its 58.0 ms frame fell in the second a script of mine read results beside the
      queue, and nothing was read beside a queue after it. The frame is the killing cut at step 2506
      in every one of the seven, and 45 to 50 ms on both sites in every other run: it sits under its
      line by less than its own spread, as phase 6 left it, and this tree's is `main`'s.
    - **Loading**, warm (the capped Chrome as it stood, four rounds a site in turns) and cold (a
      Chrome of its own a run, on a profile made for it and thrown away, three a site, one player on
      Medium). Until the first step, in seconds, `main` then this tree: 2.68 and 2.68 for one player
      on Medium, 2.72 and 2.71 on High, 3.60 and 3.61 for eight on Medium, 3.61 and 3.62 on High;
      cold 2.80 and 2.82. Both fetch 7,720,868 bytes and decode 14 pictures for one player and 56
      for eight; both make the same programs before the first step. Each part: the runner's map of
      lights is 1,336 bytes and one picture more to decode for one player (three for eight, each
      copy its own), on every tier, since the file is parsed before anything knows of a bloom; it
      goes up to the card on High alone, with three programs more made before the first step (ready
      in 2.74 s against 2.71, and 3.68 against 3.62 for eight). Alice at 30,000 is 550,640 bytes
      more and ready 0.02 s later for one player, 0.10 to 0.13 for eight; the enemies at 15,000 are
      273,388 bytes more and ready when this tree is; a clip is its 20,604 bytes. Occlusion's copies
      were kept lossless in scratch (15.7 MB fetched), so their loading says nothing: shrunk as the
      shipped maps are they would be 136 kB more. **No frame at a first sight is longer**: at 60 a
      second this tree's longest frames are `main`'s, step for step (the killing cut at 2506, 46.2
      against 46.7 ms for one player on High and 48.6 against 48.4 for eight; the others are under
      24 ms on both), and with the cap off the frames the late programs are made on are as long on
      the lights' copy as on this tree (104 to 218 ms on High in the uncapped Chrome, on both).
    - **The cut bench on both** (`pnpm bench:cuts`, `main`'s tree and this one in turns, five each,
      on the mains): a cut of the body is 4.64 to 5.87 ms on average on `main` (4.58 to 5.22 at the
      median) and 4.64 to 5.05 on this tree (4.18 to 4.71); posing the body is 0.69 to 0.77 ms and
      0.70 to 0.73, one ray of her beam 0.09 to 0.10 on both, and 30 cuts in a row leave 20,894
      triangles of the 150,000 `PIECE_BUDGET` allows, on both. The two reports differ in their times
      alone: no file of the slicer's changed.
    - **The GPU process's footprint** (macOS's `footprint` on Chrome's GPU process over a full run,
      its most above what it was before the game; and its graphics memory at its most), `main` then
      this tree, two runs a site in turns: eight players on High +769 and +777 MB against +772 and
      +777 (677 and 678 of graphics on both); one player on High +757 and +761 against +756 and +758
      (669 and 668 against 665 and 669); one player on Medium +509 and +507 against +515 and +517
      (461 and 461 against 460 and 469); one player on Low +482 and +487 against +487 and +484 (420
      on both). Eight players on Medium read 474 and 474 MB of graphics on `main` and 481 and 481 on
      this tree, so that cell was run four rounds more with `main` a second time beside them: `main`
      482, 471, 474 and 473, this tree 473, 473, 474 and 474, `main` again 473, 474, 473 and 474
      (the whole footprint +546 to +584, +532 to +573 and +532 to +569). Level: a site's own runs
      are up to 11 MB apart. The runner's copy with its map of lights on High: +739 and +739 for one
      player (670 and 678 of graphics) and +782 and +774 for eight (680 and 679); its 1.4 MB is
      under what two runs differ by.
    - **No fingerprint moved.** Every run of `main` and of this tree drew phase 7's (they count
      draws and triangles): `26c18753`, `e1190a6a` and `377225f6` for one player on Low, Medium and
      High, `e126c662`, `5e16d03c` and `cdfacfed` for eight. A map of lights, occlusion and a clip
      move none. A model of another triangle count moves all six: with Alice's copy of 30,000 they
      are `b6be9094`, `e1ef7dcc` and `ac713b00`, and `b0deabe8`, `102c4702` and `cacfbb35` for
      eight; with the enemies' of 15,000, `a9ef2f14`, `e0f9b73b` and `6d0ad8a6`, and `f7d59830`,
      `31eb275e` and `dddec22a`. Her new model's are to be recorded when it is in.
    - **The interface over a glowing body.** It keeps its pixels. The 33 close-ups on High were
      drawn again with no interface (the benchmark page's `nointerface`), this tree's and the
      runner's copy's with its lights: the interface covers the same 46,536 pixels on both, none on
      one and not on the other, and each of them differs between the two by no more than the world
      behind it does (it is drawn after the passes, and is translucent in places), where the world
      itself differs in 2,863,975 pixels.
    - **No rule changed.** The rules' hash is `9f038ea763f44781` and the content's
      `60b5549e94841334`, as on `main`. `dist/play/server.mjs` is `main`'s byte for byte but for its
      142 region comments, which name each build's folder (464,150 bytes without them). The first
      page is 23 files and 1,071,786 bytes on both, every file the same but for the names of chunks
      inside: 341,807 bytes gzipped against 341,823, the 16 from the names. Behind it the chunk with
      the characters' loader is 209 bytes larger gzipped (9,069), the game's 63 (45,300), and the
      whole site's chunks 584 bytes (2,654,709). Every part of `pnpm check` passes (4,604 tests)
      and `pnpm build` passes; `pnpm assets` passes: `assets/` is 9.23 MB of 12, and the heaviest
      game's models 214.04 MB of 384. No shipped model, portrait or definition changed, and no
      command's name: `pnpm asset:add` and `pnpm characters` now make a file's emissive map a mask,
      which no shipped file has.
    - **Not verified.** No model came in, so nothing went through `pnpm asset:add` but files made by
      hand and the copies: what Meshy exports for a suit's lights (an emissive map, or lights in the
      colour map alone) is not known. What more triangles look like on her head, hands and
      shoulders: a split adds no shape, and her file as it was before it was shrunk (the
      repository's history: 28,340 triangles on 84,183 vertices, 5.5 MB) could not stand in, since
      it faces another way and is shaded flat. Occlusion on a model whose colour map has no shade
      painted in. The Fit tab's preview, the portrait and the Arena with a lit model: they load it
      through `loadModel` as the game does, and none was drawn. Her own death with lights, and
      Moltar's copy as the player's body. The glow at 60 a second: its cost was timed with the cap
      off and behind the fence. Her copy of 15,000 triangles against the GPU's line: one run. The
      cause of the pixel that flickers on `main`, and of the first seven pairs' lean on High. The
      resize in the games made twice was made for one player, not for eight. Firefox, Safari and a
      phone were not driven; only this M1 Pro was measured.
    - **Still open, the owner's.** Alice's new model: her pictures and Meshy's file, as
      `assets/characters/README.md` says a file must be (about 15,000 triangles is what the costs
      above ask of her, and 18,820 is the most that met every line in a run). Whether a body shot
      dead keeps its lights lit until it fades (built so). `GLOW.lights` (8), set on strips keyed
      out of the runner's colour map: to judge on her own lights. Occlusion: to decide on her new
      model, no bake being built until then. An enemy's triangles: 10,000 as today, or more with a
      mesh for cutting apart from the one drawn (not built). The plan's own suggestions for this
      phase and the next, which stay suggestions.
  - **Phase 9 held against it** (2026-12-30; light that bounces, see
    [docs/game/content.md](game/content.md)'s "Light that bounces"): the baseline's commit
    (`b704ef1`) and this tree, each built as its site is built, each on a static server of its
    own, played in headless Chrome, seed 7. **The high tier's shade takes the light the level
    reflects, from a grid of light probes 3 m apart, baked once as a game loads (about 0.35 s on
    the yard), at the share of it the look keeps (`bounce`, "Bounced light": a quarter ships);
    low and medium have none, and every frame of theirs is `main`'s to the pixel.** The grid's
    light is added to the sky's light and the surroundings', which were not turned down: kept
    whole, it lit High's shade twice and the whole picture lighter, so the look keeps a quarter.
    The grid costs the GPU 0.7 to 2.3 ms a frame at the median and 0.1 to 3.6 at the 95th
    percentile, whatever its spacing; on Medium it put eight players over the GPU's line in every
    run, at 2 m and at 3 m, so Medium was given none, and no budget was given more room. The
    owner took every choice below on 2026-12-30 ("go with your recommendations"): High alone at
    3 m, none on the new renderer nor online, the look at a quarter, the differences with it, the
    cut's pieces' step and the bake's freeze; then, the same day and in the same words, the first
    page's 116 bytes for the look's new row, and the grid's cost on High left as measured.
    - **The pictures** (the fixed clock, 1920 × 1080, the 16 marked frames and the paused and
      quarter-speed ones, one player and eight). Low and Medium are `main`'s in 107 frames of 108;
      the other, frame 2154 on Low, differs in one pixel (830, 1012) by 3 levels, a pixel that
      changes between runs of `main` itself: its three runs again read as this tree does. With the
      whole of the grid's light (the first build, before the look kept a share), High
      differs everywhere the world is lit, in these kinds: the shade is lighter (the grid's light
      added to what lit it before: on the yard, frame 1100 close up, a floor in shade from 89 to
      153 in sRGB, a wall in shade 54 to 98); what the sun lights is lighter too (152 to 191: the
      grid adds what the sky and the floor give back there as well); a surface takes its
      neighbours' colour (a wall the floor's green and the sky's blue, a floor a block's colour);
      the characters, the enemies and the drones are lighter (her suit 17 to 27); a cut's pieces
      are darker than the body they were cut from in the shade (drawn as nodes, they do not read
      the grid: on Medium at 2 m a piece read 46 with the grid and without, the body beside it 57
      without and 67 with); and the floor dips by a thin wall (below). What is unlit (the
      particles, the beam, the scope's lens) is drawn as before, over a lighter world. Her walk
      from sun into shade beside the grey wall (#18, steps 1015 to 1130), past the blue block
      (#5, 715 to 745) and the orange one (#0, 1405 to 1440), close up: the light on her changes
      with no step, the grid adding 7 to 10 levels to her frame after frame. That she takes a
      wall's colour is hard to see: her suit is nearly black.
    - **The interface keeps its pixels.** The 16 marks on High drawn again with nothing of the
      interface (`nointerface`): of the pixels the interface covers in both, all but 27 of
      55,097 with one player and 44 of 359,880 with eight differ by no more than the world behind
      them does, those by one level; 18 and 453 pixels are the interface's in one alone, at its
      translucent edges.
    - **Light through walls**: none. The grid's light alone, drawn from above by the yard's two
      thinnest walls (#18 and #23) at 2, 3 and 4 m: nothing passes to the far side. The floor
      beside each dips on both sides below the open floor's, where the probes nearest the wall
      see mostly wall: at 2 m to 108 to 114 against about 125 (a row of probes 0.1 m from #23's
      sunlit face), at 3 m by 1 to 6 levels, at 4 m less. Probes stand inside blocks at every
      spacing (32 at 2 m, 240 at 1 m, 3,764 at 0.5 m), so no spacing ends it, and 1 m cannot be
      baked: 36,000 probes are more than the 16,384 rows three.js's addon gathers them in, and it
      bakes black (`holdsProbes` now refuses it).
    - **The bake** (in a page of its own, three runs a level): on the yard at 3 m 345 to 367 ms
      with Chrome's programs kept and 373 to 421 ms in a fresh profile (macOS keeps the
      programs Chrome made outside the profile); at 2 m 1.21 to 1.36 s, and 3.1 s the very
      first time on the machine. The arena at 3 m 123 to 152 ms, the courtyard 168 to 195. On
      the card the yard's grid takes 147,840 bytes at 3 m and 537,600 at 2 m; `Game.held()`
      counts it (High holds 147,840 bytes more than `main`, one target more).
    - **At 60 a second against the budget** (1920 × 1080, `main` and this tree in turns, three
      pairs each, on mains power, the GPU's 95th percentile in ms, the median of three): at 2 m,
      Medium with eight players 9.18 against 11.30 (over the line in two runs of three, `main`
      in none), with one 4.43 against 5.47; High with eight 19.32 against 19.46, with one 18.06
      against 19.08 (High was over the line before it). At 3 m, Medium with eight 8.80 against
      10.92 (over in three of three), High with one 18.33 against 18.82. Last, the tree as it
      ships (a quarter kept), High at 3 m, to see whether the long frames came back: with one
      17.17 against 18.94, with eight 17.34 against 20.96. At the median the grid adds 0.66 to
      1.38 ms in the first six cells and 1.63 and 2.29 in the last two. A quarter costs the GPU
      what the whole does (the same reads); in the last queue `main` read 1 to 2 ms faster than
      in the ones before and the tree about as before, so one cell, one player on High at 3 m,
      read +0.71 ms in one queue and +1.63 in the other: what the grid costs on High is 0.7 to
      2.3 ms at the median, and which queue is nearer is not settled. The frames a second, the
      loop's work and the late programs are `main`'s in every run, and High's frames come on
      time with the grid as without; 7 or 8 more programs are made before the first step on
      High, 12 on Medium. The longest frame went over its 50 ms line in 5 of this tree's 24 runs
      (73.5 and 82.3 ms in two, 50.6 to 54.3 in the others) and in 3 of `main`'s 24 (50.3 to
      53.4). The last six read 45.6 to 48.5 ms against `main`'s 44.8 to 50.0: the long ones did
      not come back.
    - **Loading**: High with one player is ready at 3.16 s against 2.79 at 3 m (3.98 against
      2.74 at 2 m), the first frame as soon as on `main`.
    - **What it lets go of**: two games in a row, each let go of twice, with a resize, on Medium
      and High, leave what `main` leaves on the GPU (6 framebuffers, 8 pictures, 2 programs, 2
      buffers, both contexts lost).
    - **No rule changed.** The rules' hash is `9f038ea763f44781` and the content's
      `a8bc13641b65790a`, as on `main`; `dist/play/server.mjs` is `main`'s byte for byte but for
      its 142 region comments, which name each build's folder (464,247 bytes without them). The
      first page is 24 files on both. Before the look kept a share it was 1,192,480 bytes on
      both, every file the same but for the names of chunks inside (14 bytes gzipped; the
      Benchmark tab works out the probes' count itself: importing it from `lib/probes.ts` made
      that file a chunk of its own, named in two of the first page's files). **With the share it
      is 1,192,596 bytes against 1,192,480, 359,706 gzipped against 359,653: the 116 are the
      look's new row and its two numbers** (`bounce` 0.25 in `content/look.json`, 0 in
      `LOOK_BEFORE`), on the first page because `GameView` reads the shipped look: taken by the
      owner on 2026-12-30, though the phase was to grow it by nothing. Nothing else
      of it is there: `bakedAlike` is in `lib/probes.ts`, which only the engine imports, and
      `look.json`'s notes are `main`'s (the reasoning is in
      [docs/game/content.md](game/content.md)). Behind it the chunk with three.js's addon is
      4,285 bytes larger gzipped and the whole site's chunks 5,495 (2,660,253). Every part of
      `pnpm check` passes (4,628 tests) and `pnpm build` passes.
    - **The look keeps a quarter of it** (proposed to the owner with the pictures above, and
      built once they took it): one row of `LOOK_FIELDS`, "Bounced light" (`bounce`), from 0 to
      1 in steps of 0.05, 0.25 in `content/look.json`: the share of the grid's light kept. Light
      adds up, so the grid is baked with every light, the surroundings, the sky's colour and the
      fog's at that share, and nothing is drawn differently. In the editor a change of the sun,
      the sky, the surroundings or the share bakes the grid again 300 ms after the last
      (`bakedAlike`, `REBAKE_AFTER`); a game never bakes it again. At 0.25 a floor in shade reads
      109, a sunlit floor 163, a wall in shade 78, her suit 23; the grid adds 4 to 5 levels to her
      a frame along her walk, and a cut's piece is 3 levels darker than the body beside it (10 at
      the whole). This tree's High is the copy it was proposed from to the pixel in 53 marked and
      paused frames of 54 (the other: pixel 830, 1012 again) and 54 close-ups of 54. Turning the
      sky's light down instead (to 0, with 0.4 of the grid) was left: the pieces would lose the
      sky's light, which is all their shade has.
    - **Not verified.** Firefox, Safari and a phone were not driven, nor another GPU than this
      M1 Pro's. Online matches have no grid (`createOnlineGame` asks for none). three.js's new
      renderer has no grid. How the cut's pieces look at 3 m on High (measured on Medium at
      2 m). The bake mid-play, as props come in, was not timed in a game being played. Where
      in its range the grid's cost on High is (above).
    - **Still open, the owner's.** The plan's own suggestions for this phase's text, the order of
      the phases, the phones rule and the roadmap drawing, which stay suggestions (its heading
      alone was accepted, so the phase could be recorded under it). Firefox, Safari and a phone,
      by hand. Where in its range the grid's cost on High is was left as measured: to measure
      again only if High is ever a default or offered on a phone.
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
  shoulder, as on hers) and the HUD at "125 of 125"; Alice picked again played her as before. The
  Benchmark, in headless Chrome: Run the benchmark played the short fight through the tab's own
  form, and its report gave the fingerprint a page that mounts the engine alone gave (`2d95dcf8`),
  the budget's lines, the table and the five frames saved; the eight-player fight gave the
  engine's too (`2abb9692`), with 8 players, 32 drones and 12 enemies; Stop called a run off two
  seconds in, its canvas gone and the form as it was, and the next run gave the same fingerprint
  again.

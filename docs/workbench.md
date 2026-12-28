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
    and with every frame's numbers as
    columns, `benchSamples`, to work them out again). The report says the same on its lines
    "Quality", "Passes", "Sun's shadows" and "Lights thrown at once", and its table has a
    column of the shadow draws beside the draw calls. A second table, "The frame's work part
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

# The studio in detail

Moved word for word from [CLAUDE.md](../CLAUDE.md), which keeps the rules most tasks need.

- **The physics debug view** (phase 6 of the grenade launcher's spec; `studio/lib/physicsDebug.ts`,
  `studio/engine/physicsDebug.ts`): what the physics engine holds and what the blasts saw, drawn
  over the game. Switched on from the admin's toolbar at `/` (`PhysicsDebugButton`, then its
  legend under what frames cost, `PhysicsDebugLegend`) and in the workbench's Arena (its Debug
  switch); off as either opens.
  - **What it draws**: every collider as Rapier draws it (`PhysicsWorld.debugLines`: the level,
    each grenade, her and the enemies as the boxes they are to it, each body's axes; dark while
    asleep), hidden by what stands in front; and over everything, each grenade's path flown
    (kept 2 s after it goes), the arc it would fly with nothing in its way (to the first block
    or the floor), its velocity (an arrow as long as a tenth of a second of it), where bodies
    touched and the surface's normal there (from the world's steps, `PhysicsWorld.watch`,
    fading over 1.5 s of game time), and each blast while it is drawn: its centre, its reach (a
    sphere as three circles), a ring at its inner radius if it has one (orange: all of its damage
    within it), rings where its damage is down to ¾, ½ and ¼ (`radiusAtShare`),
    and the lines it saw everyone in reach along, green clear and red blocked (`sightLinesOf`
    over `Explosion.among`); and round each charge planted, the rings its blast would have
    (`plantedSegments`), faint until it is armed. Two draw calls (`LineSegments`, colours by vertex).
  - **How it reaches the game without the game knowing it**: `Game.setOverlay(make)` takes a
    `MakeOverlay` (`engine/frame.ts`), given the scene, the setup and the world as they are when
    asked, and syncs what it makes after the game's views each frame (it is given the frame the
    views were, `GameFrame`, its `step` the steps the rules have run); `null` takes it away, and
    `dispose()` releases it before the world. `GameView` passes `GameTools.debug` on (a game
    never given one is never asked); `EditableGame` and `ArenaTab` get it from
    `usePhysicsDebug(on)`, which loads `studio/engine/physicsDebug.ts` with `import()` the first
    time it is switched on. A player's page has no button, no switch and none of its code.
  - **Off, it costs the frame nothing**: no overlay is one `null` check a frame, and nothing of
    it is loaded. On, it is the admin's: Rapier's debug lines are worked out each frame.
  - **On three.js's new renderer too** (the editor's Renderer section, 2026-12-27): its lines
    draw on WebGPU and on the WebGL 2 backend, finer than today's (edges are smoothed in light
    there). Its lines are made empty and filled later, so the new renderer's stand-ins leave a
    drawable alone until it has points (`engine/nodeDrawer.ts`): three.js warned of a missing
    `position` otherwise.
  - **On the high tier its lines are interface** (`asInterface`, `engine/layers.ts`): the
    pipeline leaves them out of the world it blooms and grades, and draws them after, onto the
    canvas, the colliders behind what hides them. A line that lies on a surface's own edge
    (a level box's collider on its box) flickers against it another way than on `medium`:
    the depth it is tested against is the pipeline's, a pixel's and not a sample's.
  - **Tested**: the pure part (`physicsDebug.test.ts`: paths, contacts on game time, the arc
    and where it stops, the falloff rings against `blastShare`, the sight lines over a
    barricade, the arrows), the world's two answers (`physicsWorld.test.ts`), and the switches
    (`EditableGame.test.tsx`, `ArenaTab.test.tsx`: the game given it, a new game too, and
    `null` when switched off).
- **Its text is its own** (`src/modules/studio/locales/`, see Languages): about 480 keys in
  three languages, in its chunks alone. Measured on 2026-12-16, what every page preloads went
  from 327 KB to 298 KB gzipped (105 KB less before gzip); the studio's text is in the one chunk
  its pages share.

- **Editor** (`studio/components/EditorSidebar.tsx`): a sidebar on the right with the game's
  settings, one section per `TuningGroup` (characters, drones, enemies), **for the admin only**:
  it is the studio's (see "The studio"), put beside the game by `EditableGame`. Its button
  (`EditorButton`), in the game's toolbar at the top centre (`GameToolbar`), opens and closes it
  (it starts closed); other players see just the toolbar's Menu button.
  - **Sections one after another** in one scroll (no tabs: they took the narrow sidebar's
    width), each a `region` named by its heading, whose header stays in view (`sticky`) while
    its settings scroll under it. Headers are `bg-muted`, lighter than the sidebar so sections
    stand apart, and opaque, so nothing scrolling under them shows through.
  - **Reset buttons**: every setting has one at the right of its row (`TuningPanel`), and every
    section one in its header (all its settings). Each says what it resets in its tooltip and is
    disabled, and greyed, while there is nothing to reset.
  - **The Look section** (`LookSection`, first in the sidebar; phase 1 of the rendering plan)
    edits the look of the picture (`content/look.json`, see Content): a "Tone curve" picker,
    with what the picked curve does under it, and a slider for each row of `LOOK_FIELDS`
    (exposure, surroundings, sky light, sun; and, read by the high tier's pipeline alone,
    the bloom, its radius and its threshold, the ambient occlusion and the grading's contrast
    and saturation: on another tier those six move nothing). A form of its own (react-hook-form over
    `lookSchema`), since a look is no part of the tuning: every valid change goes to the game
    at once (`GameView`'s `look`, then `Game.setLook`), and no game is started again for it.
    - **"As it was"**, a switch over them, draws the game as it was before it had a look
      (`LOOK_BEFORE`: no bloom, no occlusion and no grading either, so on `medium` it is the
      picture from before phase 1) and back, to compare the two in the same build. The form keeps what it
      holds; the switch is never saved, and goes off as the editor closes.
    - **It counts among what differs from the project** ("Differs from the project’s
      look.json"): Export copies it and Save to project writes it (`lookChanges`, and the
      `look` kind of `contentWrite`), as any definition.
  - **The Renderer section** (`RendererSection`, under Look; phase 3 of the rendering plan)
    picks which of three.js's renderers draws the game (`RENDERERS`, see Content): "Drawn by"
    offers WebGLRenderer (what players get), WebGPURenderer on WebGPU and WebGPURenderer on
    WebGL 2, with what the picked one is under it. Not a setting of the game, so it is no part
    of the draft, of Export or of Save to project: it is kept in this browser alone
    (`infra/renderer.storage.ts`, the key `game-renderer`, read and parsed on load as the
    theme is: `parseRenderer` gives today's for anything else). `EditableGame` holds the choice
    and gives the game what fetches the renderer picked (`GameView`'s `loadDrawer`,
    `infra/loadDrawer.ts`): **a pick of another starts a new game**. Its reset goes back to
    WebGLRenderer. **Under a game that could not be drawn** (the renderer did not start, or
    lost its device), where the editor does not show, a "Back to WebGLRenderer" button does
    the same (`GameTools.failed`). On the low tier the game keeps WebGLRenderer whatever is
    picked (by tier since phase 4, where it was by device: an admin's phone on `medium` gets
    the renderer picked).
    - **"Quality tier"** (phase 4 of the rendering plan) picks the tier the game is drawn
      with (`QUALITY_TIERS`, see Content), with what the picked one draws under it. It is the
      player's own preference (`useQualityTier`, the key `preferred-quality`): the same one
      the Preferences page writes, so it is no part of the section's "changed" mark or reset.
    - **"Render scale"**, a slider from 0.5 to 2, multiplies the pixels a CSS pixel is drawn
      with (`pixelRatioOf`), with the device pixels a CSS pixel that gives here under it. The
      admin's alone, on any tier: kept in this browser (`infra/renderScale.storage.ts`, the
      key `game-render-scale`, parsed by `parseRenderScale`; no key at all for the tier's
      own), told as the thumb is let go, with a reset of its own. `EditableGame` makes the
      `Quality` of the two (`qualityOf`) and gives it to `GameView`: **a pick of another tier
      or scale starts a new game**.
  - **The Character section edits one character's tuning** (`CharactersSection`), as the Enemies
    section does one type's: a "Character" picker, with a reset for the one picked, shows only
    from two characters. Two ship (Alice and Moltar), so it shows, and the studio names each by
    her label (the Fit tab's "Carried by Alice and Soldier"); with one there would be no picker,
    and the studio would name her as it did ("you", "the player"): `characterLabel` gives a name
    only from two.
  - **The Drones section** (`DronesSection`) shows the squad's setting first (`volleyGap`, its
    gap between turns), then one type of drone's, picked as a character is: a "Type of drone"
    picker, with a reset for the one picked, shows only from two types (three ship: the
    Sentinel, the Medic since phase 5 of the drone plan and the Interceptor since 2026-12-24, so
    it does). The header's reset puts back the
    squad and every type. A squad's change is saved to `squad.json`, a type's to
    `drones/<id>.json` (every setting of it, those not shown included). It has no "Drones"
    slider since phase 4 of the drone plan: how many fly, and of which types, is her loadout's
    (`carries.drones` and `loadout.drones` in her file), not a setting; a draft that tuned the
    count still reads, and the count does nothing. **A type shows only the sliders its
    capabilities read** (`settingsReadBy`, from `DRONE_SETTINGS_READ` in `lib/drones.ts`; the
    sidebar's `DRONE_OMITS` passes the rest to `TuningPanel` as `omit`): the Sentinel how it
    laps and its range, the Medic its Repair rate and Repair range, the Interceptor how it laps,
    its Intercept range and each interceptor's ammo and recharge (Bullet ammo, Bullet recharge,
    Projectile ammo, Projectile recharge: a type with one interceptor shows that one's alone). It has no "Time between
    shots" since phase 3 of the drone plan: how often it fires is its weapon's Fire rate, in the
    Weapons section (the Sentinel's is the Drone gun).
  - **Resizable like an editor's panel**: `ResizeHandle` is its left edge (a focusable window
    splitter, `role="separator"`): drag it, or ← / → in `EDITOR_WIDTH.step`s, double-click for
    the initial width. Widths are clamped by `clampEditorWidth` (`studio/lib/editorWidth.ts`:
    limits, and `gameRoom` left for the game); CSS also caps it at `100vw - 320px` for a window
    shrunk later. `EditableGame` holds the width and keeps it in localStorage (`editor-width`,
    `studio/infra/editorWidth.storage.ts`), like the tuning.
  - **Beside the game, not over it**: `GameView` is a row, the game area (`flex-1`) and what its
    tools put beside it (`GameTools.aside`: the sidebar), so the canvas narrows (its
    `ResizeObserver` follows) and the camera's "middle of the game area" stays the middle of what
    is visible.
  - It is a react-hook-form form checked by `tuningSchema`, but it never submits: every valid
    change becomes `EditableGame`'s tuning as the slider moves, which `GameView` hands to
    `Game.setTuning`, so you watch the change happen. The game keeps running while you edit.
    `GameView` starts each game with the latest tuning it is given, so Restart, Play again and
    reopening the sidebar all start with it.
  - **A change draws only what reads it**: the slider moved, its section's header (its Changed
    mark, its reset) and the line of what differs from the files. The sidebar keeps no state a
    change sets: the latest valid settings are a `createLatest` store that only that line reads
    (`TuningChanges`). Its sections, a weapon's parts, the panels (`TuningPanel`,
    `EnemySoundsPanel`) and a sound's rows are `memo`ized, given stable props (`useCallback`,
    icons made once), and a row watches its fields one name at a time: `useWatch` with a list
    returns a new array on every change under it. `EditableGame` hands the sidebar its tuning,
    new after every change, as `initialTuning`, which the sidebar reads only as it mounts and its
    `memo` leaves out. A slider's step drew the whole sidebar, 1,472 components, in about 11 ms
    of the page's work (46 ms on a CPU four times slower); it draws 47 to 71, in about 4 ms
    (16 ms), in a production build.
    `EditableGame.test.tsx` fails if a step draws the sidebar's top, another section or a panel
    again. A new section, part or panel is `memo`ized and given stable props, or it draws on
    every change.
  - **What ships is the project's files, not the editor's settings.** The settings are a draft,
    kept in the admin's browser (see Saved tuning); what differs from the files is shown, and
    taken to them, at the top of the sidebar (`ContentActions`):
    - a line says which files differ (`contentChanges(CONTENT, tunedContent(CONTENT, tuning))`),
      and each section that differs is marked **Changed** in its header. Every reset goes back
      to the project's values (`DEFAULT_TUNING` is the files), so a reset clears its mark;
    - **Export** copies the changed definitions as one JSON text, by file
      (`{ "enemies/runner.json": { … } }`, `{ "characters/player.json": { … } }`,
      `exportChanges`; a character's and an enemy's file named by `CHARACTER_FILES` and
      `ENEMY_FILES`). It works anywhere, the deployed
      site included: paste each into its file;
    - **Save to project**, only under `pnpm dev` (`GameView` passes `onSave` behind
      `import.meta.env.DEV`), sends them all in one `POST /__content` to the dev server's
      `contentSave` plugin (`config/vite/contentSave.ts`, `apply: 'serve'`). Everything it
      decides is `contentWrites` (`studio/infra/contentWrite.ts`, pure, tested): every definition
      checked by its kind's schema, a path only inside `content/` (a character, an enemy or a
      level by its file's name, lowercase letters, digits and dashes; a level's `id` must be that
      name; what a level wears, `dress/<level>.json`, by its `level`, from the workbench's
      Level tab), all
      written or none. The text keeps the file's key order, tidies a slider's float noise and
      is laid out as oxfmt lays it out (`stableJson`), so moving one slider and saving shows
      one changed number in one file in `git diff`, a file saved unchanged is written back
      byte for byte, and a new one passes `pnpm fmt:check`. Then the draft is thrown away
      (`discard`: `clearTuning`, and the admin's account's copy with a `DELETE`, at once), and
      Vite reloads the page on the changed file, with the new values as the project's. A
      reload that cuts the `DELETE` off sends it again as the page goes (see Saved tuning).
    - The build has no trace of it: the plugin is not in it, and `scripts/check-build.mts`
      (run by `pnpm build`) fails if `/__content` is in any built file. The button's label is
      left in the bundle, never rendered without `onSave`.
    - The workbench's Portrait button (see [docs/workbench.md](workbench.md)'s Fit) uses the same
      plugin, on a route of its own under the same prefix, so the same check covers it
      (`contentRoute.test.ts` holds it there): `POST /__content/portrait?character=<id>`
      (`PORTRAIT_ROUTE`), its body the picture's bytes as they are, not base64. What it writes is
      decided by `portraitWrite` (`studio/infra/portraitWrite.ts`, pure, tested): the id one of the
      project's characters, the bytes a WebP within `BUDGETS.portrait`, and the one path
      `src/modules/game/assets/portraits/<id>.webp`; anything else is a 404 or a 400 with what was
      wrong, and nothing is written.
  - **A new group of settings is a new section**: a group in `Tuning` with its `TUNING_FIELDS`
    rows (see Tuning), and a `GroupSection` in the sidebar (title, line, and an icon made once,
    as the others are).
  - **One Enemies section for every type** (`EnemiesSection`), however many there are: a
    "Type of enemy" picker (`Select`, each option with the share of enemies that spawn as it,
    `spawnPercents`), then the picked type's line ("50% of enemies spawn as Type 2"), model
    and sliders. The header's reset puts back every type; the one beside the picker, the
    picked type only (sounds included). Never a section per type: that grows with every type
    added.
  - **Its Sounds subsection** (`EnemySoundsPanel`, after the sliders) edits the picked type's
    `enemySounds` (see Sound): a sound picker for each animation (None, or any file in
    `SOUND_FILES`, with a play button to hear it and a volume once one is given), then the
    behaviour sounds as cards (sound, When, an Every range slider with two thumbs, Volume,
    Remove), added with "Add a sound" up to the limit (`useFieldArray`).
  - **One Weapons section for every weapon** (`WeaponsSection`), after the enemies, as theirs:
    a "Weapon" picker, a line saying who carries it ("Carried by you and Runner."), and its
    sliders (`TUNING_FIELDS.weapons`: how fast its shots fly, what they take off the player),
    none for a weapon that fires a beam (her laser: it fires no shots, so only its Firing and
    its Heat).
    Its reset puts back the picked weapon; the header's, every weapon. Under its sliders, a
    part for each of the weapon's other groups it has (`WEAPON_GROUPS`, `TuningPanel group=…`):
    Charge (a weapon fired on a charge of its own, the PTR41: Charge time, 0.2 to 5 s, and Aim
    area, 0 to 15°, how far round the crosshair it locks onto an enemy; its warning laser's
    colour and width are its file's alone), Hitscan (a gun whose shots hit at once, her assault rifle: Range, 10 to 120 m; its Speed
    slider is then hidden, as its shots do not fly: its file keeps it, read by nothing; unless a
    type of enemy carries the gun, as the soldiers and the runners do her assault rifle, whose
    shots fly at it from their hands), Magazine
    (its rounds and reload; a `reserve` is its file's alone, and Export keeps it), Heat
    (a beam that heats: Beam time, Cooling time), Recoil, Handling (a gun of hers that climbs
    and spreads, her assault rifle: Spread, Spread per shot, Most firing spread, Moving spread,
    Jumping spread, Vertical recoil, Horizontal recoil, Recovery), Aim (her weapons: Aim speed,
    a share of the camera's mouse speed), Scope (a weapon she looks through, the PTR41 and her
    assault rifle: Zoom, 1.5 to 8×, and Time, 0.05 to 0.6 s, to bring it up), Switch (her weapons: Equip speed and Unequip speed,
    1 to 20 /s, how fast she takes it up and puts it away), Rockets (a launcher), Salvo and
    Grenades (a grenade launcher; the frag grenade its Grenades alone), Blast (a blast with a shape
    of its own, the frag grenade's: Inner radius, 0 to 10 m, and Falloff, picked, evenly or
    slowly then fast: `FalloffPicker`), Shrapnel (Pieces, 1 to 96, Damage, Range, 1 to 30 m),
    Throw (Loft, 0 to 60°; whether it cooks is its file's alone) and Plant (the C4: Reach, Placing
    time, Arming time, and its blast's rows, with its Inner radius and Falloff under Blast; when it expires is
    its file's alone, and as it fires no shots it has no Speed nor Damage), put back by the
    same resets. "Carried by" counts her launcher, grenade launcher and laser as hers (`carriersOf`),
    and names a type of drone that carries the weapon by its file's label, as it does a type of
    enemy: the Drone gun is "Carried by Sentinel." (its sliders Shot speed, Damage and, under
    Firing, Fire rate; nothing of its own shows that no hands hold it).
    A weapon tuned is a `weapons/<id>.json` changed, in Export and Save to project: each weapon
    as the game plays it, every part the tuning has written into its file (`tunedDefinition`, the
    registry's), its fire rate included (until phase 2 of the weapon
    spec a tuned rate was played and kept in the draft, but never exported).
  - **The Character and Enemies sections show their model** (`ModelNote` → `ModelPreview`,
    when there is a `player/model.glb` / `enemy-type-<n>/model.glb`, the picked character's and
    type's; the note under it says
    where the model is and where its animations go):
    `studio/engine/modelPreview.ts` (loaded with `import()`, like the game) draws it in a WebGL
    context of its own, through the same `loadModel` / `fitModel` as the game and from its
    store (`EditorSidebar`'s `assets`: what the game has is not fetched again), turned by the
    section's "Turn the model" setting. It turns by itself until dragged (`OrbitControls`, no zoom or pan,
    so the wheel still scrolls the sidebar), and the Animation list plays any clip of the
    model's file and of every file in its `animations/`, each called by its file's name
    (`clipLabel` names them). It draws only while on screen (`IntersectionObserver`), and
    `dispose()` releases it all, the GL context included, when the sidebar closes.
- **Saved tuning**: the editor's settings are the admin's **draft**: they survive a reload in
  localStorage (`game-tuning`, `studio/infra/tuning.storage.ts`) and are never shipped (see
  Editor: Export and Save to project take them to the files; saving clears the draft).
  `AdminGame` passes them to `EditableGame` as `savedTuning` (`useStartingTuning`), and every
  change is saved as it is applied (`saveTuning`, a cheap synchronous write, through
  `EditableGame`'s `draft`). They are read with `parseSavedTuning`, **setting by setting**: a missing,
  out-of-range or unknown value falls back to its default alone, so old saved settings still
  work after a setting is added or its range changes, and garbage gives the defaults. What the
  API answers is read the same way (`readSavedTuning`).
  - **The look is kept in this browser alone** (`game-look`, `studio/infra/look.storage.ts`:
    `loadLook`, parsed by `lookSchema`, the project's look when it is missing or invalid;
    `saveLook` at each change; `clearLook` after Save to project). A draft kept before the
    look had a number keeps the admin's values and takes the project's for the new ones
    (`loadLook` lays the stored look over `DEFAULT_LOOK` before it parses: phase 4 added six;
    an unknown key, a curve there is not or a number out of range still gives the project's). The account's draft is the
    tuning's: what the API keeps is read back by `parseSavedTuning`, and a look is not sent
    with it. The model previews read it as they open.
  - **With an API, the draft follows the admin**: the API's `workbench` module keeps one per
    admin account (`GET`, `PUT` and `DELETE /v1/workbench/tuning-draft`, admins only: a player
    gets a 403, and their page never calls it), as an opaque JSON object the API never reads.
    `studio/infra/tuningDraftRepository.ts` is the one place that calls it, each call with that
    admin's own token (`idTokenOf`). `useTuningDraftOwner` says whose: signed in, an API, an
    admin by the account's role, not being deleted. With no API (the deployed site, until
    Phase 6) the draft is in localStorage alone, as before.
  - **Read as the admin's game opens.** `useStartingTuning` (`tuningDraftQueryOptions`) reads
    the account's copy and settles it with this browser's (`settleDraft`, `studio/lib/tuningDraft.ts`,
    pure), writing what it decides into localStorage before the game starts; `AdminGame` holds
    the admin's game (a spinner) until then, so it starts once. The read first waits for any send
    still on its way, so it never answers with the copy from before it, and each try gives up
    after `DRAFT_READ_WAIT` (4 s; one more try, none for a 4xx). A read that fails starts the
    game from this browser's draft, its mark untouched. It is not kept (`gcTime` 0): the next
    game opened reads it again, which is how a change made on another browser shows here.
  - **Who wins: no clocks compared.** A mark beside the draft (`game-tuning-sync`,
    `DraftMark`: the admin's uid, a state, and `base`, the account copy's `updated_at` when this
    browser last heard) says how it stands:
    - _no mark_: never synced (from before the API). It goes up to an account with none; an
      account's copy replaces it.
    - _synced_: the account's copy wins; an account with none means it was thrown away elsewhere
      (Save to project on another browser), and it is dropped here too.
    - _unsent_ (changed, or thrown away, and not taken yet): it goes up, over the account's copy.
    - _closing_: sent with `keepalive` as the page closed, answer unheard. The read tells: the
      account's copy is this one (it arrived: synced); the account's is as `base` says (it did
      not: it goes up); else the account's was saved since, elsewhere, and wins.
    - A mark naming **another admin** means this browser holds nothing of this one's: it is
      replaced, never sent up as theirs.
  - **Every change is marked first** (`saveTuning` and `clearTuning` write the mark, then the
    draft): as the owner's, unsent; with no owner (no API), a mark already there becomes unsent,
    so an account's copy never replaces a change made without the API.
  - **Saves** (`useTuningDraftSaver`, held by `AdminGame` and handed to `EditableGame` as `draft`): a `PUT`
    of the whole draft once the changes stop (`DRAFT_SAVE_DELAY`, 1 s), or a `DELETE` at once
    for Save to project. One at a time, in order (`useSaveTuningDraft`'s mutation `scope`), each
    sending what this browser holds when its turn comes (the latest only), nothing if it is
    synced, and abandoned (`wasAbandoned`, nothing said) once the draft is another admin's or
    they signed out. An answer marks it synced only if the draft is still what was sent
    (`markAnswered`). A draft still unsent once the read has settled is sent at once; leaving
    the game sends a change still waiting.
  - **Closing the page** (`pagehide`, or the page hidden) with a change not sent: it goes at once
    with `fetch(…, { keepalive: true })` (`sendTuningDraftOnClose`, called synchronously, with
    a token held from before: a closing page cannot wait for Firebase; `sendBeacon` cannot send
    one), marked `closing`. A hidden page that hears the answer marks it as any send's; one that
    hears it failed marks it unsent and sends it as it comes back. An unloading page is told its
    request was called off though it goes on, so its mark stays `closing`.
  - **The editor says how it goes** (`DraftStatus`, under Export and Save to project): saving,
    saved to your account, or not saved yet (kept in this browser, sent with the next change).
    Nothing with no API.
  - Known limit: a second browser left open on the game keeps the copy it read until its game
    is opened again, and its next change sends that whole copy, over one made since on another.

- **The admin's performance readout** (`studio/components/StatsReadout.tsx`, top right, put over the game by `EditableGame`): the
  tier and the render scale the game is drawn with ("Quality": `high · × 0.75`), the passes a
  frame goes through now ("Passes", from `GameStats.passes`, `Drawer.passes`: `world`, `copy`
  or `occlusion`, `bloom`, `output`; "None" on a tier with no pipeline, and "None: no pipeline
  on this renderer" where the tier asks for passes and three.js's new renderer, or a GPU that
  cannot hold light, runs none), the sun's shadow map ("Shadows": its side and whether it is
  fitted to the level, "None" on a tier without) and the lights thrown at once ("Lights": the
  pool's size and each kind's share; both from `GameStats.lighting`, `Game.lighting`, and
  followed by "(as ever on this renderer)" where three.js's new renderer keeps what a game
  always had in place of the tier's, `isLightingAsAsked`), the grid of light probes that lights
  the shade ("Light probes": its spacing across and upward, "None" on a tier without, and "None"
  followed by the same where the tier asks for one and the renderer or the device has none;
  `Lighting.probes`, phase 9), what
  draws the game (`GameStats.drawnBy`, from `Drawer.drawnBy`: three.js's renderer and the
  browser's API it draws through, as "WebGPURenderer on WebGPU"; "Starting…" until the new
  renderer has started; "not what was picked" after it where the two differ, `fellBack`: WebGPU
  picked in a browser without it, or any pick on a phone), frame time over
  the last second (average and worst), the loop's own work in it, that work's three parts on
  average (the rules, the views, the draw: handing the frame to the renderer; `FrameParts`), the
  GPU's own time (average and worst, where the browser has a timer for it:
  `engine/gpuTimer.ts`, `EXT_disjoint_timer_query_webgl2`, Chrome; "Not timed here" without
  one; on WebGPU three.js's own marks of the GPU's clock, a pass at a time and added up,
  `timestamp-query`, which is not the same measure: passes overlap on the card, and their sum
  is more than the frame took, see [workbench.md](workbench.md)'s "Phase 3 held against it"),
  steps per frame, draw calls and, of them, those into the sun's shadow map ("Shadow draws",
  `DrawnCounts.shadowDraws`: every caster once more; 0 on three.js's new renderer, which does
  not count them apart), what the last frame drew as copies of one shape ("Copies drawn",
  `Crowd.count`: drones, shots, tracers and impacts, the same on either renderer; see
  [docs/game/content.md](game/content.md)'s "What there are many of is drawn in copies"),
  triangles, geometries and textures (`Drawer.counts`: the renderer's own `info`), pieces alive and the triangles they hold,
  the laser's last cut, the rays of its costliest step since the last report, and model bytes
  fetched. `GameEvents.onStats` reports it every `STATS.every` seconds (`lib/stats.ts`);
  `GameView` passes on its `onStats`, which only `EditableGame` gives, and without it the loop measures nothing
  (`createFrameStats`, `engine/frameStats.ts`, is made only then): the laser's
  port is timed (`meterLaser`) only then. It goes through a
  `createLatest` store (`src/lib/createLatest.ts`, read with `useSyncExternalStore`), not
  `GameView`'s state, so the page, editor included, is not drawn again twice a second.
  `GameEvents.onFrame` is the same measuring told frame by frame (`MeasuredFrame`: the frame's
  own times, which frame and step it is, what it drew, and the GPU's answers that came with
  it), for the workbench's Benchmark tab (see [workbench.md](workbench.md)): with it or
  `onStats`, the loop measures; with neither, nothing.

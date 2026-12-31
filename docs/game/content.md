# Content, levels, props, tuning

Moved word for word from [CLAUDE.md](../../CLAUDE.md), which keeps the rules most tasks need.

- **Content** (`content/`, `lib/content.ts`, `infra/content.ts`, `infra/content.schema.ts`): what
  the game is made of, as JSON files: a character a file in `content/characters/`, a type of
  enemy a file in `content/enemies/`, a weapon a file in `content/weapons/`, a level a file in
  `content/levels/`, a prop a file in `content/props/`, a type of drone a file in
  `content/drones/`, and `squad.json`, `camera.json`, `sounds.json`. A definition holds everything that makes the thing itself: its label, its `model` folder, its tuning defaults,
  its hold and the weapon it carries (by id: a character's arsenal, an enemy's `weapon`, a type of
  drone's `weapons`), the look of its shots, its cut face, its
  stand-in's colours, its sounds, and `notes` (the reasoning a comment would carry). Five
  rules:
  - **A definition is data.** No functions, no three.js types; a colour is a `#rrggbb` string.
    Behaviour stays code in `lib/`, with tests; a definition only gives it numbers.
  - **`lib/` names no content.** The rules get what they need as arguments (`EnemyWorld.roster`,
    `muzzleFor(feet, target, hold)`, `HearParams.sounds`); the views get the definitions
    (`createEnemyView(scene, { definitions, weapons, models })`,
    `createShotView(scene, weapon.shot)`, `createCharacterView(model, { hold, design, clips })`,
    `createSoundPlayer(target, { sounds, library })`).
  - **Kinds are code, instances are data.** The code knows what an enemy, a named sound, a
    weapon is; the files say which there are. A new way of fighting is still code: a type of
    drone's capabilities (`movement`, `targeting`, `interceptors`, `abilities`) each name a kind
    the code has a rule for (`orbit` or `follow`, `nearest` or `none`, `bullets` and
    `projectiles`, `lift` and `repair`), and a new kind is a rule in `lib/drones.ts` (an
    interceptor's in `lib/intercept.ts`), a `case` in its `switch`, and a row of
    `DRONE_SETTINGS_READ` naming the settings it reads.
  - **One check, three users.** The schemas (`readContent`: every file parses, one character at
    least, ids and orders unique (the characters' and the enemies'), sorted by `order`, a level,
    a prop or a weapon named for its id, every character, enemy and type of drone carrying a weapon
    there is, a type of drone one at most, no specials
    yet, a type of drone's capabilities each of a kind there is a rule for) and `contentProblems` (every
    sound named is a recording, every enemy's chase speed under every character's run, every
    character's holds and every enemy's over a barricade and at the eye, grip before support, a
    grenade launcher a character's only and firing grenades, a salvo within its launcher's reach
    and magazine, a magazine, a hitscan, a handling and a beam only on a character's weapons, a
    type of drone's weapon one that fires shots that fly with no magazine, handling or charge, and
    none on a type that aims at nothing, a
    heat only on a beam, a character's specials none yet,
    a weapon on one of a character's keys only and one weapon to an id (the weapons' part is
    `weaponProblems`, `lib/weaponRegistry.ts`), the laser's hum under an enemy's shot, a level names only
    types and props there are, decor under a barricade, a camera whose normal view is between
    its tilts: `cameraProblems`) are what the tests, the import script
    and the editor call. A weapon's model is checked against the manifest apart
    (`weaponModelProblems`: the Fit tab, and a test of the shipped manifest). `infra/content.test.ts` runs them over the shipped files.
  - **The editor writes what the game reads**: the same shape, the same schema, the same file
    (Export and Save to project, see Editor).

  `CONTENT` is parsed at load (a bad file stops the game, naming the file and the setting), and
  `createGame(container, { level, content = CONTENT, … })` takes it, so a test page passes its
  own. **Done when it held**: copying `soldier.json` to `brute.json` with a new `id` and
  `order` put a third type in the editor and the game, with no other file changed.

- **The look of the picture** (`content/look.json`, `lib/look.ts`, `infra/look.schema.ts`,
  `infra/look.ts`, `engine/look.ts`; phase 1 of the rendering plan): how the scene's light
  becomes the colours on the screen, and how strong its lights are. A `Look` is a tone curve
  (`TONE_CURVES`: `none`, `soft`, `neutral`, `agx`, `aces`) and eleven numbers, each a row of
  `LOOK_FIELDS` (the editor's sliders and the zod schema are both built from that table, as the
  tuning's are): `exposure`, `environment` (how strongly the surroundings light the scene and
  are reflected in metal; 0 for none), `sky` (the light from the whole sky), `sun`, and
  `bounce` (the share kept of a grid of light probes' light, on a tier that has one: see
  "Light that bounces"; 0 for none); and six
  that the high tier's pipeline alone reads (below): `bloom`, `bloomRadius` and
  `bloomThreshold` (how strongly light past the threshold spreads, and how far), `occlusion`
  (the ambient occlusion's strength) and the grading's `contrast` and `saturation` (1 leaves
  the picture as it is; no LUT file).
  - **A file of its own, and no part of `Content`.** In `content/` beside the rest, written by
    the editor's Save to project as the rest is, and read by `infra/look.ts` alone
    (`DEFAULT_LOOK`): `infra/content.ts` never globs it. **No rule reads it**, so it is in no
    level's content version (the leaderboard's bests stay comparable through a retune), not in
    the content hash a `hello` carries, and not in the game server's bundle: retuning it
    redeploys nothing and ends no match. `Tuning` has no row for it either (the server bundles
    the tuning's defaults). Built before and after phase 1, `dist/play/server.mjs` was the same
    byte for byte.
  - **The curves.** `none` clips, as the picture did before (`LOOK_BEFORE`: no curve, an
    exposure of 1, no environment, the lights at 1.2 and 2, none of a grid's light, no bloom,
    no occlusion and a grading of 1 and 1: the picture as it was, which the editor's "As it
    was" switch draws on the medium tier; at another exposure `none` is three.js's linear
    curve, which only multiplies). `soft`, the one that ships, is the game's own
    (`engine/look.ts` writes it into three.js's custom curve, and `engine/nodes.ts` has it
    again as nodes: see "What is drawn as nodes"): a colour is left as it was made
    up to 0.8 of white, and what is brighter is rolled off toward white, paling as it goes, as
    Khronos PBR Neutral rolls it. `neutral` is Khronos's own, which first takes up to 0.04 off
    every colour, and blackened the folds of her suit; `agx` and `aces` are three.js's, the
    one paler and the other harder.
  - **The surroundings are made in code** (`lib/sky.ts`, `engine/look.ts`'s `SKY`): the
    level's sky at the horizon (`#9ccbea`, the background's and the fog's colour), a deeper
    blue overhead and the ground's green below, as a 256 × 128 picture that three.js filters
    once into an environment (`PMREMGenerator`; nothing downloaded, one texture more). Made
    when a look first asks for it: at a strength of 0 the scene has none. The ground is the
    colour the sky light has always given from below (`#5d7a4a`), not the floor's in the sun:
    with that one nearly twice the green came up from below, and a face out of the sun turned
    green in the Fit tab's preview.
  - **What ships** (`look.json`, waiting to be accepted): the `soft` curve, an exposure of 1,
    the surroundings at 0.3, the sky light at 0.5 and the sun at 2.1; for the high tier, a
    quarter of the grid of light probes' light (`bounce` 0.25, phase 9: the grid's light is
    added to the sky's and the surroundings', tuned without it, so all of it lit the shade
    twice), a
    bloom of 0.1 over a radius of 0.4 past a threshold of 1 (the screen's white), an
    occlusion of 0.8 (which no shipped tier runs), and a contrast and a saturation of 1.05:
    first numbers, to be tuned in the editor. The surroundings add
    light, so the sky light came down by as much: the lit floor, a wall in shade and a pillar's
    two faces are within 4 of 255 of the colours they had, a little bluer in shade. What it
    costs a frame is in [docs/workbench.md](../workbench.md)'s Benchmark.
  - **What goes through the curve**: every lit surface, the particles (`engine/particles.ts`,
    see Explosions) and the scope's lens (see Camera). Not the sky's flat colour nor the fog,
    which three.js never tone maps: they are as they were under every look.
  - **The same look everywhere a stage is made** (`createStage`): the game, an online match's
    view, every tier, and the studio's previews (`modelPreview.ts`, which shares the
    lights and the picture, so the Fit tab shows a material as the game does).
  - **How much of the picture is drawn is a tier** (`lib/quality.ts`,
    `infra/quality.storage.ts`, `hooks/useQualityTier.ts`; phase 4 of the rendering plan), in
    place of the one `lowTier` flag. `QUALITY_TIERS` are `low`, `medium` and `high`, each a
    `Quality`, data only: its render scale, whether shadows are drawn (`shadows`) and how
    (`sun`: the map's side, and whether it is fitted to the level), the lights it throws at
    once (`lights`, a `LightBudget`: how many, and how many of each kind), the grid of light
    probes that lights its shade (`probes`, a `ProbeGrid`: its spacing across and upward,
    `null` for none), whether it keeps today's renderer whatever is picked (`classicOnly`), and
    the passes it runs (`passes`, `null` for none).
    - **`low`** is the low tier as it was, to the pixel: no shadows, no light from a blast or
      a flame (one light, her laser's where its beam lands, as a phone always had), today's
      renderer whatever is picked. The default where the main pointer is a finger
      (`(pointer: coarse)`, `defaultQualityTier`), as it was.
    - **`medium`** is the picture as it was, to the pixel, with no pipeline: the default
      everywhere else. Neither phase 4, 5 nor 9 changed a player's default. Its shadows
      and its four lights are those a game always had (`SHADOWS_AS_EVER`, `LIGHTS_AS_EVER`),
      and it has no grid of light probes: it would put eight players over the GPU's line (see
      "Light that bounces", below).
    - **`high`** is the pipeline (below): bloom, anti-aliasing in light and grading. It
      leaves the ambient occlusion out (`passes.occlusion` is false): see the pipeline. Since
      phase 5 its shadows come from a map of 3072 pixels a side fitted to the level; its
      lights are medium's four (see "Light and shadow", below). Since phase 9 its shade takes
      the light the level reflects, from a grid of light probes 3 m apart (see "Light that
      bounces", below).
    - **The render scale** multiplies the pixels a CSS pixel is drawn with (`pixelRatioOf`:
      the device's own, 2 at most, times the scale, 2 at most). Every tier ships at 1. A player
      picks a tier alone; an admin sets the scale, from 0.5 to 2 (`RENDER_SCALE`, `qualityOf`),
      in the editor's Renderer section and the Benchmark tab.
    - **A player picks the tier on the Preferences page** (`/settings`, `QualitySetting`),
      kept in this browser alone, never on the account: see
      [docs/theming-and-languages.md](../theming-and-languages.md). **A game takes its tier as
      it is made**: `createGame` and `createOnlineGame` read `storedQuality()` unless given a
      `quality`, so the page that shows a game carries nothing of the tiers (they come with the
      engine's chunk). The editor gives its own, and a change there makes the game again, as
      the renderer switch does. Single-player, an online match's view (`/play`) and the
      workbench's guests follow the same tiers; the studio's model previews keep today's
      drawing.
  - **Light and shadow are a tier's** (phase 5 of the rendering plan; `Quality.sun`,
    `Quality.lights`, `lightingOf`): on today's `WebGLRenderer` alone. three.js's new renderer
    keeps the shadows and the four lights a game always had whatever the tier asks
    (`lightingOf(quality, nodes)`), and the readout and the benchmark's record say so
    (`isLightingAsAsked`).
    - **The sun's shadows are one map of the whole level** (`castShadows`, `engine/world.ts`),
      so nothing pops in or out of shadow as she moves and no edge swims. As a game always
      drew it (`SHADOWS_AS_EVER`: low's and medium's), the map is 2048 pixels a side over the
      level's half extent each way from where the sun looks, upright: 2.9 cm a pixel on the
      yard, 1.4 on the arena. On the yard that box leaves two corners out, and the blocks
      there (at 25, -22 and -25, 25) cast no shadow.
    - **Fitted** (`fitSun`, `lib/sunFit.ts`, pure and tested), the box is turned about the
      sun's line of sight until a side of the floor runs along the map, and is the smallest
      such box holding the floor and everything up to 6 m above the tallest block
      (`SHADOW_HEADROOM`): the whole level casts and takes shadows. It begins behind where the
      sun stands where the level reaches that far (a `near` under 0: the box has no eye). Its
      bias is the same 4 cm of depth. On the high tier's 3072 pixels a side that is 2.3 by 1.9
      cm a pixel on the yard (70.6 by 57.6 m), 1.6 by 1.3 on the courtyard, 1.1 by 1.0 on the
      arena.
    - **Why 3072 pixels a side.** Measured on an M1 Pro at 1920 × 1080, on the high tier.
      With the cap off the map takes about 4 frames in 100 from a game of one (272 a second
      where the map a game always had gave 283) and 2 from the eight-player scene. Waited
      for behind a fence each frame, the GPU takes 6.7 ms at the median with it and 6.4 with
      the map a game always had, and 7.5 and 7.4 with eight players. At 4096 pixels a side
      (1.7 by 1.4 cm on the yard) the fence shows no more, but a game of one loses 9 frames
      in 100 with the cap off, and the map takes 134 MB of the GPU's memory where 3072 takes
      75 and 2048 took 34 (a colour and a depth of 4 bytes a pixel each). A tier may ask for
      any size (`SunShadows.mapSize`): the numbers are in the workbench's "Phase 5 held
      against it".
    - **Why one larger map and no cascades.** three.js's `CSM` patches shaders through
      `onBeforeCompile`, and `CSMShadowNode` is the new renderer's alone. three.js 0.187 does
      have cascades for today's renderer (the `SunLight` addon, two in one atlas), and a near
      map following her beside the whole-level one was tried on it. Both draw every caster
      once more a frame, cost more than the larger map (the workbench's "Phase 5 held against
      it"), and on the yard the stock cascades are no finer near her than the map a game
      always had. A box that follows her alone loses the far shadows.
    - **Every draw into the shadow map is a caster drawn once more**: about half of a
      frame's draw calls on medium (52 of 99 for one player on average, 124 of 236 for eight).
      The drawer counts them apart (`DrawnCounts.shadowDraws`, `countShadowDraws` in
      `engine/drawer.ts`): three.js keeps one sum of a frame's draws with `info.autoReset`
      off and tells nobody when its shadow pass runs, so the pass is called through a function
      of ours on the renderer's own `shadowMap`, which reads the sum before and after. Not
      counted apart on three.js's new renderer (0).
    - **The lights a game throws are one pool** (`engine/lightPool.ts`): her beam's where it
      lands, a rocket's flame, a blast. The pool is made with the game (`createGame`), as
      many `PointLight`s as the tier has, all dark until used: adding or removing a light makes
      every lit material's program again. The views offer what would throw light as they draw
      (`LightPool.offer`: where, its colour, how strong, how far, its kind and age); once all
      have, the game lights them (`LightPool.light`, seen from the camera).
    - **Which sources are lit is a rule of the view** (`pickLights`, `lib/lightPool.ts`, pure
      and tested): of each kind the newest, up to the tier's share for the kind
      (`LightBudget.beams`, `flames`, `blasts`); if that is still more than the pool, those
      that show least from the eye are left out (`shownFrom`: its strength, falling with the
      square of its distance in reaches). They are lit in a fixed order, beams, flames,
      blasts, the newest first: with medium's four (one beam, one flame, two blasts) that is
      the lights a game always had, summed in the order it always summed them, to the pixel.
    - **A dark light costs what a lit one does.** three.js's programs work every point light
      out for every pixel of every lit surface, with no way round one of no strength. Measured
      with the cap off at 1920 × 1080: a pool of 8 takes 10 frames in 100 from a game of one
      on medium and a pool of 16 takes 35, the same dark as with every light lit; 16 put the
      eight-player scene over the GPU's line. On the high tier a pool of 8 adds 0.7 to 0.9 ms
      to the GPU's wait behind a fence and puts a game of one on its line. So the high tier's
      pool stays at four, and a larger one waits for a renderer that gives a light only to
      the pixels it reaches.
    - **Nothing in the shipped models gives off light.** No material of the six `.glb` files
      has an emissive colour, an emissive map or an emissive strength, so no part of a model
      was given a glow. What feeds the high tier's bloom is what did before: blasts, flames
      and a hot barrel (additive particles), her beam and a powered drone's eye (`GLOW`).
      A model that comes in with an emissive map has its lights glow there (phase 8:
      `engine/suitLights.ts`, see [docs/game/models.md](models.md)'s "A suit's lights are a
      mask in the file"): the glow is the model's own paint drawn brighter, and throws no
      light on anything, so it takes none of the pool's.
    - **Through the scope** the lens draws the same scene with the frame's own shadow map
      (`drawAgain` draws no shadows again) and the pool's lights as the frame lit them, so the
      finer shadows show magnified there. The scope's own two lights (`engine/scope.ts`) are
      in its own scene and light the scope's body alone: nothing of this reaches them.
  - **Light that bounces** (phase 9 of the rendering plan; `Quality.probes`, `lib/probes.ts`,
    `engine/probes.ts`): the shade lit by what the level reflects, from a grid of light probes
    baked once a game, on the high tier alone. On today's `WebGLRenderer` alone, and in a game
    of one alone: an online match's view (`createOnlineGame`) asks its stage for none
    (`createStage`'s `probes`).
    - **What it is**: three.js 0.187's `LightProbeGridWebGL`, as it ships; no shader of ours.
      Its probes stand at the middle of cells `spacing` metres across and `rise` metres up,
      over the whole floor (the level's half extent each way) and up to 6 m over its tallest
      block (`probeLayout`, `PROBE_HEADROOM`): over the yard at 3 m, 20 × 3 × 20, 1,200
      probes. Each keeps the light it sees all round (nine numbers a colour, spherical
      harmonics of the second order), drawn from the level lit as a frame lights it: the sun
      and its shadows, the sky's light and the surroundings. Wherever a lit surface is in the
      grid's box, three.js adds the light of the probes round it (read half a cell out along
      its normal) to what the sky's light and the surroundings give it. So a wall in shade
      takes the sunlit floor's green and the sky's blue, and a floor in shade takes the
      colour of a block beside it.
    - **Which tiers have one is data** (`QUALITIES`): high, at 3 m. Low and medium have none.
      Measured on an M1 Pro at 1920 × 1080, at 60 a second: the grid's light costs the GPU
      0.7 to 2.3 ms a frame at the median and 0.1 to 3.6 at the 95th percentile, whatever the
      spacing, since each lit pixel reads seven pictures however far apart the probes are (one
      cell read 0.7 in one set of runs and 1.6 in another: where in that range it is, is not
      settled). On
      medium it put eight players over the GPU's line in every run, at 2 m and at 3 m (8.8 ms
      to 10.9 at 3 m), so medium stays the picture a game always had. High was over that line
      before it (18.3 ms with one player). A spacing of 2 m buys nothing a frame and takes
      1.25 s to bake on the yard; 1 m (36,000 probes) cannot be baked at all (below).
    - **What reads it**: every classic lit material three.js draws (`MeshStandardMaterial`,
      `MeshPhysicalMaterial`, copies of a shape among them): the level's floor and blocks,
      the props, her, the enemies, the drones, a shot in flight. **What does not**: a material
      drawn as nodes on today's renderer (`engine/nodes.ts`: a cut's pieces, their faces and
      their rims). three.js's handler gives node lighting the scene's lights but never a grid,
      so a piece is lit as it always was, and in the shade it is darker than the body it was
      cut from. Nor what is unlit: the particles, the beam, the scope's lens, the interface.
      The scope's body is in a scene of its own, with no grid.
    - **In the scene from the first frame, dark** (`createProbes`), as the pool's lights are:
      a scene with a grid makes every lit program again. Until it is baked it holds a picture
      of one dark pixel, so every program is made once, with it, before the first step (7 or
      8 more on high than without). It stands in the level's own group beside the
      sun and the sky's light, never among the lights the views throw (`sceneCounts`).
    - **Baked once the level and its props are in** (`World.ready`), from the level alone:
      whoever is in the scene besides is hidden while it is drawn, and the lights a game
      throws are made dark (a game can be played while its props come in, and a blast lit as
      it bakes would light the shade for the rest of the game). A game bakes it once: no level
      moves (the editor bakes it again when it changes the light it was baked from, below).
      The sun and its shadows are drawn every frame as before. Who moves is lit by the grid
      and casts nothing into it: a fallen enemy or a piece darkens no floor.
    - **What it costs to bake**: on the yard at 3 m, about 0.35 s warm and 0.37 to 0.42 s in
      a profile Chrome had not drawn in (the arena 0.13 s, the courtyard 0.17 to 0.2), in one
      go on the main thread. It holds the page as it is made: a game ready at 2.8 s is ready
      at 3.1. Where a player is already playing as the props come in, that is one frame of
      about 0.35 s. The very first bake on the machine, with no program of Chrome's kept
      anywhere, took 3.1 s at 2 m.
    - **What it holds on the card**: one 3D target of 32-bit floats, x × y × 7(z + 2) texels
      of four channels (`probeBytes`): 147,840 bytes on the yard at 3 m (537,600 at 2 m).
      `Game.held()` counts it.
    - **Light through walls**: none. The grid's light alone, drawn from above, shows no
      light on the far side of a thin wall. It does show a dip in the floor on both sides of
      one, where the probes nearest the wall see mostly wall: 1 to 6 levels at 3 m, more at
      2 m (a row of probes 0.1 m from a face). Probes inside blocks there are at every spacing,
      so no spacing ends it.
    - **The light stacks, so the look keeps a share of it** (`Look.bounce`, "Bounced light"
      in the editor, 0.25 as it ships). The grid's light is added to the sky's light and the
      surroundings', which were tuned for a game without it: all of it lights the shade twice
      and the whole picture is lighter (on the yard a floor in shade from 89 to 153 in sRGB,
      a sunlit floor 152 to 191, a wall in shade 54 to 98). Light adds up, so the grid is
      baked with the level's light at that share (`litForBake`: its sun and sky light, the
      surroundings, the sky's colour behind and the fog's), and nothing is drawn otherwise; at
      a quarter the floor in shade reads 109, the sunlit floor 163, the wall in shade 78. No
      other number of the look was touched, so the sky's light still lights the shade as it
      did (a cut's pieces, which do not read the grid, keep it).
    - **Baked again only for the editor.** A change of the look's light the grid was baked
      from (`bakedAlike`, `BAKED_FROM`, `lib/probes.ts`: `sun`, `sky`, `environment`,
      `bounce`; the curve, the exposure and the passes are laid on the frame after) bakes it
      again once the look has
      stayed as it is for 300 ms (`REBAKE_AFTER`, `createStage`): a slider sends a look a
      frame, and a bake holds the page for about 0.35 s. A game's look never changes, so a
      game bakes once.
    - **What three.js 0.187 leaves to whoever uses it**, none of it patched. Its addon keeps
      what it bakes with in its own module (the cube's target, the target it gathers the
      probes in, its materials, its scene, its empty picture) for the next bake, and its
      `dispose()` never lets go of them: the grid watches the renderer through its bake and
      lets go of what it drew into and with but its own light. It gathers every probe's light
      into one picture a probe a row, so a grid of more probes than the device's largest
      picture is tall (16,384 here) bakes black: `holdsProbes` keeps such a grid, and a device
      that cannot draw into floats, from making one. It has no strength of its own.
    - **three.js's new renderer has none.** Its grid is another addon (`LightProbeGrid`, read
      through `LightProbeGridNode`), not built: `lightingOf` gives it none, and the readout
      says so as it does for the shadows.
    - **`dispose()` lets go of it** (`Probes.dispose`, before the drawer): two games in a row,
      each let go of twice, leave on the GPU what `main` left.
  - **What there are many of is drawn in copies** (phase 6 of the rendering plan;
    `engine/copies.ts`, `engine/crowd.ts`): three.js draws a mesh a draw call, and once more
    into the sun's shadow map, so eight players' drones alone were 65 of a frame's 236 draws
    on medium, and the yard's plain blocks 38 of one player's 99.
    - **A set of copies is one shape drawn many times in one draw** (`createCopies`): an
      `InstancedMesh` of a fixed capacity, each copy placed, turned and sized by a matrix of
      its own and tinted by a colour of its own, with an opacity of its own where they fade.
      Classic materials, so three.js's own programs on either renderer. It is filled again
      every frame, as a layer of particles is: a view adds what it draws (`add`), and nothing
      is held from one frame to the next, so nothing is freed and nothing leaks. That holds
      paused and in slow motion too: the views are brought up to date every frame.
    - **The copies are the game's, as the lights are** (`createCrowd`, made by `createGame`
      beside the pool of lights): a view asks for a shape by name (`Crowd.copies`), the first
      to ask makes it, and every other view of that game draws with the same one. So the
      benchmark's eight players, each with views of her own, are three draws for their
      thirty-two drones; a game of one goes the same way with four. Once every view has drawn
      the game shows them (`Crowd.show`, after the lights are given out).
    - **What is a copy**: a drone's shell, eye and band (`drone-shells`, `drone-eyes`,
      `drone-bands`, 32 each: `DRONE_COPIES`), every shot in flight and every tracer's streak
      whatever its weapon (`bars`, 160: one box a metre a side, sized and coloured a copy), and
      every impact's flash (`impacts`, 64: one ball, sized, coloured and faded a copy), and a planted charge's slab
      and lamp (`charges`, `charge-lamps`, 32 each: `CHARGE_COPIES`). One
      mesh serves every look, since a look is a size and a colour. A mesh a look would be as
      many draws as there are looks in flight, for nothing in return.
    - **What is not**: a drone fading between the camera and her, which is drawn by three
      meshes of its own exactly as before (so its place among the frame's see-through things
      and its see-through programs are what they were), a drone's jet, repair beam and zap,
      and anything past a capacity. A drone past `DRONE_COPIES` is drawn by its own meshes; a
      bar past its 160 or an impact past its 64 is not drawn (eight players have 8 bars and 19
      flashes at their most; a frag grenade's burst is 48 bars for 0.08 s, so two at once fit
      beside a fight, and there were 64 bars before it).
    - **Never culled as a whole.** three.js would cull a set of copies by a sphere worked out
      once, and copies that move would vanish at the screen's edge, so every copy is handed to
      the card, which clips those out of view (`frustumCulled` off). With eight players that
      is 24,000 triangles a frame more on medium (497,000 where three.js, culling each drone,
      handed over 473,000), 23,000 of them the drones'.
    - **Their programs are made at load.** A set of copies shows with no copies until the
      first frame is drawn: three.js then makes its program, and its shadow's, and draws
      nothing. From then on it shows only while it has copies, so nothing to draw is no draw
      call. Five programs more than a game made before, on medium (four on low), none of them
      in a fight.
    - **Shells cast their shadows with a depth material of their own** (`shadowDepthFor`, as
      the level's copies of a prop do): with three.js's own, shared with every plain mesh,
      the shadow pass looked its program up again going into the copies and coming out of
      them, twice a frame (counted over a run of eight players: 19,325 calls of `getProgram`
      without it and 11,754 with it, where `main` makes 12,397).
    - **The flashes are drawn before a frame's other see-through things** (`IMPACTS_FIRST`,
      the copies' `order`). Each was a mesh of its own, which three.js placed among them by
      how far it was; one mesh has one place. So a flash is under a muzzle's flash, a beam,
      a flame and a drone fading out whichever is nearer, where it was over the one behind
      it. The flashes themselves are still drawn farthest first (`show` sorts the copies
      that fade).
    - **A level's plain blocks are one mesh** (`blocksMesh`, `engine/world.ts`): the same
      boxes corner for corner, moved to their places as the mesh is made, a block's colour on
      its corners. One draw and one into the shadow map for all of them: 36 draws a frame
      fewer on the yard, on medium. A block that names a prop keeps a box of its own until its
      model is in. The mesh is drawn whenever any of the level is in view (12 triangles a
      block the card clips, where three.js culled a box out of view).
    - **What it comes to**, on medium at 1920 × 1080, seed 7, after the warm-up: 58 draws a
      frame for one player where there were 99 (26 into the shadow map where there were 52),
      and 146 for eight where there were 236 (71 where there were 124). On low 32 and 75,
      where there were 47 and 112.
    - **What the picture keeps and what it does not.** With every part switched off the
      frames are `main`'s to the pixel, paused and at a quarter speed too. The bars are too.
      The rest differs, on low and medium in 600 pixels at most of a frame of two million,
      and in three ways: where a block stands on one of the floor's grid lines, which lies
      in the plane of its face, the line and the face were at the same depth and still are,
      and the other of the two now shows along the foot (most of the pixels); an edge of a
      block or a drone crosses one of a pixel's four samples differently (a copy's corners
      and the merged mesh's are worked out in other arithmetic than a mesh's own matrix
      was); and a flash's place among see-through things, above. On high the bloom spreads
      any of the three that falls under light past white (a flash over a muzzle's, a foot
      under her beam, a glowing drone's edge): the same few hundred pixels, and a level of
      255 more or less over as much as a tenth of the frame round them. They were accepted
      as they are on 2026-12-28. The sheets and the counts are in the workbench's "Phase 6
      held against it".
    - **No particle effect was moved to the vertex shader.** Each effect's look is worked out
      on the CPU once a frame (`lib/` look functions, `engine/particles.ts`) and costs tens of
      microseconds with eight players; the numbers, and why none was worth a twin on the GPU,
      are in the workbench's "Phase 6 held against it".
  - **What a game holds on the graphics card is counted, and has a budget** (phase 7 of the
    rendering plan; `lib/videoMemory.ts`, `lib/gameModels.ts`, `engine/sharedMaps.ts`,
    `engine/census.ts`): video memory beside the download.
    - **A file's cost on the card is worked out from the file** (`modelVideoBytes`): each
      map's pixels with its mipmaps at 4 bytes (a map of 2,048 px is 22.4 MB, one of 1,024 px
      5.6 MB) and its mesh at 48 bytes a vertex. A character is 67.6 to 67.9 MB (three maps of
      2,048 px), the wall 11.2 MB, the Iron Reaper 17.0 MB. `BUDGETS.video` holds each kind
      to a line (a character 70 MB; a prop, a weapon and a surface 18 MB) and `BUDGETS.game`
      the models of the heaviest game to 384 MB (the yard as Alice: 214 MB, three characters
      and the wall). `pnpm assets` prints both, `infra/assetFacts.test.ts` fails over either,
      the intake refuses a file over its line (`checkModel`), and the workbench's Assets tab
      shows the same.
    - **A file's maps are on the card once a game** (`shareMaps`). Each view parses its own
      copy of a model (the game changes its copy), each copy came with its own pictures, and
      each went up: two types of enemy drawn with one model held its maps twice, and every
      one of eight players held every model again. three.js keeps one texture on the card for
      every picture (a `Source`) and way of sampling it. So the first copy's pictures are kept
      for the file, every later copy's textures are pointed at them, and the later copy's own
      are closed at once, never uploaded. The file is known by its bytes, which the store
      hands every holder alike; they are kept in the engine (a `WeakMap`) and never in the
      store, which is on every player's first page. One player's game holds 67 MB less than
      `main`'s did and eight players' 1,007 MB less; 9 maps of 2,048 px go up at load where
      12 and 54 did. three.js's new renderer uploads a texture for each, whatever they show:
      nothing is saved there, and the record says so (`Held.shared`).
    - **The game counts what it holds** (`Game.held()`, `census`): every picture a material
      in the scene draws with, the skeletons' bones, the surroundings, every mesh's buffers,
      and what the frame is drawn into (the sun's map, the pipeline's squares, the scope's:
      `Drawer.targets`), and the grid of light probes' light (`Probes.targets`, every layer of
      its 3D target). It is counted from three.js's own objects, sizes times bytes a
      pixel, so tests hold the sums (`census.test.ts`) and the benchmark's record keeps them
      (`BenchResult.held`). Held against every call WebGL was given on the real GPU it is
      within 1.3 MB, on each tier, for one player and eight. Not in it: the canvas's own
      picture, the programs, and what the browser and the driver keep besides.
    - **What a game holds** at 1,920 × 1,080, in MB, one player then eight: Low 233 and 249,
      Medium 267 and 283, High 472 and 488. The models' maps are 212.5 of each (nine of
      2,048 px, the three characters', and two of 1,024 px, the wall's), the scope's square
      and the surroundings 15, one player's meshes 6. Medium adds the sun's map (33.6). High
      holds a larger one (75.5) and 164 more for what its pipeline draws into (light in half
      floats at four samples a pixel, its depth, the bloom's chain, the scope's square in
      light). Eight players add 16 of meshes and no map.
    - **Every map keeps its size.** Her maps hold about 1,030 texels a metre of her. At
      1,920 × 1,080 the camera at rest shows a metre of her on 290 pixels, so a frame reads
      between the 1,024 and the 512 px levels of her maps; the 2,048 px level is read within
      1.8 m of the camera, within 6.4 m through the 3.5× scope, and at 3,840 × 2,160 at rest.
      Capped at 1,024 px, 1 to 2% of a frame's pixels change (3% through the scope on Low
      and Medium), by one level of 255 on average, nine pixels or fewer by more than 8 and
      none by more than 19, and the models' maps take 61.5 MB in place of 212.5.
      No file was made smaller: what it would save is under the budget already, and it is
      seen on the largest screens. **No tier caps a map's size**: it was measured by a switch
      of the benchmark's page alone, and is the first thing to build if a phone's memory asks.
    - **No KTX2.** Nothing asks for it yet: no map goes up at first sight (every model's is
      up before the first step, in the frames the models come in on), and with a file's maps
      held once a game is inside its budget on every tier. It would take a transcoder in the
      page and an encoder on this machine.
    - **What is written to the card every frame** is the skeletons' bones (a texture of
      12 × 12 a body drawn) and the copies' places and colours (`engine/copies.ts`), about
      24 KB a frame for one player: no map.
  - **The pipeline** (`engine/pipeline.ts`, `engine/layers.ts`, `engine/glow.ts`): what a
    frame goes through on the high tier, on today's `WebGLRenderer` alone, in three.js's
    `EffectComposer` (`three/addons/postprocessing/`). No second stack in TSL: three.js's new
    renderer draws as phase 3 left it, with no pipeline (`Drawer.passes()` is `null` there,
    and the readout and the benchmark's record say so). Without `EXT_color_buffer_float` or
    `EXT_color_buffer_half_float` (`holdsLight`) a game is drawn as on `medium`.
    - **The world is drawn as light** into a target of half floats with four samples a pixel
      and a depth texture: the anti-aliasing is multisampling, on light, and nothing is kept
      from one frame to the next (no temporal pass, so nothing trails). Every material puts
      out light there with no curve: three.js's rule for a target that is no display, which
      the game's node materials follow (`displayOf`).
    - **The passes**, in order: the world; the ambient occlusion (three.js's `GTAOPass`,
      given the world's own depth, so nothing is drawn a second time; half the canvas's size
      a side, 8 samples); the bloom (three.js's `UnrealBloomPass`); and the output, the
      game's own pass, a node material: the grading (saturation, then contrast about middle
      grey), then the look's curve and the screen's colours by the rule every material of
      the game ends with on the canvas (`drawn`: `soft` from `SOFT`, written once). A pass
      that would change nothing is not run (`bloom` at 0, `contrast` and `saturation` at 1
      still go through the output, which is the curve).
    - **The ambient occlusion is in no shipped tier.** From depth alone it speckles the
      tiled floor, and it is the costliest pass (the workbench's "Phase 4 held against it").
      The pass is kept: a tier whose `passes.occlusion` is true runs it.
    - **What changes in the picture, pass or no pass.** Fog is mixed into the light, before
      the curve, where without a pipeline it is mixed after, on the screen's colours.
      See-through layers (a fading body, a shield, smoke) are blended in light: dark ones
      come out lighter and bright ones stronger. Particles' glows add light where they were
      screened under the curve (`SCREENED_GLOW`), and feed the bloom. Edges are smoothed in
      light. None of it is retuned: the look and the fog are as they ship for `medium`.
    - **What blooms**: light past the threshold, 1 being the screen's white. Blasts and
      flames are past it of themselves. A beam and a powered drone's eye are unlit, in the
      screen's own range, so where a bloom runs they are drawn brighter (`GLOW`: the beam 4
      times, an eye 2.5; `Drawer.glows`), and as they always were where none does. A suit's
      lights are lit paint: where a bloom runs the paint under their mask gives off 8 times
      its own colour (`GLOW.lights`, phase 8), and is paint where none does.
    - **The interface stays out of it** (`INTERFACE_LAYER`, `asInterface`): an enemy's health
      bar and marker, the salvo's circle and arc, the studio's physics debug lines. They are
      on a layer of their own, left out of the world's draw, and drawn after the output onto
      the canvas as they are drawn without a pipeline, behind what hides them (the output
      writes the world's depth). Two things follow. They are drawn over smoke and a blast's
      glow, which tint them without a pipeline. And a health bar in front of a farther wall
      always shows: without a pipeline three.js draws opaque things by material before
      distance, a bar writes no depth, and a wall drawn after it paints over it.
    - **The scope's lens** is given a square of light (`lensSquare`), develops it itself
      (the grading, then the curve: `LensTarget.develop`), and the bloom runs inside the
      scope too (a second bloom pass over the square). Without a pipeline the square is
      marked as a display and holds the screen's colours, as before.
    - **Programs are made at load.** The specks that make the pieces' programs are drawn in
      the frame itself, so on this tier they are made for the target of light. The
      interface's are asked for ahead, for the canvas and for the scope's square
      (`renderer.compile`); a node material's (the arc) is made by drawing it once where
      nothing lands (a scissor of no size).
    - **What three.js 0.187 leaves to whoever uses these**, none of it patched: `GTAOPass`
      lets go of neither its `gtaoMaterial` nor its `blendMaterial`, and `UnrealBloomPass` not
      of its `materialHighPassFilter` (all let go of here); the
      renderer clears what it draws into for a scene whose background is a colour whatever
      `autoClear` says (the interface is drawn with no background); a node material reads a
      target's picture from the top down; the handler of node materials takes a program's
      uniforms to be the material's last build's the first time the program is drawn with,
      so two programs of one node material are never made ahead of a draw; and it leaves a
      node material's depth out on the canvas unless the renderer has a `depth` property,
      which today's lacks and the pipeline gives it while it lives.
    - **`dispose()` lets go of the composer, its passes and every target**, twice in a row
      without a word; a resize is followed the next frame (`fit`).
  - **What is drawn as nodes** (`engine/nodes.ts`; phase 2 of the rendering plan): the cut's
    look (see Laser), the particles (see Explosions) and the scope's lens (see Camera) are node
    materials, written in three.js's shading language (TSL). Today's `WebGLRenderer` draws
    them beside its classic materials through three.js's handler (`WebGLNodesHandler`, an
    addon; `drawNodes` gives it to the renderer as `classicDrawer` makes one), and three.js's
    new renderer, the admin's to try (below), draws them from the same nodes. No
    `ShaderMaterial` and no `onBeforeCompile` is left in `src/`. **A node material comes out as
    a classic one does**, so a piece of a cut body matches the body beside it:
    - **The handler is given the classic rule** (`drawn`, `displayOf`). As it ships it sends
      every node material through the renderer's curve and into its colour space whatever is
      drawn into, where three.js's own materials go through them on the canvas and in a
      target marked as a display alone (the scope's lens under a curve), and are drawn as
      light into any other target. And three.js's node fog mixes light before the curve,
      where a classic material is fogged after it, on the screen's colours. `drawn` puts a
      colour out through the curve, into the colour space, then fogs it, with the fog's
      colour as that colour space has it. A node material that leaves three.js's own fog on
      (`fog`) is not fogged again: the game's turn it off.
    - **`soft` is written twice**: in GLSL for the classic materials (`engine/look.ts`) and as
      nodes (`softToneMapping`), since the handler's library knows three.js's own curves
      alone; `drawNodes` adds it as the custom curve. Both read the same two numbers (`SOFT`,
      `engine/look.ts`) and do the same sums in the same order. Held on a ramp of colours
      (2026-12-26: every hue at four saturations, from black to eight times white, 524,288
      pixels, at exposures of 0.5, 1, 1.2, 2 and 4, drawn by an unlit classic material and by
      its node twin and read back): not one byte apart, nor under `none` and `neutral`.
      three.js's own `agx` as nodes is 1 of 255 from its GLSL on 327 to 458 of those pixels,
      and its `aces` on 2 at one exposure. Both curves stay until no classic material is left.
    - **A mesh is placed as a classic material places it**: its place as the camera sees it is
      worked out before the card (three.js's `highpModelViewMatrix`), not on it, so a piece's
      outline is the same to the pixel.
    - **A material of a mesh drawn with several is built as its only one.** The handler's
      build reads the mesh's `material` for the colour and the maps of the one it builds, and
      on a cut piece (its surfaces, then its cut faces) finds the list: the pieces of a
      textured body came out black. `drawNodes` shows each build the one material.
    - **What the handler leaves to whoever uses it** (three.js 0.187). It makes a program for
      each set of nodes, so nodes are shared where a program is to be (the rim of a kind of
      surface, the shader of a kind of particle layer). It writes each material's shader in
      JavaScript the first time the material is drawn: 5 to 6 ms for a lit one, about 1 ms
      for a particle layer's or the lens's, where a classic material only looked its program
      up. So what can be is drawn early: the pieces' materials as a body comes in (see
      Laser), the scope's with the game's first frame (see Camera). A build
      disposes its mesh's geometry in a microtask, which is uploaded again at its next draw.
      A node material is drawn by meshes of one kind only: one shared by a skinned mesh and a
      plain one throws as it is drawn.
    - **A look changed while a game runs is followed** (`Game.setLook`, the editor's
      doing): three.js makes the node materials' programs again for the new curve as it does
      the classic ones'. Held in a browser: a game switched to "As it was" at one step and
      back 300 steps later, another the other way round, and a third from `soft` to `agx` at
      another exposure, each drew every later frame (a fresh cut, a cooled one, four particle
      effects, the whole view) as a game that had that look from its start, to the pixel.
    - **Where no node material is drawn the handler costs next to nothing**: an online
      match's view draws none (about 12 µs a frame, four calls), and the studio's previews
      make a renderer of their own with no handler, since they draw none.
    - **Tests ask the nodes** (`engine/testNodes.ts`): three.js writes a node material's
      shader only as it is drawn, which takes WebGL, so a test walks a material's nodes for
      what a frame gives them (a value by its name) and which attributes they read. What the
      nodes then work out is pixels, which the frames of the benchmark hold
      ([docs/workbench.md](../workbench.md)'s "Phase 2 held against it").
  - **Which renderer draws is a choice, the admin's alone** (`lib/renderer.ts`,
    `engine/drawer.ts`, `engine/nodeDrawer.ts`, `infra/loadDrawer.ts`; phase 3 of the rendering
    plan). `RENDERERS`: `classic` is today's `WebGLRenderer` with its handler, which draws every
    player's game; `webgpu` and `webgl2` are three.js's `WebGPURenderer` on WebGPU and on its
    own WebGL 2 backend, for an admin to try from the editor's Renderer section and the
    Benchmark tab ([docs/studio.md](../studio.md), [docs/workbench.md](../workbench.md)).
    Measured on 2026-12-27, neither backend was inside the budget (the workbench's "Phase 3
    held against it"), so a player gets today's. three.js stays at 0.187.0.
    - **The engine asks a drawer, never a renderer by its class** (`Drawer`). `createStage` is
      given what makes one (`MakeDrawer`; `classicDrawer` unless given), and the drawer holds
      what one renderer does another way than the other: when its loop may start (`loop`), what
      is drawing (`drawnBy`), the surroundings, the scope's square (`lensTarget`), a second
      draw of the frame (`drawAgain`), making ahead (`compile`, `ahead`), the counts, the GPU's
      timer, disposal, and the tier's pipeline (`draw`, `setLook`, `glows`, `passes`). The low
      tier keeps today's whatever is given, and so do the studio's previews
      (`modelPreview.ts`).
    - **A player's page never fetches the new renderer.** `engine/nodeDrawer.ts` is the only
      file that imports `WebGPURenderer`, and `infra/loadDrawer.ts` the only one that imports
      it, with `import()`, for a choice other than `classic`. `GameView` takes `loadDrawer` as
      a prop, which the studio alone gives; `OnlineMatch` takes a `renderer` its page never
      gives. three.js ships the node materials and the new renderer in one file, so with it
      the renderer came down with the engine, to every player. The site's build reads
      `three/webgpu` and `three/tsl` from three.js's source instead
      (`config/vite/threeNodeSources.ts`), a module a class, which the bundler puts where each
      is used, and sends what that source shares with `three` to the one built core. The
      renderer is then a chunk of its own, 84.6 KB gzipped. `scripts/check-build.mts` fails a
      build whose page names that chunk or whose engine comes with it
      (`infra/builtChunks.ts`). The dev server and the tests keep three.js's built files, which
      share the core as shipped: one copy of it in both.
    - **It starts after it is made** (`init()`), and until then cannot draw nor say what it
      draws through: the stage's loop begins when it can, and `Game.drawnBy()` is `null` until
      then. Asked for WebGPU where the browser has none, it starts on its WebGL 2 backend
      without a word; `drawnBy` names what draws, and `fellBack` says it is not what was
      picked. **A start that fails, and a device lost later, reach the page**
      (`GameEvents.onFailure`): the loop stops, `GameView` and `OnlineMatch` dispose the game
      and show the words they show when the engine's code never came (`game.view.error`),
      with the editor's way back to today's renderer under them (`GameTools.failed`). So does
      **a frame that throws**: three.js's new loop asks for the next frame before it calls the
      game's (today's asks after, and so stops), and a draw that threw would throw again on
      every frame with nobody told, so `nodeDrawer` stops a frame at its first throw.
      **Disposal waits for its start** and takes the device or the context with it (there is
      no `forceContextLoss`); disposed twice in a row, as React's StrictMode does, it releases
      everything once.
    - **Every material is a node material there, and puts out light.** Fog is mixed into the
      light inside each material, and the tone curve and the screen's colours are laid on
      after, over the whole frame: three.js draws the frame into a target of half floats, four
      samples a pixel, then that target onto the canvas (one draw call and one triangle more
      a frame, three more through the scope). Today's renderer does it the other way round in
      each material: the curve, the screen's colours, then fog. The game's three node
      materials serve both from one source: `displayOf` says which way the renderer being
      built for puts colours out, and `drawn` gives the first on today's and fogged light on
      the new one. `soft` is added to the new renderer's library as its custom curve
      (`softToneMapping`, the nodes phase 2 wrote). Held on the ramp of colours on both
      backends: every curve within 1 of 255 of today's.
    - **What it makes for a draw it keeps only while something is drawn with it** (a
      material's shader as written from its nodes, the shader modules, the pipeline: one for
      each blending, depth setting, side and layout of vertices). So what today's renderer
      warms up by drawing once is held there by **stand-ins** (`engine/standIn.ts`): copies
      drawn once, 10 km under the level, and kept. A body that fades is given two, one solid
      and one see-through (`holdFades`); a solid's surfaces are made ready as cut pieces on
      every set of attributes a piece of it may hold (`createFragmentView`'s specks); the
      scope's scene, drawn once smaller than a pixel, holds the scope's (`engine/scope.ts`);
      and whatever comes into the scene hidden (a muzzle's flash, a health bar) is given one
      as it comes in (`Drawer.ahead`). With those, the run of the benchmark makes pipelines on
      one frame after its warm-up (step 2399, the first grenade's shell, where today's
      renderer links programs too), against six for today's.
    - **What three.js 0.187 does there that nothing here can change.** It writes a shader
      again, in JavaScript, for each set of attributes a material is drawn with (0.3 to 4 ms;
      no shader module or pipeline is made, so the trace shows nothing). It makes a shadow
      material anew for each textured material that comes in, and each time one changes (a
      fade's start and end): 0.6 to 0.8 ms on that frame, about 33 times in one player's run.
      `customDepthMaterial` is read by nothing: a body is drawn into the shadows as solid
      however it fades (`shadowAsSolid`), as today's draws it. It draws the shadows again for
      every camera unless the lights are told not to (`drawAgain` tells them, for the scope's
      lens). Both renderers call `onBeforeRender`, `onAfterRender`, `onBeforeShadow` and
      `onAfterShadow`, and filter a shadow's edge the same way (PCF).
    - **The picture is not the same**, on either backend, and was accepted as it is on
      2026-12-27: nothing a player sees. Fog mixed in light, before the curve, leaves what is far
      paler; see-through layers blended in light are lighter (a fading body, a shield) and the
      laser's beam loses its white core; edges are smoothed in light; a shadow's edge is
      speckled another way. The scope's lens shows what the frame outside shows, within half
      of 1 of 255. A look changed while a game runs is followed on both, to the pixel of a
      game started with it.

- **A new character is a new file** (`content/characters/<id>.json`, `CharacterDefinition` in
  `lib/content.ts`, `characterDefinitionSchema`): her `id` (what a loadout and the editor's
  draft name her by), `label`, `order`, model folder and clips, `tuning`, `hold` and `holds`,
  `arsenal`, `carries` (`{ weapons, drones, charges }`: how many weapons a pick of hers carries, 1 to her
  keys, how many drones fly with her, 0 to 12: her drones' slots, always all filled, and how many
  charges she may have planted at once), her own
  `loadout` (`{ weapons, drones }`: her weapons in key order, and her drones by their types' ids,
  one more than once, 12 at most; `readContent` refuses a type of drone there is not, naming her
  file, and `contentProblems` holds them to her slots as a pick), and `specials` (none yet: the
  schema and `contentProblems` refuse one). Alice and Moltar each carry 2 drones, and their own
  loadouts fly two Sentinels (since phase 4 of the drone plan; four flew before, a setting's). `Content.characters` is every file of the folder sorted by
  `order`; the first is the one played when no loadout names one (`defaultCharacter`), the one
  the game server and online matches play, and the one the loadout screen opens on until a
  player picks another (`startingCharacter`; the characters' picker is on the screen from two
  characters: [docs/loadout.md](../loadout.md)). Two ship: Alice, the first (`player.json`: her
  id stays `player`, the picks kept in browsers and the drafts are keyed by it), and Moltar, the
  second (`moltar.json`: the soldier's body made playable, 125 health and nine tenths of her
  speed; Vlad until 2026-12-23, his id `vlad`: a pick or a draft kept under that id is no
  longer read, and he opens on his own), whom a player picks on the loadout screen at `/` (since
  phase 6 of the character system) and an admin in the workbench's Arena; online, every player
  plays Alice. `gameSetup`
  carries the character its loadout names
  (`GameSetup.character`), and the step reads her numbers from `tuning.characters.<id>`
  (`characterTuningOf`). Every check runs over every character. His portrait on the loadout
  screen (his whole body) is not content and his file does not name it: a file named by his id,
  `assets/portraits/<id>.webp`, made by the workbench's Portrait button (Alice's is
  `player.webp`); without one, his card shows his letter ([docs/loadout.md](../loadout.md)).
  `pnpm asset:add --kind character` gives every character drawn with that model folder its
  clips, or makes a new character from the first one's numbers. **Done when it held**: copying `player.json` to
  `zed.json` with a new `id`, `label` and `order` put a second character in the editor's picker
  (shown from two), her own tuning, her file for Save to project, and `gameSetup`, with no other
  file changed. **Done when it held** for Moltar: his file alone put him in the editor's picker
  (his sliders, his Reset, Save to project writing `characters/moltar.json` alone), in the
  Arena's Character field and in every check (`readContent`, `contentProblems`, the clips' and
  the weapon models' checks); the one code change was the speed rows' step, 0.5 to 0.1, for
  his 5.4 and 2.7 m/s. Played in the Arena, he walked at 2.7 m/s and ran at 5.4, his four
  weapons in his hands (the rocket launcher on his shoulder), the HUD at "of 125", and came
  back with 125 after going down; Alice's game replayed step for step as before.

- **A new character property**, file by file, as `health` was added:
  1. **The interface**: `CharacterTuning` (`lib/character.ts`) gains it, saying what it is and
     in what unit.
  2. **Every character's file**: `content/characters/*.json` gains it in `tuning`. A
     character's `tuning` is checked against the rows (`characterDefinitionSchema`), so a file
     without it stops the game, naming the file. A shipped character gets the number the game
     had, so nothing plays differently, and a sentence in her `notes`.
  3. **The row**: `TUNING_FIELDS.characters` (`lib/tuning.ts`): key, label, hint, min, max,
     step, unit. Its place in the table is its place in the editor's Character section. Its
     label and hint are studio keys (`tuning.character.<key>.label` and `.hint`), written by the
     `i18n-text` skill (admin only).
  4. **Where the step reads it**: `characterTuningOf(setup)`, the played character's settings
     as tuned now (her file's where the tuning has none), handed to the rule as an argument
     (`stepVitals(vitals, { dt, maxHealth })`): `lib/` names no content. If the state keeps
     something that hangs on it (her health on her max), `retuneGame` moves it when it changes;
     it is told who is played, so another character's change moves nothing.
  5. **What reads it outside the step**: `characterTuningOf` is in `lib/character.ts`, with
     type imports only, so a component reads it without loading the rules: the HUD's max
     (`GameView`, from its `tuning` and its loadout's character; the workbench's Arena, from
     her file, as it plays her). What a retune changes in the game reaches React as a `Game`
     event (`onHealthRetuned`).
  6. **The fixtures**: `TEST_TUNING.characters['test-player']` gains it at the number the game
     has, and keeps it: rule tests read it there, and a test of another value tunes its own.
  7. **The saved-draft test** (`infra/tuning.schema.test.ts`): a draft saved before the row
     existed reads it from her file (drafts are read setting by setting, `readCharacters`), in
     the `characters` form and in the older `character` one.

  **A tuning row, or a field of the definition?** A row is a number the editor changes while
  the game runs (her speed, her health): every character has every row, the step reads it
  where it is used, and a change applies at once. A field of the definition (`label`, `model`,
  `arsenal`, `carries`, `specials`) is what the character is, not how she is tuned: no slider,
  changed in her file, checked by the schema and `contentProblems`, and read as the game is set
  up (`gameSetup`, the views), not each step. **Done when it held**: her file's `health` at 125,
  with no other change, put her editor slider at 125 and the HUD at "of 125", and left her up
  after a hit of 100 in `stepGame`.

- **Levels** (`content/levels/<id>.json`, `LevelDefinition` in `lib/content.ts`,
  `levelDefinitionSchema`): a level is a file named for its `id`, with a `name` and `notes`,
  and what the rules play on (`Level`): `halfExtent` (the floor, from the middle to each edge),
  `spawn`, `blocks` (`{ kind, min, max, color, prop? }`), `enemies` (`{ patrol: [points] }`: an
  enemy on each, appearing at its first point); then `enemyTypes` (`"all"`, or the ids of the
  types it spawns) and `decor` (`{ prop, min, max }`). Three ship: `yard` (the game's,
  `GAME_LEVEL`: the level that was code, written out once and held to it by a test),
  `courtyard` (a ring of walls round a plaza, runners only) and `arena` (the workbench's,
  `ARENA_LEVEL`: the small level the workbench's arena was in code, six patrols all starting
  in front of the spawn so a fight is watched from the start, with pillars added for the
  hiding check).
  - **Asked for by id**: `createGame(container, { level })` and `GameView`'s `level` (the yard
    by default). `levelOf` finds it, or throws naming the levels there are. The roster is made
    of the types it spawns (`levelEnemies`; one that names none there are spawns them all).
  - **A block's `kind`** (`BlockKind`: wall, pillar, barricade, block) is what the checks take
    it for: a wall and a pillar hide, a barricade is shot over, a block is anything else. Cover
    takes `COVER`'s height and colour.
  - **Every level passes `validateLevel`** (`lib/levelChecks.ts`; `infra/levels.test.ts` runs it
    on every file). Six checks (`LevelCheck`), each tested on a level built to break it
    (`levelChecks.test.ts`, from `TEST_LEVEL`): `patrol` (no leg runs into a block, no point off
    the floor), `start` (enemies start clear of the player), `cover` (walls and pillars stand on
    the floor and hide a body, barricades are low enough to shoot over), `hiding` (nowhere
    further from something to hide behind than `ENEMY.farRange`, half the floor within 4, nine
    places in ten within 7: `HIDING`), `reach` (the whole floor walkable from the spawn), `room`
    (two blocks touch or leave a gap an enemy passes, and so does a block and the edge). Each
    `LevelProblem` says which blocks, patrols and places it is about, by their place in the
    file, so an editor marks it. Its messages are English, like the content checks'. It takes a
    few milliseconds (6.6 ms on the yard).
  - **A level that is a file is played as the code was**: `levels.test.ts` holds the yard to the
    level as code (`YARD_AS_CODE`, frozen in the test) and replays a fight on both, and on the
    yard with a prop on every block, step for step.
- **Props** (`content/props/<id>.json`, `assets/props/<model>.glb`, `lib/propFit.ts`,
  `engine/props.ts`; how to bring one in: `assets/props/README.md`): **a model is a skin on a
  box**. A block that names a `prop` is drawn as its model fitted to the block's box; the box is
  still what collides, hides, stops shots, the laser's beam and the camera. So a prop changes
  no fight (a test replays one with and without), and the laser does not cut props (it cuts
  enemies and pieces only).
  - **Fitted three ways** (`PropFit`, `propPlacements`, pure, tested on boxes made by hand):
    `stretch` (each axis to the box), `contain` (evenly, standing in the middle), `tile` (copies
    of a segment along the long side, each about its own proportions). Each turns the model a
    quarter when that lays its longer side along the box's; none leaves the box.
  - **Drawn instanced** (`createWorld`, `engine/world.ts`): a prop's model is loaded once
    (`loadPropShape`, from the store), its meshes merged into one part where they can be
    (`propShape`), and every box sharing it is one copy of one `InstancedMesh` a part
    (`createPropMeshes`): thirty walls, one draw call (a test counts them). Until the model is in, and without one or when it fails to load
    (a warning), the block is drawn as its coloured box.
  - **Decor** is a prop in no block (a level's `decor`): drawn, collided with by nothing, and
    kept lower than a barricade (`contentProblems`), so nothing that looks like cover lets shots
    through.
  - **Brought in** with `pnpm asset:add <file> --as <id> --kind prop [--fit …]` (stretch unless
    told): checked as a prop (`checkModel`: no rig, clips or closed mesh needed; size and
    triangles against `BUDGETS`; a hard-edged mesh's split corners are not taken for one never
    welded), shrunk with textures at 1,024 px, written to `assets/props/<id>.glb` with its
    manifest entry and `content/props/<id>.json`. Then a block names it, in the file or the
    workbench's Level tab.
  - **The wall** (`wall`, fit `tile`, on the yard's 15 walls) is made from a photo, not Meshy:
    `node scripts/make-wall.mts` takes a photo of a worn concrete slab
    (`assets-raw/worn-concrete.png`, not in git), straightens the slab's front (its corners are
    `FRONT`) into a colour, works out a normal map from its shading, and puts both on a box
    (`lib/photoBox.ts`, pure and tested; `infra/photoBox.ts` reads the photo and writes the
    .glb). The game draws 12 triangles and one material a copy; the file is 0.35 MB. One
    segment is one slab, 5.2 m long: one on each of the yard's walls, one more every 5.2 m on
    a longer one. Change it by the script's numbers, run it, and bring it in again
    (`assets/props/README.md` has the two commands). It was first made in Blender, by a Python
    script that gave the same file; nothing in it needed Blender, so it is TypeScript like
    every script. **Done when it held**: the yard's walls
    drawn as worn slabs, one a wall, the file fetched once, and the fights on the yard step for
    step as before (`infra/levels.test.ts`).

- **Surfaces** (`content/surfaces/<id>.json`, `content/dress/<level>.json`,
  `assets/surfaces/<model>.glb`, `lib/surface.ts`, `infra/surfaces.ts`,
  `infra/surfaces.schema.ts`, `engine/surfaces.ts`; how to bring one in:
  `assets/surfaces/README.md`; phase 7 of the rendering plan): **what the floor and the plain
  blocks are drawn with**. A surface is a set of maps that tile (a colour and a normal map, one
  material on a square in a `.glb`), repeated every `tile` metres whatever it covers. A level's
  **dress** names a surface for its floor and one for each kind of its blocks (`wall`,
  `pillar`, `barricade`, `block`), or `null` for plain. Only a look: the level's boxes are
  still what collides and hides, and a block that names a prop keeps its model.
  **None ships yet.** Neither folder of definitions holds a file, `assets-raw/` holds no
  picture of a floor or a block, and every level is drawn as it was, mesh for mesh. The whole
  path was proven on the wall's picture, on the yard, in a copy of the tree (the workbench's
  "Phase 7 held against it").
  - **Neither is in `Content`**, as the look of the picture is not. `infra/surfaces.ts` reads
    the two folders (`DRESSING`), `createGame` takes it (`CreateGameParams.dressing`: what
    ships unless given) and hands the level's dress to `createWorld` (`worn`). No rule reads
    it, so dressing a level moves no `contentVersion`, no content hash and no rules hash,
    restarts no match and redeploys no game server (its bundle holds every level's file whole
    and none of these). The online view draws no level, and so no surface.
  - **Its check is `dressProblems`** (`lib/surface.ts`), as `contentProblems` is the
    content's, and with the same three users: the tests run it and both schemas on what ships
    (`infra/surfaces.test.ts`), the workbench's Level tab lists what it says, and what a script
    or the editor writes goes through the schemas (`pnpm asset:add`, `contentWrite.ts`). Two
    surfaces share no id and an id is a file's name; a repeat covers some ground; a level has
    one dress, for a level there is, naming surfaces there are. A surface whose maps are not in
    `assets/surfaces/` is no problem: what wears it is drawn plain.
  - **They tile by the metre, and no shader of ours does it.** The material is three.js's own,
    read from the file (`loadSurface`) with its maps set to repeat. Where each corner of a mesh
    is on the maps is worked out as the mesh is made, from where the corner is in the world
    (`mapPlace`: metres over `tile`; a wall's maps stand upright, the floor's and a top's lie
    as a map of the level is read). So a repeat is the same size on a pillar and on a wall of
    30 m, and runs on unbroken from one block to the next in its plane.
  - **A draw a surface.** The blocks that wear one surface are one mesh (`dressedBlocks`: the
    boxes `blocksMesh` draws, corner for corner), the floor one more (`dressedFloor`), and the
    blocks left plain stay in `blocksMesh`'s one. Until a surface's maps are in, and for good
    where its file is missing or does not load (a warning), what wears it is drawn plain. **A
    dressed floor has no grid of lines**: its maps say how far and how fast. On the yard with
    everything in one surface a frame is one draw fewer on Low and Medium and two fewer on
    High (the grid's), and the blocks' draw is the plain blocks' with another material; each
    surface more is one draw more, and one into the sun's shadow map.
  - **A tint is the surface's** (`tinted`): a block that wears a tinted surface keeps its own
    colour, multiplied into the colour map (a colour a corner); untinted, the maps show as
    they are. The floor has no colour of its own and is never tinted.
  - **Its maps are a file like a model's.** `assets/surfaces/<model>.glb` is in the manifest
    as a `prop` and held to a prop's budgets (0.5 MB, maps of 1,024 px, 18 MB on the card). It
    is fetched through the store, its maps held on the card once a game (`shareMaps`) and
    counted with the level's models (`gameModels`, `ModelUsers.worn`). Its colours are sRGB
    and its normals linear, as glTF has them; both are WebP as every shrunk model's are, with
    mipmaps made as they go up and sharpened at a slant (`sharpenTextures`). On the proof's
    normal map WebP moved a normal 1.8° on average and 3.8° at the 95th pixel in a hundred
    from the PNG's.
  - **Every tier draws a surface alike**: the same material and maps on Low, Medium and High,
    lit by the tier's lights and shadows. Its programs are made at load with the level's.
    three.js's new renderer draws it by the same path (a standard material, no node of ours).
  - **Made from a photo** (`scripts/make-surface.mts`, `lib/photoTile.ts`, pure and tested,
    `infra/photoTile.ts`): the largest square in the middle of a photo, its far edges laid
    over its near ones so they meet, its light evened out, and a normal map worked out from
    its fine shading as the wall's is. A flat face seen at an angle is straightened first
    (`--corners`, `--aspect`); a picture that already repeats is left as it is
    (`--seamless`). Then `pnpm asset:add <file> --as <id> --kind surface --tile <metres>`
    checks it (`checkModel` as a prop, `checkSurface`: a surface with no map is none), shrinks
    it and writes its file, its manifest entry and `content/surfaces/<id>.json`. Any `.glb`
    whose first material has a colour map comes in the same way. A level then wears it in the
    workbench's Level tab ([docs/workbench.md](../workbench.md)), or in its dress's file.
    What a picture must be to tile is in `assets/surfaces/README.md`.

- **Tuning** (`lib/tuning.ts`): what the editor can change while the game runs, the characters'
  `CharacterTunings` (`lib/character.ts`): one `CharacterTuning` per character, at
  `tuning.characters.<id>`, all with the same rows (`TUNING_FIELDS.characters`; `stepPlayer`
  takes the played one's `speed`, `stepVitals` her `health`), the drones' `DroneTunings`
  (`lib/drones.ts`): one `DroneTuning` per type of drone, at `tuning.drones.<id>`, all with the
  same rows (`TUNING_FIELDS.drones`: how fast and how far out it laps, its range, how much it
  repairs a second and from how far, `repairRate` and `repairRange`, how far from it it stops what
  is fired at her, `interceptRange`, and each interceptor's ammo and the seconds one takes to
  come back, `bulletAmmo`, `bulletRecharge`, `projectileAmmo` and `projectileRecharge`; every type has every row,
  the editor showing a type those its capabilities read, `settingsReadBy`; how often it fires is
  its weapon's rate, below), the squad's `SquadTuning` at `tuning.squad` (`volleyGap`:
  `TUNING_FIELDS.squad`, whose row keeps its `tuning.drones.…` text; how many fly is her
  loadout's, not a setting, since phase 4 of the drone plan), and
  the enemies' `EnemyTunings` (`lib/enemies.ts`): one `EnemyTuning` per type, at
  `tuning.enemies.<type>`, all with the same rows (`TUNING_FIELDS.enemies`): how often it
  spawns, `share`, its aim ahead of a moving player, `aimLead`, how it fires its weapon (the
  rounds of a burst, `burst`, how far off its aim each goes, `spread`, and the share of the
  weapon's damage each takes off her, `damageShare`), and its model's look:
  `height`, `runFrom`, strides, `turn`. The schema builds each type's from those rows, so a new
  type needs nothing here. The weapons' `WeaponTunings` likewise: one `WeaponTuning` per
  weapon, at `tuning.weapons.<id>` (`TUNING_FIELDS.weapons`: its shots' `speed` and
  `damage`), how fast each fires, `tuning.fires.<id>` (`TUNING_FIELDS.fires`: its rate in shots
  a minute, every weapon has one), and the launchers' `LauncherTunings`: one per weapon with a `launcher`,
  at `tuning.launchers.<id>` (`TUNING_FIELDS.launchers`: range, blast radius, blast
  damage, damage at the edge, blast push, knockback). So are the weapons with a `magazine`
  (`tuning.magazines.<id>`: rounds, reload; its spare rounds, `reserve`, are its file's alone),
  a `hitscan` (`tuning.hitscans.<id>`: range; her assault rifle), a `heat` (`tuning.heats.<id>`: beam time, cooling time; her laser), a `recoil`
  (`tuning.recoils.<id>`: kick, climb,
  view, settle), a `handling` (`tuning.handlings.<id>`: spread, bloom, maxBloom, moving,
  jumping, vertical, horizontal, recovery; her assault rifle), an `aim` (`tuning.aims.<id>`:
  speed; her weapons), a `switch` (`tuning.switches.<id>`: equip, unequip, in times a second;
  her weapons), a `scope` (`tuning.scopes.<id>`: zoom, time; the PTR41 and her assault rifle),
  a `salvo` (`tuning.salvos.<id>`: nearest, furthest, charge time, radius, count,
  interval), a `throw` (`tuning.throws.<id>`: loft), a `plant`
  (`tuning.plants.<id>`, `PLANT_SETTINGS`: reach, place, arm, and the blast's rows; `expires` is its
  file's alone), `shrapnel` (`tuning.shrapnels.<id>`: count,
  damage, range), a blast with a shape of its own (`tuning.blasts.<id>`: its inner radius, and
  its `falloff`, a word, which is picked and has no row; only a file with both) and a `grenade`
  (`tuning.grenades.<id>`, `GRENADE_SETTINGS`: fuse,
  restitution, and the blast's rows as a launcher's), each group with its rows in
  `TUNING_FIELDS` (`WEAPON_GROUPS` lists them), read setting by setting like the rest: a draft
  saved before a group was there reads its defaults. **Their defaults are content**: each
  definition's `tuning`
  (`characters/*.json`, `drones/*.json`, `squad.json`, `enemies/*.json`, `weapons/*.json`),
  gathered into `DEFAULT_TUNING` by
  `infra/content.ts` (`defaultTuning`). Those values live **only** there, not in
  `DRONE`/`ENEMY`, which keep what stays fixed. The step functions read them from what they
  are given (`stepDrones(drones, { …, kinds, squad })`, `EnemyWorld.roster`), so a change applies on
  the next step. Saved while there was one character (one group, `character`), they are read as
  the first character's, and one saved since under her id wins. Saved before there were types
  of drone (one group, `drones`, with `count` and `volleyGap` in it), the drones' settings are
  read as the first type's and its `volleyGap` as the squad's, and a `squad` saved since wins.
  How many drones flew (`count`, in that group or in `squad`), saved before her loadout said it,
  is read as nothing: no error, no setting (`FORMER_DRONE_KEYS` still tells such a group by it). Saved
  before drones carried weapons (a type's `fireInterval`, seconds between its shots, flat as the
  first type's in a draft from before types), it is read as the rate of the weapon that type
  carries, 60 over it to the nearest (2.4 reads 25, 2.7 reads 22; `savedDroneRate`): of two
  types sharing one weapon the first in order that has one wins, and the weapon's own saved
  `fires.<id>.rate` wins over both. Saved
  before there were types
  (one type's settings right in `enemies`), they are read as the first type's
  (`parseSavedTuning`); what an enemy's bolt did, saved before weapons were content (a type's
  `boltSpeed` and `boltDamage`), is read by nothing since 2026-12-24: it tuned the single-shot
  rifle that type carried, which is gone, and the assault rifle it carries now is hers too. So
  are a draft's settings for those two rifles (the weapons there are, are read). A draft saved
  before the enemies fired bursts takes their files' `burst`, `spread` and `damageShare`. Saved
  while an enemy's health was in hits (a type's
  `maxHealth`), it is read in points, 25 to a hit, and a weapon no enemy carried then keeps its
  file's `damage` (see Weapons' damage resolver).
  - **To make a value tunable**: move it into the tuning interface and every definition's
    `tuning` (the schema refuses one without it), read it from
    the tuning where it is used, and add a row to `TUNING_FIELDS` (label, hint, min, max, step,
    unit). The sliders and the zod schema (`infra/tuning.schema.ts`) are both built from that
    table, and a test checks every setting has a row with its default in range.
  - Prefer state that stays right when the tuning changes under it: a drone keeps `sinceShot`
    (not a cooldown), so its weapon's new fire rate applies at once; `retuneEnemies` shifts the health of
    enemies of that type already up when its Health changes (never under a point), and
    `retuneVitals` hers when her character's does (the same way; down, she comes back with the
    new one); bolt and
    drone shot lifetimes are
    derived from their weapon's speed and their range (`boltLifetime`, `droneShotLifetime`).
  - **Drone count**: how many fly is her loadout's (`Loadout.drones`, as many as it names), not
    a setting. There are four routes; drone `id` flies `routeOf(id)`, and drones sharing a
    route are spread evenly round it (`resizeDrones`, which also adds new ones over the player's
    head, and gives a drone kept in its lane the type its lane now has: the arena's switch,
    through `resquadGame`). A test checks that up to 12 never touch.

# Models: the character's and the enemies'

Moved word for word from [CLAUDE.md](../../CLAUDE.md), which keeps the rules most tasks need.

- **The character's model** (`engine/character.ts`, files in `assets/characters/`): the player
  is drawn with `player/model.glb` when there is one (a rigged model, as Meshy.ai exports it),
  and as the capsule while it loads, without one, or if it fails to load (reported in the
  console).
  - **A folder a character**: `<name>/model.glb` is the rigged mesh (with clips in it or
    none), and `<name>/animations/<file>.glb` are its animations in files of their own, one
    clip each. **The file's name says what its clip plays** (`CLIP_FILES`, `clipFileUse` in
    `lib/character.ts`): a part (`idle`, `walk`, `run`, `back`, `jump`, `death`), or a part on
    the ground with the weapon up (`aim-idle`, `aim-walk`, `aim-run`, `aim-back`). Any other
    name is not played, and never fetched by the game: only the editor's preview loads it.
  - **Found, not imported**: `infra/characterModels.ts` globs those two patterns and finds
    each character by its folder (`findCharacterModel(files, 'player')` → a `CharacterModel`:
    `url`, and `animations`, file name → url), so the game builds and runs with no model, and
    anyone without the file plays as the capsule. Which folder is whose is each definition's
    `model` (`characterModel(name)`, `enemyModelsOf(definitions)`). `createGame` takes
    `playerModel` (default: the played character's) and `enemyModels` (defaults: those its
    `content` names), so a test page can pass its own; the editor's sidebar takes
    `characterModels`, each character's by its id.
  - **Loaded together** (`loadModel(model, { store })`): the model and the animation files the
    game plays, at once; from an animation's file only the first clip is kept, called by the
    file's name, and any mesh in it is thrown away. A file that fails to load, or has no
    animation, is reported and done without: the model still shows.
    `loadModel(model, { store, everything: true })` (the preview) loads every file, whatever
    its name. The result's `release()` lets go of its files in the store.
  - **One store for the page's files** (`infra/assetStore.ts`, `createAssetStore`): `GameView`
    makes one and gives it to the game (`CreateGameParams.assets`) and the editor's previews,
    so **each file is fetched once**, however many ask: opening a preview fetches nothing the
    game has. Its bytes are kept while anyone holds them (`hold`, `release`); a fetch that ends
    after `dispose()` is let go of at once; a failed one is tried again at the next ask. Each
    user parses its own copy (the game closes the hands in its geometry, the preview keeps them
    open), and a game's copies of one file draw with the same maps (below). It says how far
    along it is (`progress`, against the manifest's sizes), which
    `GameEvents.onLoading` takes to the `LoadingBar` (through a `createLatest` store, like the
    HUD). The game is playable meanwhile: stand-ins are drawn until each model is in.
  - **Only the models the roster needs are fetched**: the player's, and one for each type that
    can spawn (`spawningTypes`: a share above 0), asked for at the start and on every
    `setTuning` (`EnemyView.want`). Any other type's is fetched the first time one is drawn.
  - **Shrunk without looking different** (`shrinkModel`, `infra/assetShrink.ts`, with
    gltf-transform and sharp, dev dependencies): the data nothing uses dropped (Meshy's files
    carry up to 1 MB of it), a mesh that never was welded, the mesh quantized (below),
    textures WebP at 2K at most, a suit's lights made a mask (below). Every clip stays (the
    preview plays them; the unplayed ones cost a few kB). A file already done is given back as
    it is.
  - **Quantized, then put back on load** (`lib/quantization.ts`, `engine/dequantize.ts`): the
    mesh is stored in 16-bit integers (about 300 kB less a model). gltf-transform folds the way
    back into the skin's inverse bind matrices, so it would still draw right, but its numbers
    would no longer be metres, and the game works on them (the hands are closed in its
    geometry, the pose is worked out on the CPU to be cut, the slicer cuts it). So shrinking
    writes the way back in the mesh's extras (`Quantization`: offset and scale), and
    `loadModel` puts the points and the bone inverses back as they were (`dequantize`):
    everything after sees the file as it was, to 0.013 mm. `dequantize.test.ts` quantizes a
    skinned box, loads it with three's GLTFLoader, and checks the points, the skeleton and the
    pieces of a cut against the box never quantized. A model quantized by another tool has no
    record, and `checkModel` stops it.
  - **Meshy puts the whole character in every animation it downloads** (about 15 MB), so
    `pnpm characters` (`scripts/pack-characters.mts`) rewrites each file in `animations/` down
    to its clip (tens of kB) and shrinks each `model.glb` (above); a file already done is left
    alone. `infra/characterModels.test.ts` reads the files on disk and fails on an animation
    that still has a mesh or an image in it.
  - **A new model is one command** (`pnpm asset:add <download.glb> --as <id> --kind <kind>`,
    `scripts/add-asset.mts`, the kind `enemy`, `player`, `prop`, `weapon` or `surface`; a prop:
    see Props, a weapon: Weapons, a surface: Surfaces). It reads the download and says what is in it
    (`inspectModel`), checks it (`checkModel`, `lib/assetChecks.ts`: an error stops, a warning
    is printed, a note says what the game will do about it), works out which clip plays what
    (`mapClips`; `--clip walk=Walking` overrides a guess), shrinks it, checks the result again
    and the total against the budget, then writes: the download as it came to `assets-raw/<id>.glb`
    (ignored by git), `assets/characters/<id>/model.glb`, its manifest entry (`--source`,
    `--licence`), and the definition (`intakeDefinitions`, `infra/assetIntake.ts`): the player's
    `model` and `clips`, every type of enemy using that model's `clips`, or a new type in
    `content/enemies/<id>.json`, the first type's numbers to start from, to tune in the editor.
    `--dry` does it all and writes nothing; a model already there is replaced only with
    `--replace`. Done when it held: a Meshy download brought in as `brute` played in the game
    after this one command, its fetch was the only one besides the player's, and opening its
    preview fetched nothing.
  - **The manifest** (`assets/manifest.json`, `infra/assetManifest.ts`): one entry a character,
    prop or weapon file, its kind, bytes, triangles, texture side and clips (read from the file), and where it
    came from (`source`, `licence`: kept when the file is read again). The loading bar counts
    on its sizes. A model's entry also keeps its `inspection` (what `inspectModel` read: bones,
    clips and how far they travel, open edges, textures…), so the checks (`checkModel`, pure)
    run in the browser too: the workbench's Assets tab runs them with the definitions' clips as
    they are now. `inspectModel` needs Node and the file; the manifest carries what it found. `pnpm characters` and `pnpm asset:add` write it (`refreshManifest`), never a
    hand; `infra/assetManifest.test.ts` fails when it no longer says what the files are
    (`manifestProblems`: its inspection included), when a shipped model fails `checkModel`, and when a definition names
    a clip its model does not have (`clipProblems`). Every `licence` is `null` so far: fill
    them in.
  - **A clip from another export of the same character is fitted, never copied**
    (`node scripts/take-animation.mts <from.glb> <animation> <character> <file>`; with only the
    file, it lists its animations). Meshy rigs every export a little differently (the player's
    two: joints 2 to 5 cm apart, bones up to 13° apart), and a clip carries its skeleton's bone
    lengths: copied, it squeezes the body and turns hands and feet. The script writes
    `<character>/animations/<file>.glb` as Meshy itself fits one motion to two skeletons: every
    bone turns as much as it did from rest, the hips travel as far, and each foot (found by
    name) is put back where it was, the leg bent to reach. `player/animations/death.glb` is the
    earlier player model's `Dead`, made that way (that model is at
    `07f95f2:src/modules/game/assets/characters/player.glb`).
  - **A model that rests in another pose is fitted as Meshy fitted a clip both have**
    (`--like Walking,Running`). Alice's model of 2026-12-30 (18,000 triangles, 52 bones with
    her fingers) came from Meshy with `Walking` and `Running` only, resting her arms down in an
    A where the model before rested them out in a T. Fitted as above, her hands came out 37 to
    41 cm from where Meshy puts them. With `--like`, each bone's turn is the old one's times a
    turn learnt from the clips both files have; `--own-stride` leaves a moving clip's feet
    where the new legs take them, `--fingers` holds the bones the clip does not move as they
    are in the model's own clips, and `--into` writes the clip into the download, so
    `pnpm asset:add` brings it in with today's clips under today's names and her definition,
    and both hashes, stay as they were. Her `Idle_11`, `Regular_Jump`, `Run_and_Shoot` and
    `Walk_Backward_While_Shooting_inplace` were fitted so from the model before, and her
    death from the first model's `Dead`. Without the new options the script writes what it
    always did, to the byte. How: `assets/characters/README.md`'s "An animation from another
    file". **With no clip in common, `--by-pose`** (2026-12-31, for `throw.glb`): the arms are
    first turned to the way the other file's rest, then fitted as the first way does. Her hands
    then follow the original's within the difference in their arms' lengths. Her strides were set to the new legs after it: 1.5 and 3 where they were 1.4 and
    2.8, since Meshy's walk and run carry the new model about 6% farther a loop (1.49 and 2.97
    measured; the sliders step by 0.1). Her walk backward's would be 1.24, so it stays 1.2.
    That, unlike the model, is content: it moved the content's hash and every level's version,
    so every level's bests start again (the owner's choice, 2026-12-30).
  - **Fitted on load** (`fitModel`): scaled to `CharacterTuning.height`, feet on the floor,
    centred over the collider, whatever units it came in; its meshes made ready to fade
    (`letFade`, below); skinned meshes never frustum-culled. The model only looks the part: the
    collider is still `PLAYER_SIZE`.
  - **A file's maps are on the graphics card once a game** (`shareMaps`,
    `engine/sharedMaps.ts`; phase 7 of the rendering plan). A copy of a model is parsed for
    every view that draws with it (each player's of a match, each type of enemy drawn with
    it), and each copy's pictures went up: eight players held each character's three maps of
    2,048 px eight times and more, 67 MB a time. Now the first copy's pictures are kept for
    the file, by the bytes the store hands every holder, and every later copy's textures are
    pointed at them, its own closed without being uploaded. three.js holds one texture on the
    card for every picture and way of sampling it, and lets go of it with the last texture
    that shows it, so each view still disposes of its own and nothing is let go of early.
    `loadModel`, `loadPropShape` and `loadSurface` call it once the copy's textures are set
    up. The store knows nothing of it (it is on every player's first page, and this is not).
    A second renderer (a preview in the workbench or the editor, a context of its own) holds
    the model's maps again while it is open: a context shares nothing with another. On
    three.js's new renderer every copy's maps go up as before.
  - **What a model costs on the card has a budget** (`modelVideoBytes`, `lib/videoMemory.ts`;
    `BUDGETS.video`, `BUDGETS.game`): its maps with their mipmaps at 4 bytes a pixel and its
    mesh at 48 bytes a vertex, read from the manifest's `inspection`, so the checks run in
    the browser too. A character may take 70 MB (each takes 67.6 to 67.9: three maps of 2,048 px), a
    prop, a weapon and a surface 18 MB, and the models of one game 384 MB together
    (`gameCosts`, `lib/gameModels.ts`: the heaviest level and character, each file once; the
    yard as Alice is 214 MB). `checkModel` makes a file over its line an error, at the intake
    and in the Assets tab; `infra/assetFacts.test.ts` fails over either line; `pnpm assets`
    prints each file's. See [docs/game/content.md](content.md)'s "What a game holds on the
    graphics card is counted".
  - **A suit's lights are a mask in the file, and a glow where a bloom is**
    (`engine/suitLights.ts`; phase 8 of the rendering plan). A model says where its lights
    are with glTF's emissive map (`emissiveTexture`), and what colour they are in its colour
    map, where they are painted as they always were. No shipped model has one yet: the path
    was proven on a copy of the runner, its painted strips keyed into a mask, that never
    shipped.
    - **The intake makes the map a mask** (`maskLights`, `LIGHTS` in `infra/assetShrink.ts`):
      grey, each pixel as bright as its brightest colour, 512 px a side at most, written
      without loss (flat black and white is a few kB that way: the runner's copy grew by
      1,336 bytes). An emissive map that is
      also the file's colour map is copied first, so the colours stay. At 512 px it is 1.4 MB
      on the card: three maps of 2,048 px and it leave a character's mesh 1.49 MB of its
      70 MB, enough for an enemy's 15,000 triangles, and for her 30,000 on 27,355 vertices or
      fewer. A fourth map of 2,048 px, or a mask of 1,024 px, does not fit.
    - **It cannot stay the emissive map.** three.js multiplies a material's emissive colour by
      that map, and the emissive colour is the flashes' (her body red as she is hurt, an
      enemy's white as it is hit): under a mask a flash would show on the lights alone. So
      `lightSuit` takes it off the material as the file is loaded (`loadModel`, once the
      file's maps are shared), and both flashes keep the whole body.
    - **Where a bloom spreads light** (`Drawer.glows`: the high tier on today's renderer,
      `PlayerLook.glows`, `CreateEnemyViewParams.glows`) the mask is the material's light map:
      the paint under it gives off `GLOW.lights` (8) times its own colour, less what of it is
      metal, past the screen's white, and the bloom spreads it. So a suit's lights are painted
      as what is not metal. **Everywhere else** (low, medium, three.js's new renderer, the
      online view, the editor's previews) they are paint: the mask is on no material and
      never goes up to the card, and the body is drawn by the program it always was.
    - **A lit body's programs are its own, made as its model comes in and kept**
      (`isLit`; `keepFades`, `engine/fade.ts`; `keepLooks`, `engine/standIn.ts`). three.js
      lets go of a program with the last material drawn with it. Every other body is drawn
      with the same three (solid, and its back and front as it fades), so one is always there
      to keep them; a lit runner's went with the last runner, and were made again in the
      middle of the fight as the next came in (on the runner's copy, three programs at step
      2744 of the benchmark until this was built). The enemies' view gives a lit model two
      stand-ins, drawn once out of
      sight as the model loads, and lets go of them with the game. A player's lit body
      keeps its own: it is there all game.
    - **A body cut apart has its lights out** (`lightsOut` on the enemies' `wrecks`): its
      pieces are drawn with the node material they always were.
  - **What a model's triangles cost was measured, and none were added** (phase 8 of the
    rendering plan; [docs/workbench.md](../workbench.md)'s "Phase 8 held against it"). An
    enemy's are paid at every cut: with both enemies at 15,000 the cut that kills, the longest
    frame there is, was 52 to 59 ms of the 50 the benchmark allows in sixteen runs of sixteen,
    so an enemy stays at 10,000. Hers are paid by the card, 0.013 ms a frame for each 1,000 of
    each player drawn on the medium and high tiers: one player's game takes 30,000, the
    benchmark's eight miss the GPU's line on the medium tier at that count, and about 15,000
    is what her head, hands and shoulders ask for. `assets/characters/README.md` says what to ask Meshy for.
  - **Its textures are filtered at a slant** (`sharpenTextures`, `engine/textures.ts`, as a
    model or a prop is loaded: `ANISOTROPY`, 8, which three.js holds to what the card can do):
    a wall seen along its face keeps its grain where it blurred. Phase 1 of the rendering plan;
    of a frame's pixels 4 to 17% changed by it, by 8 of 255 at most on all but 0.2% of them, all
    on the textured props and bodies.
  - **A solid body is drawn as a solid** (`engine/fade.ts`: `letFade` as a body is made,
    `showOpacity` at each change of its opacity; the characters, the stand-in capsule, the
    robots, the weapons and the drones all go through it). Until phase 1 of the rendering plan
    every body's materials were `transparent` from the start, so that a fade never changed a
    program: a body stood in the see-through pass all its life, sorted with the particles and
    drawn after everything solid, and three.js drew a material both see-through and
    double-sided (the models', as exported) in two passes, its back faces then its front. Now a
    material is see-through only while it is faded (`opacity` under 1) or is glass as it came;
    at 1 it is opaque, writes depth and is drawn once, with what is solid.
    - **Its first frame is still drawn see-through** (`letFade` sets the mesh's
      `onAfterRender`, once): the programs a fade needs are made while the body comes in, not
      at its first fade in the middle of a fight. From its second frame it is solid. A copy (an
      enemy's `cloneBody`, a robot, a weapon) waits for its own first frame.
    - **The program is asked for again at each change** (`needsUpdate`, once, not a frame):
      whether a material is opaque is a part of its program.
    - **What it changed** (the benchmark of `docs/workbench.md`, seed 7): with eight players a
      frame draws 7 fewer draw calls and 70,000 fewer triangles, twice that through a scope
      (236 calls and 473,000 triangles a frame on average, from 245 and 555,000). Each of the
      seven others' bodies was never faded, so nothing ever told it it was solid
      (`setCharacterOpacity` was the one way), and it was drawn in two passes all its life.
      Alone, four frames of 3,628 lose a draw call: an enemy coming in while she looks through
      a scope is drawn see-through once, in the lens, not once more in the frame. So the
      benchmark's fingerprints moved: `32561599` to `5931ab03` alone, `98593899` to `999a4de1`
      with eight.
    - **What is seen of it**: a beam or a glow passing just in front of a body is drawn over
      it, by depth, where the sort put it under: 50 pixels of 2 million where her laser leaves
      its muzzle, in the benchmark's frame of it. Nothing else: with the textures filtered as
      before, the five frames match the ones from before to the pixel but for those.
  - **Shadow casters of a kind share a depth material of their own** (`shadowDepthFor`,
    `engine/shadowDepth.ts`): a model's skinned meshes one (its copies share it, `cloneBody`,
    and it is released with the model, `disposeObject`), a prop's copies one (`world.ts`),
    the grenades' shells one. three.js draws every caster with one depth material of its own,
    and looks its program up again each time the pass goes from a plain mesh to a skinned or
    an instanced one: a dozen times a frame with characters and their weapons among a
    level's blocks. With these it is never. The shadows are the same to the pixel (five frames
    of a replayed fight compared).
  - **Which clip plays what** (`lib/character.ts`, pure): the parts are walk, run, back (walk
    backward), idle, jump, death and throw. Every clip is put in a slot (`ClipSlots`: a part, with the
    weapon down or up): the model's own clips by their names (`sortClips`: plainest name
    first, so in a Meshy "All Added" file of Running, Walking, Groovy_Walk, Hip_Hop_Dance_3…
    the walk is `Walking`; then looser ones), those in files of their own by the file's name
    (`slotClips`). **A definition's `clips` say it outright** (`ClipMap`: slot → the model's
    clip, `"walk": "Walking"`, `"aim-run": "Run_and_Shoot"`), written by `pnpm asset:add` from
    the names (`mapClips`) and changed by hand where it guessed wrong: with them, the names are
    not guessed at (`namedClips`), and a clip they leave out plays nothing. **A file wins over
    the model's clip for the same slot**, and `castClips` then gives each part its clip. A missing one is covered: the walk plays a missing run, the
    run a missing walk, and a missing back is the walk played backward (`reverseClip`).
  - **Clips that loop stay on the spot** (`inPlace` in `fitModel`, `stayInPlace` in
    `lib/character.ts`): the walk, run, walk backward and idle have whatever their hips travel
    from the first key to the last taken out evenly (a copy: clips are shared), so each ends
    where it began. Meshy's `Walk_Backward` walks a metre across the floor every loop, unlike its
    `Walking` and `Running`: played as it comes, she slid behind where the game has her and
    jumped back at each loop. The game moves a character, never a clip; the death clip is played
    once and keeps its fall.
  - **Walk, run, back up, stand or jump** is `gaitOf` (`lib/character.ts`, pure): on the ground
    `moving` is `back` when moving away from `facing` (S), else `run` from `runFrom`, else
    `walk`, each at `speed / its stride × its clip length` so the feet keep pace; stand while
    still or down; in the air, `air` (0 leaving the ground, 0.5 at the top, 1 back down) read from the
    vertical speed against `MOVEMENT.jumpSpeed`. The view eases the rate and blends the clips
    (`easeToward`): one ground clip at a time (idle, walk, run, back), under the jump, under the
    death. With no idle clip, standing is the walk held still; with no jump clip, the air holds
    the stride.
  - **Going down plays the death clip** once (`LoopOnce`, held at its end) until the respawn.
    `CharacterView.hasDeath()` tells the player's view (`engine/playerView.ts`) not to squash
    and fade the body as it does for a model without one (and the capsule).
  - **The jump clip follows the physics, not its own clock**: `jumpPhases` finds its takeoff
    and landing from the hips' height (after the crouch, back down to standing), `jumpTime`
    holds it between them as far through as `air` says (its crouch before takeoff is never
    shown: the physics jumps at once), then plays the landing; `jumpShows` keeps it up through
    the landing standing still, and lets the walk take over at once landing on the move.
    `fitModel` caps the clip's hips at standing height (a copy: clips are shared between
    games), since the physics does the lifting; its crouches stay. Animation runs in the
    render path on the frame time, so it stops while paused.
  - **Lifted by her drones, she stands on them** (`liftedAir`, `GAIT.liftAir`;
    `CharacterView.sync`'s `lifted`, true while any drone is `lifting`). A second jump finds
    the clip half way through, legs tucked up, away from the drones meant to be pushing them.
    So while they lift, the animator shows the jump near its start instead (from 0 as they
    take her to `liftAir` as she stops rising: legs down, soles on them), and remembers how
    far behind the real jump that is (`behind`). When they let go it catches up over `LET_GO`
    (0.12 s), so she folds into the jump as they peel away and nothing snaps.
  - `CharacterView.dispose()` releases the model, its textures and skeletons; a model that
    finishes loading after the game was disposed is released at once.
  - **Clips made with the weapon up play while it is** (`Casting.aimed`, `FittedModel.aimed`).
    A file says so with `aim-` (`aim-run.glb`), a clip of the model in its name, as a word of
    its own (shoot, shooting, aim, fire, gun, rifle: `Run_and_Shoot`). A part takes a plain
    clip when there is one (`Running` is the run) and the weapon one otherwise (her only walk
    backward is `Walk_Backward_While_Shooting_inplace`: it plays weapon up or not); where
    there are both, the weapon one is that part's `aimed` clip, kept on the spot like the rest. The animator plays
    it instead while `aiming` (`Animator.sync`): for the player while her weapon is up (firing,
    and `WEAPON.aimHold` after), for an enemy in a fight (`enemyStance` is `aimed`). The arms
    are still bent to the weapon after it: the clip gives the body its lean, not the muzzle
    its place.
  - **Playing the clips is `createAnimator(model, body)`**, apart from the view, so the enemies
    play theirs the same way (below).
  - **A throw is laid over the others** (`throw.glb`, Alice's and Moltar's; `createThrowClip`,
    `engine/throwClip.ts`; `stepThrowPose`, `lib/throwLook.ts`, pure). The mixer shares a body out
    by whole clips, and a throw takes only a part of one on the move, so it is laid on bone by
    bone after the mixer has played: everything above the hips, and the hips and legs only while
    she stands (`planted`), so thrown on the run her legs go on running. **It follows the trigger,
    not its own clock**: the grenade leaves the step the trigger is let go of, by the rules, so
    held she winds up (to `THROW_LOOK.wound`, 0.65 s into the clip) and waits there, and let go of
    she swings from 0.8 s, where her hand passes in front of her, to 1.5 s. A tap swings with no
    wind-up; one called off blends out. While it shows, her arms are the clip's
    (`ArmamentSyncParams.free`) and the grenade stays in her right hand. Drawing only: the arc and
    the grenade still leave from where the rules hold it, in front of her.
  - **A clip blended out is mixed no more** (`blendToward`, `lib/character.ts`). three.js
    works out every track of a clip that has any weight at all, and a weight eased alone only
    ever nears 0: each clip a character had played went on costing what the one showing does,
    for two minutes after it stopped showing (14 of the 36 clips updated a frame in a fight
    had a weight under a thousandth). A weight within `SETTLED` (a ten-thousandth) of where it
    is easing to is put there, so a clip is at 0, and skipped, about 1.4 s after it stops
    showing. Its time still runs, so it comes back in step. A ten-thousandth of a clip moves a
    hand a twentieth of a millimetre: on a faded body, a few hundred pixels change by 1 of 255.
- **The enemies' models** (`engine/enemies.ts`, `moltar/` for the soldier and the rocketeer,
  `enemy-type-2/` for the runner): `moltar/` draws Moltar too, the second character
  (`characters/moltar.json`), as the character's model above, with the soldier's clips and look.
  One per type, with the same rig, clip names and folder as the
  player's, each loaded once by `createEnemyView` and fitted by `fitModel`; each enemy gets its
  type's `cloneBody` (its own bones and materials, shared geometry and textures) and its own
  `createAnimator`. Robots
  (built from primitives, in their definition's `standIn` colours) stand in while a type's model loads
  and without one. An enemy that comes back as another type gets a new body (`EnemyMesh.type`),
  while it is popping in, so the swap never shows. The body it had is let go of whole, its
  skeletons included: each `cloneBody` skeleton is drawn from a bone texture of its own on the
  GPU, and until phase 6 of the grenade launcher's spec it stayed there (three minutes of a
  fight on the yard took the renderer's textures from 23 to 86; `enemies.test.ts` holds it).
  - Their gait comes from how far they moved in the last step (`step`): walk on patrol and
    strafing, run when chasing (from `EnemyTuning.runFrom`), the walk backward backing off.
    Off its feet (`offItsFeet`: a blast threw it) it is drawn in the jump's pose as it slides,
    not walking; a body a blast threw is drawn sliding between steps, as one up is.
  - The mood shows in a small spinning light over the head (`MARKER`), which swells and goes
    white on a wind-up like the robots' eye; it is hidden while down.
  - Down, the death clip plays and the body fades out over the last `FADE_OUT` seconds before
    the respawn (robots and a model without one squash and fade at once). Cut up, the body is
    hidden and its pieces keep the model's textures (`wrecks`: opaque copies of its
    materials, as the enemy's own fade and flash), with its suit's lights out (above).
  - What can be hit is still `ENEMY`'s box: `height` and `turn` only change the look.

# The characters' models

Each character has a folder here: **`player/`** is the main character, **`moltar/`** is Moltar (the
soldier's and the rocketeer's model, and the second character's, `content/characters/moltar.json`,
played only in the workbench's Arena for now; the folder was `enemy-type-1/` until December 2026) and
**`enemy-type-2/`** the runner's. Which folder is whose is said by the character's definition in
`content/` (its `model`): `content/enemies/soldier.json` names `moltar`, so a new type of enemy can
reuse a folder or name a new one.

```
characters/
  player/
    model.glb        the rigged model (it may have animations in it too)
    animations/
      idle.glb       one animation a file: the file's name says what it plays
      run.glb
      aim-run.glb    the run with the weapon up
      …
  moltar/
    model.glb
    animations/
  enemy-type-2/
    model.glb
    animations/
```

The game finds them at the next reload (or the next `pnpm build`). Without its `model.glb`, you
play as the white capsule, and enemies are robots (red for type 1, grey for type 2).

**A model from Meshy comes in with one command**, `pnpm asset:add` (see "Bringing in a model"):
it checks it, makes it small enough to ship, and tells the game which clip is which. **After
putting an animation's file here, run `pnpm characters`** (see "Keep the files small").

Everything below holds for every character; the enemies' own notes are at the end.

## From Meshy.ai

1. Rig the character in Meshy (Animate), add its animations, and download it as **GLB** with
   **Animation: All Added**: one file with the mesh and every clip. Don't pick any compression
   (Draco): the game can't read it.
2. Bring it in (next section): `pnpm asset:add ~/Downloads/the-download.glb --as <folder> --kind enemy`
   (or `--kind character`).
3. Animations in files of their own, if you want any: download a motion by itself (GLB), name
   the file for what it plays (the table below), put it in the character's `animations/`, and
   run `pnpm characters`.

She needs at least a **walk**, and an **idle** if you can (without one, she stops by holding
her walk still, mid-stride).

### What the file must be, to come in and to hold up close

The intake refuses a file over a budget (`src/modules/game/lib/budgets.ts`), so ask Meshy for
one that is under them. Shrinking makes a map smaller, never the mesh, and never fewer maps.

| What                      | Alice (`--kind character`)                                    | An enemy (`--kind enemy`)            |
| ------------------------- | ------------------------------------------------------------- | ------------------------------------ |
| Triangles                 | 30,000 at most; about 15,000 keeps the frame for eight of her | 15,000 at most; 10,000 keeps the cut |
| Vertices, once welded     | 27,355 at most with a map of lights                           | any                                  |
| Maps                      | colour, roughness and metal, normals                          | the same                             |
| Their side                | 2K (4K is made 2K here)                                       | the same                             |
| A map of lights           | optional, any side (made 512 px)                              | the same                             |
| Mesh                      | one skin, one skeleton                                        | the same, and closed: no holes       |
| On the card, all together | 70 MB at most                                                 | 70 MB at most                        |

- **Three maps, not four.** Three of 2,048 px are 67.1 MB of the 70 MB a character may take on
  the graphics card. A separate occlusion map, or any fourth map of that side, is refused.
  Occlusion, if a file has it, goes in the red channel of the roughness and metal map (glTF's
  own layout), which three.js reads with no map more.
- **An enemy's triangles are paid for at every cut.** The laser cuts the posed mesh on the
  CPU: at 10,000 triangles a cut of Moltar takes 4.5 to 5.0 ms, at 15,000 it takes 6.2 to
  6.6 ms (`pnpm bench:cuts`, phase 8 of the rendering plan). In a game the cut that kills is
  the longest frame there is, 46 to 50 ms of the 50 the benchmark allows: with both enemies
  at 15,000 it was 52 to 59 ms in sixteen runs of sixteen. So an enemy comes in at 10,000.
- **Alice is never cut: her triangles are paid for by the graphics card, a player drawn.**
  Each 1,000 of hers make a frame 0.013 ms longer for each player on screen on the medium
  and high tiers (a body is drawn twice there, into the picture and into the sun's map), 27
  kB of file and 0.03 MB on the card. One player's game takes 30,000 with room. The
  benchmark's eight players do not: at 30,000 they miss the GPU's 10 ms on the medium tier
  in three runs of three, at 18,820 two runs of three meet it. Her head and neck twice over,
  her hands five times over (fingers apart) and her shoulders twice over are 4,400 triangles
  more than today's 10,000: ask for about 15,000
  ([docs/workbench.md](../../../../../docs/workbench.md)'s "Phase 8 held against it").
- **No shadow in the colour map.** Whatever shading is in the picture Meshy is given ends up
  painted on the model, and stays there under every light of the game. Give it pictures lit
  flat and even, with no shadow cast and no dark creases painted in.
- **A suit's lights** are painted in the colour map, bright, on parts that are not metal (a
  glow is the paint's own colour drawn brighter, less what of it is metal), and named by an
  emissive map: white where a light is, black everywhere else. `pnpm asset:add` makes that
  map a grey mask of 512 px at most. With it the lights glow on the high tier and are paint
  on the others; without it they are paint on all three. See
  [docs/game/models.md](../../../../../docs/game/models.md)'s "A suit's lights are a mask in
  the file".
- **Keep the clips' names.** A definition's `clips` are content: the game server and every
  page agree on them by a hash. A new model with the same clips under the same names changes
  no definition. Today's are, for Alice: `Idle_11`, `Walking`, `Running`, `Regular_Jump`,
  `Run_and_Shoot`, `Walk_Backward_While_Shooting_inplace` (her model of 2026-12-30 came from
  Meshy with `Walking` and `Running`; the other four were fitted into it from the model before
  with `scripts/take-animation.mts --into`, and her death, `player/animations/death.glb`, is the
  first model's `Dead`, fitted the same way: see "An animation from another file"); for
  Moltar: `Idle`, `Walking`, `Running`, `Regular_Jump`, `Fall_Dead_from_Abdominal_Injury`,
  `Run_and_Shoot`; for the runner: `Idle_7`, `Walking`, `Running`, `Walk_Backward`,
  `Regular_Jump`, `Dead`. A clip added besides can change what the intake guesses: say which
  is which with `--clip idle=Idle_11`, and look at its "Plays:" line with `--dry` first.
- **Keep the build.** The model is fitted to its definition's `height` whatever its size, but
  where a weapon sits in its hands is the definition's `hold`, content too: a new rig whose
  hands are elsewhere needs the hold fitted again in the workbench, which moves the content's
  hash and redeploys the game server.

## Bringing in a model: `pnpm asset:add`

```sh
pnpm asset:add ~/Downloads/brute.glb --as brute --kind enemy --dry   # look first: writes nothing
pnpm asset:add ~/Downloads/brute.glb --as brute --kind enemy --licence "Meshy.ai, paid plan"
```

It says what is in the download (size, triangles, bones, textures, every clip and how long),
checks it against what the game needs, and works out which clip plays what. Then it:

- keeps the download as it came in `assets-raw/brute.glb` (not in git: keep it, or Meshy does);
- writes **`characters/brute/model.glb`**, shrunk (see "Keep the files small");
- writes its entry in **`assets/manifest.json`**: what the file is, where it came from
  (`--source`, `Meshy.ai` if not given, and `--licence`), and what was read of it
  (`inspection`: bones, clips, holes, textures), so the workbench can check it again in the
  browser;
- writes the definition: **for an enemy**, every type whose `model` is `brute` gets the clips; if
  none, a new type, `content/enemies/brute.json`, with the first type's numbers, hold, weapon
  (it names the same one, from `content/weapons/`) and sounds to start from (tune it in the editor, then Save to project). **For a
  character**, likewise: every character whose `model` is `brute` gets the clips (Alice's is
  `player`, in `content/characters/player.json`); if none, a new character,
  `content/characters/brute.json`, with the first character's numbers, holds and weapons.

The game has it at the next reload. A model already there is replaced only with `--replace`.

**Then fit it in the workbench** (`/workbench`, the admin's, see "Fitting it: the workbench").

**What it checks.** An error stops it: compressed with Draco or meshopt, or Basis textures (the
game can't decode them); no skin, or a skeleton that is more than one tree; an enemy's mesh with
holes (the laser could not close a cut through it); quantized by another tool (below); over the
size or triangle budget. A warning is printed and it goes on: no arm bones (its weapon is drawn
with no hands on it), no walk or no idle, never welded, a texture over 2K, data nothing uses
(shrinking fixes those three). A note only says what the game does about something: a walk or
a run that travels across the floor is kept on the spot.

**Which clip plays what** is guessed from the names (the table under "The animations in
`model.glb`") and written in the definition, as `clips`:

```json
"clips": { "idle": "Idle", "walk": "Walking", "run": "Running", "aim-run": "Run_and_Shoot" }
```

If it guessed wrong, say so with `--clip walk=Walking_Woman` (any number of times), or change
the definition by hand: a clip it names must be in the model (a test checks). With `clips` in
the definition, the names are not guessed at in the game: a clip it leaves out plays nothing.

### An animation in a file of its own

| File                                                          | Plays                                                                                            |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `idle.glb`                                                    | standing                                                                                         |
| `walk.glb`                                                    | walking                                                                                          |
| `run.glb`                                                     | running, from the editor's _Runs from_ speed                                                     |
| `back.glb`                                                    | walking backward                                                                                 |
| `jump.glb`                                                    | the jump (the player's only: enemies don't jump)                                                 |
| `death.glb`                                                   | going down                                                                                       |
| `throw.glb`                                                   | throwing a grenade by hand (a character who carries one)                                         |
| `aim-idle.glb`, `aim-walk.glb`, `aim-run.glb`, `aim-back.glb` | the same with the weapon up: while she fires and for a moment after, and for an enemy in a fight |

- **Only the file's name counts**, whatever Meshy called the clip inside it. Rename the download:
  Meshy's `Run_and_Shoot` becomes `aim-run.glb`.
- **A file wins** over a clip in `model.glb` for the same part. So a character can keep its "All
  Added" model and get one better animation as a file.
- **Only an `aim-` file for a part** (an `aim-back.glb` and no `back.glb`, nor a walk backward in
  the model): it plays all the time, weapon up or not.
- **Any other name** (`dance.glb`) is not played by the game, and players never download it. The
  editor's preview lists it with the rest, so you can look at it there.
- **Each character has its own files.** A clip carries the bone lengths of the character it was
  made for: don't copy one character's animation into another's folder, nor one from an earlier
  export of the same character (Meshy rigs it a little differently every time). To move a clip
  from one export to another, see "An animation from another file".
- One animation a file: of a file with several, the first is played.

### The animations in `model.glb`

The definition's `clips` say which is which (`pnpm asset:add` writes them). Where a definition
has none, the game works out which is which, by name, plainest first:

| Part          | Plainest name   | Else, any name with |
| ------------- | --------------- | ------------------- |
| walk          | `Walking`       | walk (not backward) |
| run           | `Running`       | run, jog, sprint    |
| walk backward | `Walk_Backward` | walk and back       |
| idle          | `Idle`          | idle, breath        |
| jump          | `Jump`          | jump, leap          |
| death         | `Dead`          | dead, death, dying  |
| throw         | `Throw`         | throw, toss         |

So in a file with `Walking`, `Groovy_Walk` and `Walk_Backward`, the walk is `Walking`. Other
clips (dances, `Hit_Reaction`…) are kept in the file but not played yet; the editor's preview
can play any of them.

**Clips made with the weapon up**: a clip whose name has one of the words shoot, shooting, aim,
aiming, fire, firing, gun or rifle (`Run_and_Shoot`, `Walk_Backward_While_Shooting`) is one.
Where the file has both kinds for a part (`Running` and `Run_and_Shoot`), the plain one plays
normally and the weapon one while she fires, and for a moment after. Where it has only the
weapon one, that plays all the time. It works for the walk, the run, the walk backward and the
idle.

`player/model.glb` has, as of December 2026: `Idle_11`, `Walking`, `Running`, `Run_and_Shoot`,
`Walk_Backward_While_Shooting_inplace` and `Regular_Jump` (and `Walking_Woman`, not played). It
has no death clip: hers is **`player/animations/death.glb`**, the `Dead` of her earlier model,
taken out of it and fitted to this one (see "An animation from another file").

## What the game does with them

- **Size and place**: the model is scaled to the editor's _Height_ (1.8 m to start), with its feet on
  the floor and centred over the player, whatever units it was exported in.
- **A part can be missing**: no run, she walks faster; no walk backward, she plays her walk
  backward; no death, she squashes into the floor and fades.
- **Moving**: she walks below the editor's _Runs from_ speed and runs from it; moving away from
  where she faces (S) she walks backward. Each clip is sped up or slowed down to her speed, and
  blends into the next, and into the idle when she stops.
- **Clips that travel**: some of Meshy's motions walk across the floor instead of on the spot
  (`Walk_Backward` goes a metre back every loop; `Walking` and `Running` stay put). The game
  takes that travel out of the walk, run, walk backward and idle, since it moves her itself:
  left in, she would slide away and jump back at every loop. So either kind of clip works. The
  editor's preview still plays each clip as it is in the file.
- **Throwing** a grenade plays the throw clip over the others: its wind-up while the trigger is
  held, its swing as it is let go of. Her legs take part only standing still. The moments it does
  so at (`THROW_LOOK`, `lib/throwLook.ts`) are those of the clip there is: another motion needs its
  own. Without a throw clip, she holds the grenade before her until it is gone.
- **Going down** plays the death clip once and holds its last pose until she respawns.
- **Jumping** follows the game's jump, not the clip's clock. The clip's crouch before takeoff is
  skipped (the jump leaves at once), its time in the air is stretched over hers (top of the clip
  at the top of the jump), and its hips are kept from rising, since the game lifts her already.
  On landing she crouches and stands if still, or walks straight on if moving. Takeoff and
  landing are found from the clip's hips, so another jump clip works as it is.

## Holding a weapon

The models come with empty hands. The game draws each character the weapon its definition names
(`"weapon": "compact-gun"`, a file in `content/weapons/`; drawn from boxes and a barrel, no model
file yet) and makes the model hold it, and every shot leaves its muzzle:

- **Arms**: each frame, after the animation, the game bends both arms again so the right hand is
  on the grip and the left under the handguard, whatever the clip was doing with them. It finds
  the bones by name, as Meshy and Mixamo name them: `RightArm`, `RightForeArm`, `RightHand` and
  the same on the left (a prefix such as `mixamorig:` is fine). A model without those six bones
  still works: its weapon is drawn where it would be held, with no hands on it.
- **Fingers**: Meshy's rigs have a hand bone and no finger bones, and the hands are modelled
  open. So when the model loads, the game curls the fingers in the mesh itself, round the grip.
  It works from the model as exported: standing in a T or an A, facing forward, hands flat.
  Don't export a model with its hands already in fists, or posed.
- **Every model needs two hands**: the game has no case for a model whose arm is its weapon.
  The type 2 model as it is now has a cannon for a right forearm, and holds its weapon with it
  until it is replaced.
- **Where a weapon is held** is the character's `hold` in its definition
  (`content/characters/<id>.json`, `content/enemies/<name>.json`); **how long it is, and where the
  hands go on it**, are the weapon's `points` (grip, support, muzzle) in its own file
  (`content/weapons/<id>.json`), shared by everyone who carries it.
  If a new model is much broader or shorter, the weapon may sit inside its chest or off its
  shoulder: move it, in the workbench's Fit tab (below), by eye.
- The editor's preview shows the model as it is in the file: no weapon, hands open. The
  workbench's Fit tab shows it as the game draws it.

## Fitting it: the workbench (`/workbench`)

The admin's page for bringing a character in, beside the game (the header links to it). Four
tabs, over one copy of the definitions that starts as the project's files; what differs is
taken to them with **Export** (anywhere) or **Save to project** (under `pnpm dev`), as in the
editor:

- **Assets**: every file in `assets/manifest.json`, with its size, triangles and what the
  checks say (the same checks as `pnpm asset:add`, run again on what was read of the file, with
  the clips the definitions give now). Picking one shows its model, its facts and its clips.
  Over it, how much of the first download all of `assets/` comes to, against its budget.
- **Fit**: the character as the game draws it, weapon in hand, standing, walking, running,
  backing up, jumping or going down, on a floor of half-metre squares (a foot that skates shows).
  Sliders for its height, turn and strides, its hold (side, height, forward), which weapon it
  carries and that weapon's bulk and three points (grip, support, muzzle: marked on the weapon
  in blue, green and orange; a change to them is a change to the weapon's file, for whoever
  carries it), and a picker for which clip plays each part. With the weapon aimed, drag the red ball to see the arms reach for it. An enemy holds
  its weapon at its eye, so its hold has no height. Each slider has its own reset, and **Reset
  all** (at the top) puts the whole character, and its weapon, back as the project's files
  have them.
- **Level**: a level from above, to draw: move and resize its blocks, add walls, pillars,
  barricades and blocks, draw patrols, give a block a prop (`assets/props/README.md`). What a
  level is held to (cover within reach everywhere, patrols clear of blocks, room between
  blocks…) is checked as you draw, each problem marked where it is. **Play here** opens the
  arena on it as drawn.
- **Arena**: the real game on a level (`content/levels/arena.json` unless another is picked)
  with one type of enemy: how many (1 to one on each of the level's patrols), fighting, only
  patrolling or frozen, the player untouchable, drones or none, at full speed down to a tenth,
  paused and stepped a sixtieth of a second at a time. The seed (1 to 999) is what the game's
  chance is rolled from: with one type of enemy, it only changes when they make their
  now-and-then sounds.

## Tuning it (editor → Character section)

- **Run speed**: 6 m/s to start, which is a run. A walk looks right nearer 2 to 3.5 m/s, or use a
  running animation from Meshy for the walk.
- **Runs from**: the speed at which she switches from walking to running. Above Run speed, she
  never runs.
- **Walk stride**, **Run stride**, **Back stride**: one per clip. If her feet skate forward over
  the ground, lower it. If they shuffle in place, raise it.
- **Turn the model**: if she walks sideways or backward, turn her by 90° steps.
- **Height**: only how tall she looks. What can hit her stays the same (1.8 m).

## The enemies (`moltar/`, `enemy-type-2/`)

The types of enemy are each a file in `content/enemies/`: type 1, the armoured soldier
(`soldier.json`, drawn with `moltar/`), type 2, the runner (`runner.json`, drawn with
`enemy-type-2/`; quicker to move and to fire, but down in two hits, and its bolts hurt half as
much), and the rocketeer (`rocketeer.json`, a soldier with a rocket launcher, drawn with `moltar/`
too). Each enemy rolls its type every time it spawns, as
often as each type's _How often_ says in the editor (1 and 1 to start: half and half), and is
drawn with that type's model. In the editor, the Enemies section has a _Type of enemy_ picker:
pick a type to see its model and change its settings.

Both are made the same way as the player (for now each is a Meshy "All Added" `model.glb`, with
the same clip names), and every enemy is drawn with its own copy. What each clip is for:

- **Walking** on patrol and side-stepping, **Running** when they chase you (from the editor's
  _Runs from_, with its type picked under Enemies). Backing off, they play the walk backward unless the file has a
  `Walk_Backward`.
- **In a fight, the clips made with the weapon up** (as for the player): Moltar's model has
  `Run_and_Shoot` (as of December 2026), so it runs with its weapon up while fighting, and with
  `Running` otherwise.
- **Idle** while they stand at a patrol point.
- **Dead** (or `Fall_Dead_from_Abdominal_Injury`) when shot down: they fall and lie there, and
  fade away just before they come back.
- No jump: they don't jump. `Hit_Reaction` is not played yet.

The light over their heads is their mood, as the robots' eye was: yellow on patrol, orange
searching, red fighting, flaring white as they wind up a shot. The laser cuts the model in the
pose it is in, and the pieces keep its textures.

## An animation from another file: `scripts/take-animation.mts`

A clip you already have, in an earlier export of the character or in an "All Added" file, can
be given to the character as it is now, without going back to Meshy:

```sh
node scripts/take-animation.mts old-player.glb                    # lists the file's animations
node scripts/take-animation.mts old-player.glb Dead player death  # → player/animations/death.glb
```

The last two words are whose it is and what it plays (a name from the table above, or any other
name to only look at it in the editor's preview). It writes the clip alone, already small: no
need for `pnpm characters` after it. It will not write over a file that is there.

**It fits the clip to the character's skeleton, it does not copy it.** Two exports of the same
character are not rigged alike: between the player's earlier model and this one the joints are
2 to 5 cm apart (the knees 5 cm higher) and the bones turned up to 13° differently. A clip
copied as it is squeezes the new body onto the old skeleton (her shins came out 6 cm short) and
turns her hands and feet by those degrees. So the script does what Meshy does when it gives two
skeletons the same motion: every bone turns as much as it did, from how the new skeleton rests;
the hips travel as far; and each foot is put back exactly where it was, the leg bent to reach.

It is for another export of **the same character**: both files must name their bones alike and
be about the same size. Feet are found by name (`…Foot`, under two leg bones).

**A model that rests in another pose needs `--like`.** Alice's model of 2026-12-30 rests with
her arms down in an A, where the one before rested them out in a T: her forearms point 52°
away. Fitted as above, every bone keeps that difference through the clip, and her hands came
out 37 to 41 cm from where Meshy puts them, folded into her body. When both files have a clip
of the same motion (Meshy's `Walking` and `Running` are in every "All Added" download), the
script learns from it how Meshy fitted each bone, and fits the clip the same way:

```sh
node scripts/take-animation.mts old.glb Idle_11 --into ~/Downloads/alice.glb --like Walking,Running --fingers Walking,Running
node scripts/take-animation.mts old.glb Run_and_Shoot --into ~/Downloads/alice.glb --like Walking,Running --fingers Walking,Running --own-stride
```

- `--into <model.glb>` adds the clip to that file under its own name, the rest of the file
  kept, so `pnpm asset:add` brings the model in with every clip and the definition's `clips`
  still name them: no content changes, and no server redeploy.
- `--like <clips>`: each bone's turn is the old one's times a turn learnt from those clips.
  Meshy fits a clip so: learnt from its walk alone, the turn holds over the walk's frames to
  within 1° for every bone above the hips. Learnt from the walk and the run together, the
  spine, the head and the hands stay within 0.1°, the arms within 6°, the shoulders 14° (Meshy
  turns them differently in the two) and the legs up to 32° (Meshy bends them to reach). Fitted
  from the walk alone, today's run came out exact on the spine, the neck and the hands against
  Meshy's own run, and within 2.5 to 4.5° on the arms on average (7.5° at most).
- `--by-pose`, when no clip is in both files: the arms, hands and fingers are fitted as if the
  model rested as the other does. Each bone is turned first the way the other's points at rest
  (an A raised to its T), then as much as the clip turns it. `throw.glb`, Alice's and Moltar's, is
  made so, from a file with that one clip and its arms resting in a T, 50° from theirs:

  ```sh
  node scripts/take-animation.mts animations/mage-spell-cast-6.glb mage_soell_cast_6 player throw --by-pose
  ```

- `--own-stride`: the feet are not put back where they were. For a clip that moves: the legs
  turn as learnt, so the stride takes the new legs' length, as Meshy's own clips do (without it
  the run came out 20% short).
- `--fingers <clips>`: the bones the clip does not move (fingers, where the old skeleton had
  none) are held as they are on average in those clips of the model, not stiff and open.
- Without `--like`, the script warns when the two rest in other poses (a bone 15° apart or
  more). Without any of these, it writes what it always did, to the byte.

The player's earlier model (84k vertices, 14 clips) is in the repository's history. To take
another of its clips (`Hit_Reaction`, `Fall_Dead_from_Abdominal_Injury`, `Gentlemans_Bow`,
`Unsteady_Walk`, the dances…):

```sh
git show 07f95f2:src/modules/game/assets/characters/player.glb > /tmp/old-player.glb
```

## Keep the files small: `pnpm characters`

Every player downloads these files, and Firebase's free plan allows 360 MB a day. Run
`pnpm characters` (`scripts/pack-characters.mts`) after adding or replacing a file. It rewrites
each file where it is:

- **Every file in `animations/`** is cut down to its clip. Meshy puts the whole character in
  every animation it downloads (its mesh and its textures: about 15 MB for the player), and the
  game takes only the clip. What is left is some tens of kB.
- **Every `model.glb`** is shrunk without looking different (`pnpm asset:add` does the same to
  a new one):
  - **data nothing in it uses is dropped**: Meshy's files carry up to 1 MB of it;
  - **a mesh that was never welded is welded** (one vertex a corner);
  - **its mesh is quantized**: its points stored in 16-bit integers, its normals, UVs and
    weights smaller still (`KHR_mesh_quantization`, which three.js reads), about 300 kB less a
    model. The game works on the mesh in metres (it closes the hands, cuts it with the laser),
    so the script also writes down how to put it back, and the game does as it loads it: to
    0.013 mm of where each point was;
  - **its textures are WebP, at 2K at most** (`EXT_texture_webp`). Nearly all of a model's size
    is its textures: Moltar's model went from 45 MB (two 4K PNGs) to 2.4 MB in all, and it
    looks the same in the game;
  - **a map of its suit's lights is made a mask**: an emissive map becomes grey, 512 px a side
    at most, written without loss (a few kB), whatever it came as. The game reads where the
    lights are from it, and their colour from the colour map. One that is the file's colour
    map too is copied first, and the colours stay as they were.

  Every clip stays, played or not: the editor's preview plays them, and they cost a few kB.

A file already done is left alone, so run it as often as you like. The file is replaced where it
is: `pnpm asset:add` keeps the download as it came in `assets-raw/`.

It ends by writing `assets/manifest.json` again from the files, the props' too (`props/`, which
it does not shrink: `pnpm asset:add` does): each one's size, triangles, texture and clips,
keeping where it came from. The game's loading bar counts on those sizes, and
a test fails when the manifest no longer says what the files are: run `pnpm characters` after
changing anything here by hand.

`pnpm test:unit run` fails while a file in `animations/` still has a mesh in it, and names the
file: one put here and forgotten is not deployed by mistake.

It also fails when a model goes over its budget (size, triangles, texture side) or all of
`assets/` goes over what a new player should download (`src/modules/game/lib/budgets.ts`).
`pnpm assets` shows what each file costs against those budgets.

**Don't quantize a model with another tool** (`gltf-transform quantize`, an export option):
it writes no way back, its points are no longer in metres, and the hands, the pose and the
cuts would all be wrong. `pnpm asset:add` refuses one; give it the download as it came.

If a model doesn't show, look at the browser console: a file that fails to load (one compressed
with Draco, for example) is reported there, and the game carries on with the capsule or robots.

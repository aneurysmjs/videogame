# The characters' models

Each character has a folder here: **`player/`** is the main character, **`enemy-type-1/`** and
**`enemy-type-2/`** each type of enemy. Which folder is whose is said by the character's
definition in `content/` (its `model`): `content/enemies/soldier.json` names `enemy-type-1`, so a
new type of enemy can reuse a folder or name a new one.

```
characters/
  player/
    model.glb        the rigged model (it may have animations in it too)
    animations/
      idle.glb       one animation a file: the file's name says what it plays
      run.glb
      aim-run.glb    the run with the weapon up
      …
  enemy-type-1/
    model.glb
    animations/
  enemy-type-2/
    model.glb
    animations/
```

The game finds them at the next reload (or the next `pnpm build`). Without its `model.glb`, you
play as the white capsule, and enemies are robots (red for type 1, grey for type 2).

**After putting a download from Meshy here, run `pnpm characters`**: it makes the files small
enough to ship (see "Keep the files small").

Everything below holds for every character; the enemies' own notes are at the end.

## From Meshy.ai

1. Rig the character in Meshy (Animate) and download it as **GLB**. Name the file `model.glb`
   and put it in the character's folder.
2. Add its animations, either way, or both:
   - **A file each**: download a motion by itself (GLB), name the file for what it plays (the
     table below), and put it in the character's `animations/`.
   - **All in the model's file**: **Download → Animation: All Added** gives one file with the
     mesh and every clip. As `model.glb`, the game picks its clips out by their names (further
     down).

   She needs at least a **walk**, and an **idle** if you can (without one, she stops by holding
   her walk still, mid-stride).

3. Run `pnpm characters`.

### An animation in a file of its own

| File                                                          | Plays                                                                                            |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `idle.glb`                                                    | standing                                                                                         |
| `walk.glb`                                                    | walking                                                                                          |
| `run.glb`                                                     | running, from the editor's _Runs from_ speed                                                     |
| `back.glb`                                                    | walking backward                                                                                 |
| `jump.glb`                                                    | the jump (the player's only: enemies don't jump)                                                 |
| `death.glb`                                                   | going down                                                                                       |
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

The game works out which is which, by name, plainest first:

| Part          | Plainest name   | Else, any name with |
| ------------- | --------------- | ------------------- |
| walk          | `Walking`       | walk (not backward) |
| run           | `Running`       | run, jog, sprint    |
| walk backward | `Walk_Backward` | walk and back       |
| idle          | `Idle`          | idle, breath        |
| jump          | `Jump`          | jump, leap          |
| death         | `Dead`          | dead, death, dying  |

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
- **Going down** plays the death clip once and holds its last pose until she respawns.
- **Jumping** follows the game's jump, not the clip's clock. The clip's crouch before takeoff is
  skipped (the jump leaves at once), its time in the air is stretched over hers (top of the clip
  at the top of the jump), and its hips are kept from rising, since the game lifts her already.
  On landing she crouches and stands if still, or walks straight on if moving. Takeoff and
  landing are found from the clip's hips, so another jump clip works as it is.

## Holding a weapon

The models come with empty hands. The game draws each character a weapon (from boxes and a
barrel, no file) and makes the model hold it, and every shot leaves its muzzle:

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
- **Where a weapon is held, and how long it is**, is the character's `hold` in its definition
  (`content/player.json`, `content/enemies/<name>.json`).
  If a new model is much broader or shorter, the weapon may sit inside its chest or off its
  shoulder: move it there.
- The editor's preview shows the model as it is in the file: no weapon, hands open.

## Tuning it (editor → Character section)

- **Run speed**: 6 m/s to start, which is a run. A walk looks right nearer 2 to 3.5 m/s, or use a
  running animation from Meshy for the walk.
- **Runs from**: the speed at which she switches from walking to running. Above Run speed, she
  never runs.
- **Walk stride**, **Run stride**, **Back stride**: one per clip. If her feet skate forward over
  the ground, lower it. If they shuffle in place, raise it.
- **Turn the model**: if she walks sideways or backward, turn her by 90° steps.
- **Height**: only how tall she looks. What can hit her stays the same (1.8 m).

## The enemies (`enemy-type-1/`, `enemy-type-2/`)

There are two types of enemy, each a file in `content/enemies/`: type 1, the armoured soldier
(`soldier.json`), and type 2, the runner (`runner.json`; quicker to
move and to fire, but down in two hits, and its bolts hurt half as much). Each enemy rolls its type every time it spawns, as
often as each type's _How often_ says in the editor (1 and 1 to start: half and half), and is
drawn with that type's model. In the editor, the Enemies section has a _Type of enemy_ picker:
pick a type to see its model and change its settings.

Both are made the same way as the player (for now each is a Meshy "All Added" `model.glb`, with
the same clip names), and every enemy is drawn with its own copy. What each clip is for:

- **Walking** on patrol and side-stepping, **Running** when they chase you (from the editor's
  _Runs from_, with its type picked under Enemies). Backing off, they play the walk backward unless the file has a
  `Walk_Backward`.
- **In a fight, the clips made with the weapon up** (as for the player): type 1's model has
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
- **Every `model.glb`** gets its textures at 2K at most and in WebP (`EXT_texture_webp`, which
  three.js's loader reads). Nearly all of a model's size is its textures: type 1's model went
  from 45 MB (two 4K PNGs) to 3.4 MB, type 2's from 19.5 MB to 4.3 MB, the player's from 15 MB
  to 2.9 MB, and they look the same in the game.

A file already done is left alone, so run it as often as you like. The download as it came is
replaced: keep a copy somewhere else if you want one (Meshy keeps them too).

`pnpm test:unit run` fails while a file in `animations/` still has a mesh in it, and names the
file: one put here and forgotten is not deployed by mistake.

It also fails when a model goes over its budget (size, triangles, texture side) or all of
`assets/` goes over what a new player should download (`src/modules/game/lib/budgets.ts`).
`pnpm assets` shows what each file costs against those budgets.

A heavy mesh can also be **quantized**, its numbers stored in 16 bits or fewer
(`KHR_mesh_quantization`, read by three.js as it is). The script does not do it; an earlier
player model of 84k vertices went from 15 MB to 5.5 MB that way:

```sh
pnpm dlx @gltf-transform/cli@4 quantize model.glb model-smaller.glb
```

Don't quantize the enemies' model: the laser cuts it, and the slicer writes the cut back into
the geometry's own arrays, which quantized ones (16-bit integers) can't hold. A model the laser
never cuts, like the player's, is fine.

If a model doesn't show, look at the browser console: a file that fails to load (one compressed
with Draco, for example) is reported there, and the game carries on with the capsule or robots.

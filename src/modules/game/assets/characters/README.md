# The characters' models

Put the main character's model here as **`player.glb`**, and each type of enemy's as
**`enemy-type-1.glb`**, **`enemy-type-2.glb`**. The game finds them at the next reload (or the
next `pnpm build`). Without them, you play as the white capsule, and enemies are robots (red for
type 1, grey for type 2).

Everything below holds for both; the enemies' own notes are at the end.

Each is **one file with the rigged model and all its animations** (see below).

## From Meshy.ai

1. Rig the character in Meshy (Animate), and add every motion you want: at least a **walking**
   one, and an **idle** if you can (without one, she stops by holding her walk still,
   mid-stride).
2. **Download → Format: GLB → Animation: All Added**: one file with the mesh and every clip.
   Downloading one animation at a time gives a full copy of the mesh in each file, and the game
   reads only the first file's clips. Keep textures at 2K or less (see "Keep the files small").
3. Name it `player.glb` and put it here.

The game works out the rest:

- **Size and place**: the model is scaled to the editor's _Height_ (1.8 m to start), with its feet on
  the floor and centred over the player, whatever units it was exported in.
- **Which animation is which**, by name, plainest first:

  | Part          | Plainest name   | Else, any name with |
  | ------------- | --------------- | ------------------- |
  | walk          | `Walking`       | walk (not backward) |
  | run           | `Running`       | run, jog, sprint    |
  | walk backward | `Walk_Backward` | walk and back       |
  | idle          | `Idle`          | idle, breath        |
  | jump          | `Jump`          | jump, leap          |
  | death         | `Dead`          | dead, death, dying  |

  So in a file with `Walking`, `Groovy_Walk` and `Walk_Backward`, the walk is `Walking`. Any
  part can be missing: no run, she walks faster; no walk backward, she plays her walk backward;
  no death, she squashes into the floor and fades. Other clips (dances, `Hit_Reaction`…) are kept in the file
  but not played yet; the editor's preview can play any of them.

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

## Tuning it (editor → Character section)

- **Run speed**: 6 m/s to start, which is a run. A walk looks right nearer 2 to 3.5 m/s, or use a
  running animation from Meshy for the walk.
- **Runs from**: the speed at which she switches from walking to running. Above Run speed, she
  never runs.
- **Walk stride**, **Run stride**, **Back stride**: one per clip. If her feet skate forward over
  the ground, lower it. If they shuffle in place, raise it.
- **Turn the model**: if she walks sideways or backward, turn her by 90° steps.
- **Height**: only how tall she looks. What can hit her stays the same (1.8 m).

## The enemies (`enemy-type-1.glb`, `enemy-type-2.glb`)

There are two types of enemy: type 1, the armoured soldier, and type 2, the runner (quicker to
move and to fire, but down in two hits, and its bolts hurt half as much). Each enemy rolls its type every time it spawns, as
often as each type's _How often_ says in the editor (1 and 1 to start: half and half), and is
drawn with that type's model. In the editor, the Enemies section has a _Type of enemy_ picker:
pick a type to see its model and change its settings.

Both are made the same way (a Meshy "All Added" GLB, the same clip names), and every enemy is
drawn with its own copy. What each clip is for:

- **Walking** on patrol and side-stepping, **Running** when they chase you (from the editor's
  _Runs from_, with its type picked under Enemies). Backing off, they play the walk backward unless the file has a
  `Walk_Backward`.
- **Idle** while they stand at a patrol point.
- **Dead** (or `Fall_Dead_from_Abdominal_Injury`) when shot down: they fall and lie there, and
  fade away just before they come back.
- No jump: they don't jump. `Hit_Reaction` is not played yet.

The light over their heads is their mood, as the robots' eye was: yellow on patrol, orange
searching, red fighting, flaring white as they wind up a shot. The laser cuts the model in the
pose it is in, and the pieces keep its textures.

**Keep the files small.** Every player downloads them, and Firebase's free plan allows 360 MB a
day. Meshy's `enemy-type-1.glb` was 45 MB, nearly all of it two 4K PNG textures; with its
textures at 2K and in WebP it is 3.4 MB and looks the same in the game. To shrink a model the
same way:

```sh
pnpm dlx @gltf-transform/cli@4 resize model.glb resized.glb --width 2048 --height 2048
pnpm dlx @gltf-transform/cli@4 webp resized.glb model-small.glb --quality 88
```

(WebP textures need `EXT_texture_webp`, which three.js's loader reads.) `enemy-type-2.glb` was
19.5 MB, three 2K PNGs; in WebP it is 4.3 MB.

`player.glb` (15 MB from Meshy) already had 2K textures; most of it was the mesh itself (84k
vertices, at 32 bits a number). It was also **quantized**, its numbers stored in 16 bits or
fewer (`KHR_mesh_quantization`, read by three.js as it is), which brought it to 5.5 MB:

```sh
pnpm dlx @gltf-transform/cli@4 quantize model-small.glb model-smaller.glb
```

Don't quantize the enemies' model: the laser cuts it, and the slicer writes the cut back into
the geometry's own arrays, which quantized ones (16-bit integers) can't hold. A model the laser
never cuts, like the player's, is fine.

If a model doesn't show, look at the browser console: a file that fails to load (one compressed
with Draco, for example) is reported there, and the game carries on with the capsule or robots.

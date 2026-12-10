# The characters' models

Put the main character's model here as **`player.glb`**, and the enemies' as
**`enemy-type-1.glb`**. The game finds them at the next reload (or the next `pnpm build`). Without
them, you play as the white capsule, and enemies are red robots.

Everything below holds for both; the enemies' own notes are at the end.

```
src/modules/game/assets/characters/
  player.glb        the rigged model, with its walk (required)
  player-idle.glb   an idle animation of the same rig (optional, but she stands better with it)
  player-jump.glb   a jump of the same rig (optional: without it she holds her stride in the air)
```

Any other `player-<name>.glb` (or `player.<name>.glb`) adds an animation named `<name>`.

## From Meshy.ai

1. Rig the character in Meshy (Animate), and add a **walking** animation. Add an **idle** as well
   if you can: without one, she stops by holding her walk still, mid-stride.
2. Download as **GLB** (not FBX or USDZ), with the skin. Keep textures at 2K or less: the file is
   downloaded every time the game starts.
3. Rename the file with the walk to `player.glb` and put it here.
4. If Meshy gives you each animation in a file of its own, add them as `player-idle.glb` and
   `player-jump.glb`. From such a file only the animation is used: its copy of the mesh is
   ignored, but still downloaded (see below).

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
  but not played yet. A file
  `player-<name>.glb` gives its animation the name `<name>`.

- **Moving**: she walks below the editor's _Runs from_ speed and runs from it; moving away from
  where she faces (S) she walks backward. Each clip is sped up or slowed down to her speed, and
  blends into the next, and into the idle when she stops.
- **Going down** plays the death clip once and holds its last pose until she respawns.
- **Jumping** follows the game's jump, not the clip's clock. The clip's crouch before takeoff is
  skipped (the jump leaves at once), its time in the air is stretched over hers (top of the clip
  at the top of the jump), and its hips are kept from rising, since the game lifts her already.
  On landing she crouches and stands if still, or walks straight on if moving. Takeoff and
  landing are found from the clip's hips, so another jump clip works as it is.

## One file with every animation (best)

Meshy puts the whole character (mesh and textures, about 14 MB) in every file it downloads, so
one file per animation means the mesh is downloaded once per animation. Download them together
instead: in Animate, add every motion you want, then **Download → Format: GLB → Animation: All
Added**, and save that as `player.glb` (with no `player-*.glb` beside it). Fourteen animations
come to about 15 MB.

## Tuning it (editor → Character section)

- **Run speed**: 6 m/s to start, which is a run. A walk looks right nearer 2 to 3.5 m/s, or use a
  running animation from Meshy for the walk.
- **Runs from**: the speed at which she switches from walking to running. Above Run speed, she
  never runs.
- **Walk stride**, **Run stride**, **Back stride**: one per clip. If her feet skate forward over
  the ground, lower it. If they shuffle in place, raise it.
- **Turn the model**: if she walks sideways or backward, turn her by 90° steps.
- **Height**: only how tall she looks. What can hit her stays the same (1.8 m).

## The enemies (`enemy-type-1.glb`)

Made the same way (a Meshy "All Added" GLB, the same clip names), and every enemy is drawn with
its own copy. What each clip is for:

- **Walking** on patrol and side-stepping, **Running** when they chase you (from the editor's
  _Runs from_, under Enemies). Backing off, they play the walk backward unless the file has a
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

(WebP textures need `EXT_texture_webp`, which three.js's loader reads.)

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

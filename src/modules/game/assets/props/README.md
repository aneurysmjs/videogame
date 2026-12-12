# The props' models

A prop is **a skin on a box**: a model that changes how a level's block looks, and nothing else.
The block's box (in the level's file, `content/levels/<id>.json`) is still what the player walks
into, what the enemies hide behind and shoot over, and what a shot stops at. Give a wall a
model and the fights on it are the same fights.

```
props/
  wall.glb           one model a file, named for its id: the yard's walls
```

Each has a definition, `content/props/<id>.json`: its `label`, its `model` (this folder's file,
without `.glb`) and its `fit` (below). A block then names it: `"prop": "wall"` in the level's
file, or the Prop picker in the workbench's Level tab. Blocks that share a prop are drawn
together, as one `InstancedMesh`, so thirty walls cost what one does.

**Decor** is a prop with no block: a model put in a level's `decor` (`{ "prop": …, "min": …,
"max": … }`), drawn and never collided with. It stays lower than a barricade (the content test
says so), so it never looks like cover that isn't.

## Made from a photo: the wall

`wall.glb` is a box, 12 triangles and one material, that wears a worn concrete slab: the front
of the slab in `worn-concrete.png` (an image Meshy.ai generated: one slab at an angle, on a grey
backdrop),
straightened, as its colour, and a normal map worked out from the photo's fine shading (a pit or
a crack is dark, so it is taken as lower; the stains are colour only). The top and the two ends
are bands of that front, mirrored at each edge, so a chipped corner goes round the corner as a
real one would. It ships at 0.35 MB, and every wall in a level is one draw call.

One segment is one slab, 5.2 m long for its 2.6 m (the photo's front is twice as long as it is
high): the tile fit puts one on each of the yard's walls, squeezed on the 3.5 m ones, and one
more every 5.2 m on a longer wall, their chipped ends meeting like precast panels.

A script makes it (`scripts/make-wall.mts`: where the slab's corners are in the photo, the
sizes, the texture's side, how much relief), so it can be made again and changed by its numbers;
the recipe itself, for any box that wears a photo, is `lib/photoBox.ts`. The photo is kept in
`assets-raw/` (not in git), as a download from Meshy is. It came from Meshy.ai, as the characters
did, and the manifest's `source` says so; its `licence` is `null`, like theirs, until filled in.

```sh
node scripts/make-wall.mts assets-raw/worn-concrete.png assets-raw/wall.glb
pnpm asset:add assets-raw/wall.glb --as wall --kind prop --fit tile --replace --source \
  "Meshy.ai: an image of a slab (worn-concrete.png), straightened onto a box by scripts/make-wall.mts"
```

To look at it outside the game, open `assets-raw/wall.glb` in Blender (File, Import, glTF) or
any glTF viewer. Another photo of a slab works the same way: put its front's four corners in
`FRONT` (read off the photo, in pixels from its top-left corner).

The same works for any prop that is mostly flat: a box, its look in the textures.

## From Meshy.ai

1. Make the model in Meshy: no rig, no animation. Build it standing on the ground, and if it is
   long (a piece of wall), long along one side: the game turns it to lie along its block.
2. Download it as **GLB**, with no compression (Draco): the game can't read it.
3. Bring it in:

```sh
pnpm asset:add ~/Downloads/wall.glb --as wall --kind prop --fit tile --dry   # look first
pnpm asset:add ~/Downloads/wall.glb --as wall --kind prop --fit tile
```

It checks the download, shrinks it (unused data dropped, the mesh quantized, textures WebP at
1,024 px at most), and writes `props/wall.glb`, its entry in `assets/manifest.json` and
`content/props/wall.json`. Its `licence` is left `null`: fill it in. Then name it on a block.

## How it fits its block (`fit`)

- **`stretch`** (the default) scales it to the block on every side: a crate, a slab, a wall
  drawn whole.
- **`contain`** scales it evenly to fit inside, standing in the middle: a barrel, a statue,
  anything that must not look squashed.
- **`tile`** lays copies end to end along the block's long side, each as tall and as thick as the
  block, as many as keep the piece about its own shape: a long wall from one segment. The
  yard's walls get one slab each; a wall three times as long would get three, where one slab
  stretched would show its pits three times as wide.

Whatever the fit, the model never leaves its box: what is drawn is never bigger than what
collides.

## What a prop may cost

0.5 MB a file, 5,000 triangles, textures 1,024 px on a side (`lib/budgets.ts`). `pnpm assets`
says what each file costs against its budget. A prop has no rig, so none of the characters'
checks about bones, arms and clips apply; its mesh may be open (the laser does not cut props).

Until its model is in, and without one, a block is drawn as its coloured box.

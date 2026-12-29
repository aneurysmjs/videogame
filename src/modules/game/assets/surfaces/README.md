# The surfaces' maps

A surface is **a set of maps that tile**: what a level's floor and its plain blocks are drawn
with, repeated by the metre whatever they cover. Only a look. What collides, hides and is walked
round is still the level's boxes, and no rule reads a surface: dressing a level moves no content
version, restarts no match and redeploys no game server.

```
surfaces/
  <id>.glb           one file a surface: a square that carries one material (its maps)
```

There is none yet: the floor's and the blocks' pictures are still to come. Until a level's dress
names one, every level is drawn as it always was.

Each has a definition, `content/surfaces/<id>.json`: its `label`, its `model` (this folder's
file, without `.glb`), its `tile` (the metres one repeat covers) and `tinted` (whether a block
keeps its own colour over it, as a tint). A level then wears it through its dress,
`content/dress/<level>.json`: one surface for its floor and one for each kind of its blocks
(`wall`, `pillar`, `barricade`, `block`), or `null` for plain. A block that names a prop keeps
its model. The workbench's Level tab picks them (Surfaces), and Export and Save to project
write the dress.

A surface's blocks are one mesh and one draw, whatever their number, and a dressed floor is
another; the floor's grid of lines goes when the floor is dressed. A game holds a surface's maps
on the graphics card once.

## Made from a photo

```sh
node scripts/make-surface.mts assets-raw/<photo>.png assets-raw/<id>.glb
pnpm asset:add assets-raw/<id>.glb --as <id> --kind surface --tile 2.5 --source "<where from>"
```

The first makes the square that repeats (`lib/photoTile.ts`): the largest square in the middle
of the photo, its far edges laid over its near ones so they meet, its light evened out, and a
normal map worked out from its fine shading, as the wall's is. The second checks it, shrinks it
(its maps WebP, 1,024 px at most) and writes this folder's file, its entry in
`assets/manifest.json` and its definition. `--tinted` keeps a block's colour over it; `--tile`
is how many metres of the real thing the square shows. A picture that already repeats is left
as it is with `--seamless`; a flat face seen at an angle is straightened first with `--corners`
and `--aspect` (the script's header says how).

## What a picture must be to tile

- **Seen straight on**, the camera square to the surface: no perspective, nothing but the
  surface in the middle square.
- **Lit evenly**: an overcast sky or shade. A shadow, a flash's bright middle or one side
  brighter than the other comes back with every repeat. The script takes out what is broader
  than a quarter of the square, no more.
- **The same all over**: a fine grain (concrete, asphalt, plaster, gravel, rusted plate). One
  stain, one crack or one drain cover is seen again every repeat, in a grid, most of all on the
  floor, which is seen to the horizon.
- **Nothing that must line up at the edges**: bricks, planks and tiles need a picture cut on
  their joints, a whole number of them each way, that already repeats (`--seamless`). The
  script's cross-fade would smear them.
- **As large as one repeat**: 2 to 4 m of the real thing a side. At least 1,200 px on its
  short side, so the square left after the edges meet has the 1,024 px a surface's maps may
  have (`lib/budgets.ts`: a prop's budgets).

## What a surface may cost

A prop's budgets: 0.5 MB a file and maps 1,024 px on a side (`lib/budgets.ts`), and with them
18 MB of video memory, which three maps of 1,024 px fit in (5.6 MB each). `pnpm assets` says
what each file costs.

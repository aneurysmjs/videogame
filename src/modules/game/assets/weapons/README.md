# The weapons' models

A weapon is a definition first (`content/weapons/<id>.json`): its three points along it (the
grip, the support, the muzzle), what its shots look like and do, and its `look`, the drawn
weapon made of boxes and a barrel. A model here is **another look for it, and nothing else**:
shots still leave the muzzle the definition gives, the hands still go to its grip and support,
and a fight with it is the same fight.

```
weapons/
  iron-reaper.glb    one model a file, named for its id
```

A weapon's definition names its model (`"model": "iron-reaper"`, this folder's file without
`.glb`). A character carries the weapon with one line of its own definition
(`"weapon": "iron-reaper"`), or the Carries picker in the workbench's Fit tab. Until its model is
in, without one, and if it fails to load (a warning in the console), the weapon is drawn from
its `look`.

## How the game holds a model

`pnpm asset:add` lays every model the same way before it ships (`infra/weaponModel.ts`,
`lib/weaponModel.ts`), so the file is the weapon as the game holds it:

- its **butt at the origin and its barrel along +z**: the longer of its two flat sides becomes
  the barrel's line;
- its **thinner end forward**: of its two ends, the one with the smaller cross-section is the
  muzzle (a barrel is thinner than a stock);
- **the middle of its muzzle on the axis**, where the rules have every shot leave.

The game then scales it for its far end to be at the definition's `points.muzzle`: a model a
metre long, with a muzzle at 0.8, is drawn 0.8 long. The hands go where the model is at the
definition's `grip` and `support` (`handPlaces`): the right hand round what hangs under the
barrel there (a pistol grip), the left round the middle of what is there (a handguard). So fit
a model by its points in the Fit tab: the muzzle for its size, the grip and support where its
grip and handguard are. The `look`'s colours and `bulk` draw only the stand-in (`bulk` still
sizes the muzzle's flash).

The laser cuts a weapon with whoever holds it, model or not; its pieces keep the model's
textures. A mesh that is open (Meshy's often are, by a few edges) is cut all the same, and the
cut leaves a gap there: the check warns of it.

## From Meshy.ai

1. Make the model in Meshy: no rig, no animation. **Lay it on its side, barrel level**: a weapon
   standing on its butt is refused ("taller than it is long").
2. Download it as **GLB**, with no compression (Draco): the game can't read it. Not FBX: the
   intake reads glTF only.
3. Bring it in:

```sh
pnpm asset:add ~/Downloads/rifle.glb --as iron-reaper --kind weapon --dry   # look first
pnpm asset:add ~/Downloads/rifle.glb --as iron-reaper --kind weapon
```

It checks the download, lays it as above, shrinks it (unused data dropped, the mesh quantized,
textures WebP at 1,024 px at most), and writes `weapons/iron-reaper.glb`, its entry in
`assets/manifest.json`, and its definition, `content/weapons/iron-reaper.json`: a new weapon
starts as a copy of the first weapon's numbers (by id), with its own id, name and model, and is
carried by nobody. An existing weapon of that id only gets the model. Its `licence` is left
`null`: fill it in. Then fit its points in the workbench, and tune its shots in the editor.

If it came out backwards (a muzzle wider than its stock, such as a flared blunderbuss), there is
no option to turn it yet: turn it in Meshy or Blender and bring it in again.

## What a weapon may cost

0.5 MB a file, 5,000 triangles, textures 1,024 px on a side (`lib/budgets.ts`): a prop's. Every
character carrying it draws a copy. `pnpm assets` says what each file costs against its budget.
The Iron reaper ships at 0.35 MB: 2,214 triangles and three textures (colour,
metal-roughness, normal) at 1,024 px.

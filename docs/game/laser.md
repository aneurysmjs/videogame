# The laser

Moved word for word from [CLAUDE.md](../../CLAUDE.md), which keeps the rules most tasks need.

- **Laser** (a character's only: Alice's, for now): a weapon of her `arsenal`, on the key her loadout puts
  it on (`content/weapons/laser.json`; key 4 in the arena, which plays all four; phase 4 of the
  weapon spec, and phases 1 and 5 of the loadout, see Weapons). Her loadout carries one beam at
  most: her beam's state is one. Its key takes it up, and the left
  button fires it in the `continuous` mode: its beam is on while the button is held, and off
  as it is let go, as another weapon is taken up, or as she goes down. Held 4 s on end (its
  `heat.beam`) it overheats: the beam goes off, and comes on again only once it has cooled, 2 s
  later (`heat.cool`; it cools whenever the beam is off, in her hand or not; phase 5 of the
  weapon spec, see Weapons). F and the right button
  did it before (a toggle, and fire while held); neither does now. It does not damage:
  **it cuts the actual mesh along the line the beam drew**, and the pieces become rigid
  bodies. Four parts, each knowing nothing of the others' insides:
  - **The weapon** (`lib/laser.ts`, pure): what its beam is doing (`LaserWeapon`, in
    `GameState.laser`: the beam, the stroke, the cuts queued; whether it is on is the weapon
    lifecycle's, as for every weapon of hers), `castBeam` (a ray from the muzzle to the first
    block, the floor or `LASER.range`: `castRay`, the rules' one ray, `lib/hitscan.ts`; the
    beam is no shot, and does no damage a second: its damage is the cut),
    `sweepBeams` (a beam that swung is checked at the places in between, so a fast flick cannot
    jump over a robot) and `traceStroke`.
  - **What it cuts is a table of kinds, not a branch for each** (`lib/cuttables.ts`, phase 4
    of the slicer's plan). A `Cuttable` says which of its things there are this step
    (`things`: each one's id, its pose now and as the step began, its motion, its reach), what
    being cut does to one (`cut`), what a graze does (`burns`), and what its pieces are given
    (`pieces`: a rocket's motor burns on). The game's table is `ENEMY_CUTTABLE` and
    `ROCKET_CUTTABLE` (`lib/step/cuttables.ts`), and the pieces are always a kind
    (`PIECE_KIND`). The
    step gathers the solids (`solidsOf`) and sweeps the beam across them (`sweepLaser`), and
    names no kind. **To make something else cuttable**: a `Cuttable` for it (pure, tested), a
    view with `solid(id, at)` (a `SolidSource`) in `createLaserPort`'s `sources`
    (`engine/laserPort.ts`), and the kind in the table. `cuttables.test.ts` cuts a missile so, with no line of the step changed.
  - **The beam is swept in each thing's frame** (F7). The passes are spread over the step
    (the k-th of n is k/n through it), as many as the beam's swing or the furthest a thing
    moved (`travelOf`) asks. Each meets a moving thing where it was at that moment
    (`rayFor`: the ray is moved by what the thing still had to go, so the solid stays where
    the engine has it now and the contact comes out in its frame). So a thing quicker than
    its own thickness a step no longer crosses a still beam unmet: a missile 1.2 m long at
    40 m/s is cut lengthwise from every one of 100 starting offsets, where one met only at
    the steps' ends missed 20. An enemy is swept by its travel only, keeping its drawn turn.
  - **A cut is a plane, and the stroke decides it.** While the beam is on a solid, `traceStroke`
    follows the point it touches **in the solid's own frame** (so a robot walking under the
    beam is traced properly). When the beam leaves the solid, the cut is the plane holding the
    beam and its travel across the solid: the place and the angle the player drew. A beam that
    stays on one solid for `burnTime` cuts through anyway: along the stroke so far, or, held
    still, on a slant (`restingSlant`, steeper than the pieces' grip, so the top slides off). A
    beam that only brushed past (less than `minSweep`) cuts nothing.
  - **The beam** (`engine/beamMeet.ts`, `engine/laserBeam.ts`): `meet` (`createBeamMeet`, with
    `contactOf`; in `beamMeet.ts` since phase 7 of the weapon spec, as it draws nothing) finds
    where a ray first meets the meshes themselves, not their boxes, and it is used twice: for the aim (the camera ray through the
    crosshair lands on the very surface under it, `aimLaser`) and for where the beam touches
    (`meetBeam`, whose ray starts behind the muzzle so a robot right against it is met from
    outside). Each mesh is met by `firstHit` (`engine/meshRay.ts`): what `THREE.Raycaster`
    gives, to the last bit (`meshRay.test.ts` holds it to that), in a plain loop over the
    mesh's arrays: the nearest hit only, no uv, normal or face worked out for every triangle
    met, no sort, and the branches of three's watertight test folded into one (a ray is about
    six times cheaper). A mesh it cannot read as it is (skinned, instanced, morphed, places
    packed or interleaved) goes to three's Raycaster. It only finds points; it cuts nothing.
    `laserBeam.ts` only draws: its `sync` draws the beam, a white
    core in a glow, a flare at each end, sparks and a light where it lands. It is drawn from
    the muzzle as it is drawn this frame (`CharacterView.muzzle()`), so it never leaves the
    weapon while the weapon comes up. The light is one of the game's pool
    (`engine/lightPool.ts`, which the beam offers a source to where it lands): it stays in
    the scene at intensity 0 while the beam is off, as adding or removing a light recompiles
    every material. A beam drawn with no pool (the benchmark's other players, unless told)
    throws none.
    **Its sparks are placed in JavaScript, and stay there** (phase 6 of the rendering plan,
    2026-12-28): the beam's view, sparks and all, takes 45 microseconds of a frame at the
    median for eight players in the benchmark's heavy stage and 95 at the 95th percentile (5
    and 60 for one player), so moving them to the vertex shader would move no line of the
    budget. Its two instanced meshes (the sparks, and the bright lines along a cut) stay in
    the scene with no copy in them while nothing sparks: three.js sets their programs and
    draws nothing, about 18 calls a frame for eight players, which no draw call counts. That
    is `main`'s too, and was left.
  - **The slicer** (`engine/geometrySlicer.ts`): `sliceGeometry(geometry, plane)` splits every
    triangle the plane crosses, keeps every attribute (normals and UVs interpolated along the
    cut), the winding and the material slots, and closes both pieces with a face in a slot of
    its own. It never changes the geometry it is given, and it knows nothing about the game: it
    works on any closed mesh, and closes every cut of one (phase 2 of its plan). New vertices on
    an edge are always computed from the vertex in front to the one behind, so the two
    triangles sharing the edge agree exactly.
    - **The outline is what the front piece leaves open on the plane.** A crossed triangle's
      segment runs the way its front part winds, from where it leaves the front to where it
      comes back (no arithmetic: a triangle with no area is no different, F9), and an edge of a
      front triangle lying on the plane is a segment too, the way it runs. An edge two such
      triangles share comes both ways and cancels, so a face lying in the plane (F2) leaves
      only where the piece is open. The back piece's face is the same the other way round, its
      corners copied from the source where it keeps no vertex (`unkept`).
    - **The walk** joins the segments by position (the weld, `tolerance`: 1e-5 of the radius),
      from the ends of broken runs first, then round loops, cutting a loop off where a point
      comes round again. A gap in the mesh breaks an outline into chains: `mendChains` joins
      ends to starts, nearest first, and closes a ring only when its jumps add up to at most
      `MEND` (an eighth) of the way round (F3). What cannot be mended is left open, and counted;
      past `MOST_CHAINS` (128) chains nothing is guessed at.
    - **Each face is checked** (`closeCut`). An outer outline and its holes (each hole goes to
      the smallest outer round it) are filled by earcut, its slivers turned away (`unsliver`: a
      triangle thinner than the weld across its longest side turns that edge with the triangle
      beyond it, when both still turn the right way and the thinner of the two gets fatter).
      Its triangles must cover the area the outlines hold (`ROUGH`); when they do not (an
      outline that crosses itself, F4), each outline is filled by a fan from a corner
      (`apexOf`: one whose fan leaves no point out), each triangle as it turns, so that
      together they hold what the outline does. A hole with no outer round it is filled alone,
      facing as it runs. A triangle with no area is left out (F5).
    - **What closing took is returned** (`Sliced.closing`, a `Closing`: outlines, `mended`,
      `fanned`, `open`), for the bench and the tests; the game does not read it.
    - **So are the faces it closed** (`Sliced.faces`, a `SlicedFace` each: its outlines on the
      plane, and where its triangles are in either piece), so a cut can go through some of
      them and not others (below). A plane that misses gives none.
    - It works on typed arrays kept from one cut to the next (a cut runs to its end before
      another starts): nothing is made a vertex, a triangle or a point of the outline, and a
      source vertex's attributes are copied once as the piece is built.
  - **What can be cut is a `Sliceable`** (`engine/fragments.ts`): closed meshes hanging from one
    root, whose place and turn are the frame the cut is made in. `EnemyView.solid(id, at)` and
    `FragmentView.solid(id, at)` both give one, each first putting the root at the pose the
    rules give (`at`; an enemy keeps the turn it is drawn with), not where it is drawn (between
    steps a little behind). `sliceSolid` cuts every part,
    and gives every piece the cut left (below) about its own centre of mass, with its volume
    and a few surface points (`MAX_POINTS`) for the physics. **A piece is one mesh**
    (`PieceMesh`, phase 6), whatever parts it was cut from (`joinParts`: their triangles slot by
    slot), so it is drawn in one draw call a material: a slot for each surface it had
    (`surfaces`, drawn with its rim), then one for every cut face (see How a cut looks). A part
    drawn with a single material is taken as all surface, whatever slots its geometry came
    with; one drawn with a list is a piece, its `surfaces` each slot's but the cut faces'. A
    part's `face` is the cut face it shows. Something else to cut gives one the same way (see
    the table of kinds, above).
    `sliceSolid(solid, cut, { minVolume, marks, time })`: `marks` (`CutMarks`) is how the cut
    marks what it cuts, and `time` is a `StageTimer`, which the bench wraps round each stage of
    the cut (copy, split, marks, lumps, pieces, recentre, points); the game gives none.
    `FragmentView.triangles()` is what the pieces hold, for the admin's readout. A part is
    copied into the cut's frame, and a piece recentred, by `applyMatrix`: three's
    `applyMatrix4` to the last bit, in a loop over each attribute's array. A piece's points are
    worked out on typed arrays too (`shapeOf`: its corners hashed once each, then sorted into a
    grid, so the furthest along each direction is looked for only where it can be).
  - **A cut leaves pieces, not halves** (phase 3 of the slicer's plan; `engine/lumps.ts`).
    `sliceSolid` gives `SlicedSolid.pieces`: those in front of the plane, on both sides of it,
    then behind it, the largest first on each. So a cut at the knees drops two shins, and a
    stroke across one arm leaves the body beside it whole.
    - **A lump** is the triangles of one side of the split that share a corner, or a place (a
      seam in the mesh), the cut's own faces included (`lumpsOf`). Each lump is measured as it
      is found.
    - **A cut ends where the beam ended** (`facesCut`, `lib/laser.ts`, pure). A `Cut` carries
      where its stroke came onto the solid (`from`). Of the faces the plane makes, the cut goes
      through each the beam swept over the middle of, across the beam, and the one it ended in
      (a little down the beam from `cut.point`, else the nearest). The beam is taken to go
      through whatever lies behind its stroke: an arm cut from the side takes the chest behind
      it. A face not cut is taken out of both sides, and the lumps either side are one again.
      The port hands the rule to `sliceSolid` as `cut.through` (`engine/laserPort.ts`); the
      step never sees a face. Without `through` every face is cut.
    - **Lumps that touch are one piece** (`piecesOf`): lumps of different shells whose boxes,
      grown by `TOUCH` (0.1% of the solid's size), meet, on the same side of the plane, the
      most overlapping first, never two lumps of one shell. So a head stays on its body and a
      weapon in its hands, while what the cut parted stays parted. A side that is one piece
      whole is kept as the slicer left it; the others are built in one pass (`gather`).
    - **Crumbs and grazes**: a piece under `FRAGMENTS.minVolume` (3 L) is a crumb
      (`CutPiece.crumb`): born burning, not counted against the limit, never cut again. A cut
      that leaves fewer than two pieces of 3 L is a graze: `sliceSolid` gives `null` and
      nothing happens. A forearm alone is 2.8 L, so a stroke that would take only a forearm
      grazes.
    - **Any cut still downs the enemy**, and what is left of it is one large piece: the
      owner's call (open decision 1 of the plan, decided so in phase 5).
  - **How a cut looks** (phase 5 of the slicer's plan, R3 to R5): **one material draws every
    cut face**, and one variant of each surface draws the rim on every piece it is on
    (`createCutLook`, `engine/cutLook.ts`), however many pieces there are. What differs is in
    the vertices: every piece carries a `scar` (`SCAR`, `engine/scars.ts`): how far each vertex
    is from the nearest cut, when that cut was made, and which cut face it shows. The look
    holds the rest: the game's time (`advance`, from the pieces' view) and a palette of up to
    16 faces (`CUT_LOOK.faces`).
    - **A cut face** (R4) glows its `glow` when fresh and cools to its `color` over
      `CUT_LOOK.cool` (2.5 s). It is content (`CutFace`, `cutFace` on a type of enemy and on a
      weapon): a type's body cut through shows the type's, its weapon the weapon's, a rocket
      its launcher's; a part with none shows `PLAIN_CUT`.
    - **The rim** (R3): a molten line (`molten`, 6 mm) where the cut meets the surface, as hot
      as the face and cooling with it, in a band of char (`charred`, 18 mm) that stays.
      `markSplit` works out each vertex's distance as the cut is made, spreading it over the
      surface from the faces the cut went through, out to `SCAR.reach` (3 cm). A face of the
      plane the cut did not go through marks nothing, so an arm cut off beside the trunk leaves
      no line round the trunk (R2's `tee`). The slicer carries the scar into every piece as it
      carries any attribute. At the arena's camera distance the rim is a pixel or two wide.
    - **Both are node materials** (phase 2 of the rendering plan; `engine/nodes.ts`, see
      [docs/game/content.md](content.md)'s "What is drawn as nodes"). The cut face is
      three.js's standard material with its colour and the light it gives off given as nodes.
      A surface's variant is three.js's node material of the surface's kind, given every map
      and number of the surface by that kind's own `copy`, with the rim as its colour and its
      light: away from a cut it is the surface. The kinds are those a model and a drawn body
      have: standard, physical (a model's file asking for more) and unlit (what glows). A
      surface of another kind is refused as its body comes in (`expect`), long before a cut.
      Nothing is written into three.js's shader text any more (it was `onBeforeCompile`), so
      the renderer phase 3 brings draws the same look from the same nodes.
    - **One rim a kind of surface.** three.js tells two node materials' programs apart by
      their nodes, where it told two classic ones apart by their settings. So the rim's nodes
      are made once for each kind there is (lit or not, coloured by its vertices or not) and
      every variant of the kind is given the same ones: surfaces alike share a program as they
      did. Made a variant, they were 13 programs more as a fight's enemies came in. The nodes
      hold the look's clock and its palette, so they are a look's own: two games drawn into one
      scene (the benchmark's eight players, each with a pieces' view of her own) no longer
      share the four programs, as their classic materials did.
    - **The pieces' programs are made before the first cut** (`FragmentView.expect`). three.js
      compiles a material's program the first time something is drawn with it, and a piece is
      first drawn on the frame of its cut, which the slicer has made long already. So the
      enemies' view tells the pieces' view of each body as it makes one (`onSolid`, wired in
      `engine/gameViews.ts`): its parts and its weapon's, as a cut would be given them. For
      each surface it has not seen, the pieces' view draws a speck: a triangle of no size with
      every attribute the part's geometry holds (three.js picks a program by tangents and
      texture coordinates too) and the scar, drawn with the surface's rim and the cut's face,
      casting and taking shadows as a piece does. The speck is gone at the first `sync` after
      a frame drew it. On the benchmark's first killing cut that is four programs: the cut's
      face, and the rim on the model's surface, on a drawn weapon's and on an unlit one
      ([docs/workbench.md](../workbench.md)'s "Phase 1 held against it" has what it saved).
      As nodes each material's shader is also written first, in JavaScript, by three.js (5 to
      6 ms a lit material and under 2 an unlit one, once for each surface's variant though
      they share a program: 17 of them, about 90 ms in all, as one player's game and its
      enemies come in): the speck takes that off the cut's frame with the compile.
      **On three.js's new renderer** (the admin's to try, see
      [docs/game/content.md](content.md)'s "Which renderer draws is a choice") a speck stays:
      what a draw made is kept only while something is drawn with it. And a shader is written
      again for each set of attributes a material is drawn with, so there a surface is made
      ready twice, on its own part's attributes and on every attribute any part of the body
      holds (a piece of several parts holds them all, `joinParts`), a body's skin left out (a
      piece has none). Without the second, the first killing cut's draw took 11 to 13 ms for
      4 to 7.
      Not covered: a rocket cut in flight (its kit is made as the first rocket flies), and the
      look's curve changed in the editor while a game runs, or its surroundings taken to 0 or
      back (three.js makes every program again then, the pieces' at the next cut).
    - **The burst** (R5): as a cut is made, the port hands `SlicedSolid.outline` (the rings of
      the faces it went through, in the solid's frame) to `LaserBeamView.burst`: a spark off
      each point of the outline, or every few past 96 (at 0.7 of the beam's sparks' speed), and
      a bright line on to the next, gone in 0.15 s (`BURST`), drawn as one instanced mesh on the
      game's time. On a coarse mesh (a drawn weapon's box) the sparks fly from its corners only.
    - **Done when it held**, in a browser, in the arena at a quarter speed: three soldiers cut
      by the laser, each cut's burst running along it, the faces glowing orange as the halves
      parted with the rim along them, the sizzle under the beam and the clank as the pieces
      landed (four or five a cut); 31 pieces, three surfaces and one cut-face material. The
      beat of slow motion and the inertia were checked by tests only.
  - **An animated model is cut in the pose it is drawn in.** Skinning happens on the GPU, so a
    `SkinnedMesh`'s geometry is its rest pose; `createPosedMesh` (`engine/pose.ts`) does on the
    CPU what its shader does, into a plain mesh, and that is what the beam meets and the slicer
    cuts. Posing costs (about 1 ms for 10k vertices), so an enemy's `Sliceable` also has
    `bounds` (a box round it: a ray that misses it skips it) and `prepare()` (pose it, once a
    step); `meet` and `sliceSolid` call `prepare` only on what a ray reaches.
  - **The pieces** (`lib/fragments.ts`, pure, no physics engine: it is the game's own, against
    the same `Colliders` as the player): position, turn, velocity and spin; gravity; contacts
    at the pieces' surface points against the floor, the map's edge, the blocks and each other,
    settled together a few rounds per step (sequential impulses) with bounce and friction; they
    go to sleep when still and wake when knocked. `bodiesAfterCut` gives each piece, however
    many, the solid's own motion plus a small push from the cut (apart, along the sweep, down
    the beam); a piece on both sides of the plane (`side` 0) gets no new face and no push. A
    piece is, to the others, its box cut down by the planes that made it (`cuts`), so the two
    halves of a cut meet exactly on the cut. They last `lifetime` seconds, at most `limit` (40)
    of those not yet fading at once (`lasting`; a crumb is born fading), holding at most
    `PIECE_BUDGET.triangles` (150,000) between them (`CutPiece.triangles`, from its mesh; a
    piece given none, as the tests' box port's, counts none and has no `triangles` key, so the
    state stays plain JSON): past either, the oldest go early, then the cut's own smallest.
    **A fast piece is not braked, nor lost through a block** (F8): nothing goes faster than
    `maxSpeed` (20 m/s) unless it was born faster (`Fragment.topSpeed`: a missile's halves fly
    on at its speed), and a step is taken in up to eight parts while a piece awake moves more
    than its radius in one (`subStepsOf`), so it meets a thin block it would have passed.
    Pieces block nothing: the player, enemies and shots pass through them, and enemies do not
    push them.
    **They turn as their shape says** (R8): a piece's moment of inertia is worked out from its
    mesh (`inertiaOf`, `engine/fragments.ts`, from each lump's second moments in `lumps.ts`),
    the whole tensor, and handed to the rules as `SolidShape.inertia` (`invInertiaOf`): a rod
    spins about its length, where as a box of its size it spun 45° off it. Nothing turns more
    easily than something `MIN_THICKNESS` (5 cm) thick would; a shape without one turns as a
    box of its size, as before.
    **Their knocks are heard** (R6): a contact closing faster than `FRAGMENTS.knockSpeed`
    (2 m/s) is a `Knock` (where, how fast, the lighter piece's mass), the hardest for each piece
    or pair a step, and `stepFragments` returns them with the pieces.
  - **In the step** (`stepGame`'s part 9, `stepLaser` in `lib/step/parts/laser.ts`), after the
    shots: the pieces move
    (`stepFragments`); the laser is switched; what there is to cut is gathered (`solidsOf`),
    and the beam is cast and followed across it (`sweepLaser`: `sweepBeams` → `meetBeam` →
    `traceStroke`); each cut is made at once (`makeCut`: the port's `slice` → `bodiesAfterCut`,
    from the thing's own motion → its kind's `cut` → `addFragments` → the port's `addPiece`),
    and the solids the rest of the step's beam can meet are the lasting pieces from then on
    (crumbs are not). **A cut a step at most** (`PIECE_BUDGET.cutsAStep`, phase 6): the rest
    wait in `LaserWeapon.queued`, each in the frame of what it cuts, and are made first in the
    steps after, the laser let go or not (the step gathers solids while any wait); one whose
    thing is gone meanwhile (shot down, a piece cut again) is dropped. A sweep across three
    enemies cuts them a step apart. An enemy cut goes through the damage resolver as a `cut`
    (`damageEnemies`, from `ENEMY_CUTTABLE`'s `cut`; see Weapons): down at once, all its health
    taken with no flash, `sliced`, so the view hides the body in favour of its pieces, and back
    whole at the respawn). They count for the score like any other.
  - **A piece cut again is replaced by what the cut leaves** (`removeFragment`, then as
    above). One under `scrapVolume` (12 L) that the beam only grazes burns away under it
    (`burnFragment`): otherwise it would shield whatever is behind it.
  - **How the beam looks is its weapon's `shot`** (`beamStyleOf`): `color` the glow and the
    light, `impactColor` the sparks where it lands, `width` the core; `CUTTER` is the same
    violet, for a beam with no laser to say.
  - **Giving the laser to someone else** (a drone, later): another `LaserWeapon` in the state,
    its own `castBeam` from its own muzzle, and another `createLaserBeam` with another
    `BeamStyle`. `sweepLaser`, the table of kinds, the slicer and the pieces are shared as
    they are.
  - **Its heat is seen** (`lib/heatLook.ts`, `engine/heatView.ts`; drawing only, no rule reads
    it): its muzzle glows orange as it heats past `HEAT_LOOK.glow.from` (0.45), brightest at
    full, so the heat building shows before it locks, and flickers while it is overheated. As
    it overheats it vents a burst of smoke, then smokes on as much as it is still hot, thick at
    first and thinning out as it cools, none once it fires again: each puff leaves the muzzle
    small and pale, grows, rises its own way, curls aside and greys as it fades. Only the
    weapon in her hand smokes and glows (put away, its puffs stay where they are and fade), not
    while she is down, and taken up again still overheated it smokes on with no second burst.
    Its time is the game's: slowed with it, still while paused. Seen in a browser on the yard
    (2026-12-17): the glow as it locked, a plume of smoke, a softer cloud cooling, then wisps.
  - **It is heard** (see Sound): `laserOn` and `laserOff` when the beam appears and goes, the
    `laserHum` loop in between (`hum(beamSwing(…))`: louder and higher the faster the beam
    swings), `laserCut` at the place of every cut, and `laserOverheat` as it overheats. A robot cut down still makes the usual
    `enemyDown` as well. The `laserSizzle` loop is where it lands (`sizzle`: none in the air,
    low on a block or the floor, louder and a little higher cutting into something), and
    `clank` is the pieces' knocks: louder the harder and the heavier (`clankLoudness`), at most
    five a second and three at once, the loudest first (`paceClatter`, `GameState.clatter`).
  - Nothing of it is in the editor but how often its beam may come on (its Firing), its heat
    (its Heat, `Tuning.heats`) and the beat of slow motion (see Slow motion): `LASER`,
    `FRAGMENTS`, `CUT_LOOK` and `BURST` are constants, the cut faces content.
  - **What it costs is measured, and its faults are pinned** (phase 0 of the slicer's plan).
    `pnpm bench:cuts` and the workbench's Cuts tab run one bench (`engine/cutBench.ts`) on the
    same seeded cuts, so a phone is timed on the computer's very work. Phase 1 made the same
    cuts cheaper: on an M1 Pro, the soldier (10,000 triangles) is cut in about 2.5 ms with
    0.4 MB of heap, and a ray meets it in 0.1 ms (11.5 ms, 21.8 MB and 0.6 ms before). Phase 2
    made every cut close, at the same cost. Phase 3 gave each lump a piece and ended a cut
    where the beam did, for about 1.5 ms more (4 ms median; the lumps 0.8 ms, the pieces'
    meshes 0.6 ms). Phase 4 changed no cut: the same pieces, at the same cost. Phase 5 marks
    the scars, about 0.4 ms a cut (the `marks` stage): 4.6 to 4.9 ms median, against 3.7 to
    3.9 on main the same day, for the same pieces. Phase 6 changed no cut of the bench's body
    (one mesh: nothing to join): 4.4 to 5.0 ms median, against 4.8 to 5.1 on main. The bench
    says what each cut leaves (`Pieces a cut (F1)`: pieces, on the
    far side, crumbs, lumps). The slicer's tests cut each test shape 1,000 times
    with either normal (`cutAgainAndAgain`: every piece closed, the volume kept, under one
    triangle in 200 with no area), and close a face in the plane (F2), a cut through a gap
    (F3), a star and a fold whose outlines cross themselves (F4, `prismOn`) and a face along
    straight runs (F5); the bench's tests cut every weapon's model across, leaving no more
    open edges than it came with. They record what it gives on a few shapes (`__snapshots__/`:
    a change to the slicer shows there, on purpose or not). F1 (a shin a piece, `legs`) and R2
    (a stroke across one arm of `tee` leaves the trunk whole, a sweep right across halves it)
    are ordinary tests now: no fault is held as an expected failure. A fault found later is
    pinned as an `it.fails`; **fixing it turns its test red**: make it an `it`.
  - **What a phone can carry** (phase 6 of the slicer's plan; `PIECE_DRAW_CALLS` in
    `lib/budgets.ts`, and what the rules hold the pieces to, `PIECE_BUDGET`, in
    `lib/fragments.ts`): a piece is one mesh, a draw call a material (its surfaces, then the
    cut faces): a soldier's top with the rifle in its hands is four, its legs two. 40 pieces
    may take `PIECE_DRAW_CALLS` (120: soldiers each cut once at the chest);
    `engine/fragments.test.ts` counts them, as `props.test.ts` counts walls (83 for its 40, and
    314 on main: a mesh a part, each drawn again for its shadow). On the low tier
    (`CreateGameParams.quality`, `lib/quality.ts`: unless a player picked another, the tier of
    a device whose main pointer is a finger, `(pointer: coarse)`) nothing casts a shadow: the renderer draws none
    (`renderer.shadowMap.enabled`). Elsewhere pieces do, twice the calls. Pieces
    hold at most `PIECE_BUDGET.triangles` (150,000, those not yet fading), and a step makes one
    cut (`cutsAStep`). Joining a piece's parts costs about 0.3 ms a cut of a soldier with its
    rifle. **The frame is not in the plan's budget yet** (under 150 calls with 40 pieces): in
    a browser, twelve soldiers swept at the chest left 40 pieces in 106 calls (398 on main, in
    154 meshes), and twelve soldiers alone took 150: ten draws each, its body, its mood light
    and its drawn rifle, seven meshes and a sight. Shadows were not what cost: the soldiers cast
    none, and turning them off saved 18 of 168. With the rifle drawn as one mesh (see Weapons) a
    soldier is four draws, twelve take 72, and 40 pieces leave the frame at 168: 102 the pieces,
    66 the rest. Nothing has been timed on a phone (which phone is open decision 5 of the plan), and
    `webglcontextlost` is not handled.

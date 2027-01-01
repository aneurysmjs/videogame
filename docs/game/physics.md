# Physics, the level, movement

Moved word for word from [CLAUDE.md](../../CLAUDE.md), which keeps the rules most tasks need.

- **The physics engine is Rapier** (`@dimforge/rapier3d-compat`, pinned at 0.21.0), behind a
  port like the laser's: `GamePorts.bodies`, a `BodiesPort` (`lib/bodies.ts`, pure: put a ball
  in, take a body out, push one, step; a step tells where every body is, `BodyState`, and what
  came against what, `Touch`, with how fast). `engine/physicsWorld.ts` is that port over a Rapier
  world. It moves the grenades (see Grenade launcher): balls that fly, bounce, roll and come to
  rest; and since 2026-12-20 the rockets (see Rocket launcher): capsule rods (`RodSpec`,
  `BodiesPort.addRod`) with continuous collision detection, pushed by their motors and turned by
  their fins (`BodiesPort.orient`), never touching who fired them (a contact hook, `ignoring`:
  the layers go by side, not by shooter). The pieces of a cut keep their own solver
  (`lib/fragments.ts`).
  - **One world a game, stepped by the step**: `createPhysicsWorld(rapier, { level })` lays the
    level as fixed cuboids (`levelSolids`: a floor whose top is y = 0, a wall past each edge,
    each block), with `PHYSICS.gravity` (the game's own 25, so everything falls alike, not
    9.81) and `PHYSICS.timestep` (`STEP`). `stepGame` steps it once a step, in part 7 (the
    projectile engine's `stepProjectiles`: the rockets and the grenades sent into it, then one
    step, with or without any), so slow motion and single steps
    stay the clock's. A body that should fall as on the Earth scales its gravity
    (`gravityScale`: a rocket's 0.3924 is 9.81 m/s²). `createGame` holds no rule of it.
  - **The people in it are movers** (`Mover`, `BodiesPort.place`): her (while up) and every
    enemy up, each as the box it is hit as, placed where the step has them before the world
    steps: a kinematic body each, moved there (or set there, for a jump over
    `PHYSICS.teleport`, a respawn), built again when its box changes, taken out when not given.
    They meet only what flies (`projectiles`), and a body touching one is told which
    (`Touched`: `level`, a `mover` by id, or another `body`).
  - **Rapier has no rolling resistance**: a ball keeps five sevenths of its speed as it starts
    to roll, so a grenade landing at 20 m/s rolled 15 m whatever its spin's damping.
    `BallSpec.rollingDrag` is its linear damping from its first touch on (none before, so its
    flight stays a true arc, and a lob lands within a few centimetres of where it was aimed).
  - **The step never asks the world about the level**: rays, sight, shots and blasts stay
    `lib/ray.ts`'s (and `castRay`'s, `lib/hitscan.ts`, built on it), exact on boxes and in 64
    bits. The world answers only for the bodies it
    moves: one owner for each question.
  - **Loaded apart, never waited for**: `loadPhysics()` imports Rapier with `import()` and
    starts it once a page. The `-compat` build carries its WASM inside its script, so Vite needs
    no plugin; it is a chunk of its own (4.34 MB, 1.65 MB gzipped), fetched by single-player's
    source (`engine/localSource.ts`) and never by the shell. A game starts without it and is given
    the port once it is in; one disposed meanwhile builds none; one that fails to load is a warning,
    and the game plays on.
    `dispose()` frees the world and its event queue (WebAssembly's memory is freed by hand).
  - **Collision layers** (`LAYERS`, `interactionGroups`, `interacts`): what a collider is and
    what it meets, as Rapier's 32 bits; two touch only if each meets the other. The map's edge
    is a layer of its own (`edge`, `LevelSolid.layer`): the people and the grenades meet it, the
    rockets fly over it. A body's own
    `restitution` and `friction` decide how it bounces and grips on the level, whose are 0 and
    1 (combined by Max and Multiply).
  - **Tested on the real world**: Rapier's WASM runs in Node, so `physicsWorld.test.ts` steps
    real worlds: the ballistic curve, rest and sleep on the floor and on a block, a touch told
    once with how fast it came in, a bounce by restitution, a ball at 120 m/s stopped by a wall
    10 cm thin, the map's edge, membership, taking out, the same steps twice giving the same
    world, freeing, the drag from the first touch on, a push (an impulse over the mass, waking a
    body asleep), and the movers (one met and named, one not met, moved, set across the map,
    built again, taken out). Rapier 0.21 stopped a ball at 1,500 m/s at that wall with CCD off too; it
    is on for what flies fast anyway (`BallSpec.ccd`). And what the debug view reads: its
    colliders drawn, back to the level's once 30 balls are taken out (`debugLines`), and every
    step heard until the hearing stops (`watch`).
  - **What it costs** (a browser, M1 Pro): started in 142 ms once fetched; an empty world on the
    yard steps in 0.013 ms. A ball with grip and no damping rolls on for ever: a body that must
    come to rest needs damping (`angularDamping`, `rollingDrag`). With grenades (phase 6 of the
    grenade launcher's spec, headless Chrome on the yard, 20 s with the trigger held): the
    world's step took 0.14 ms a step with the shipped launcher (one at a time), 0.19 ms at the
    editor's fastest (rounds 30, cooldown 0.1 s, reload 0.2 s: 9 at once), and 0.35 ms with
    them set to burst on a 4 s fuse (39 at once, 45 bodies with the people); in Node, 100 in
    flight on the yard stepped in 0.23 ms (median), and putting one in or taking it out cost 5
    to 13 µs. Nothing is pooled: a body is cheap to make and to free, and Rapier keeps its own.
  - **Nothing is left behind**: every grenade is taken out of the world in the step it bursts
    or is lost (`flyGrenades`), and a world is freed with its game. Measured on 2026-12-16: three
    minutes at the editor's fastest kept the heap at 33 to 34 MB, Rapier's memory at 1.31 MB,
    its bodies and colliders back to the level's and the people's at the end, and the scene's
    objects back to what they were; twenty games started and disposed made 21 worlds and freed
    20 (the one playing). Rapier's memory grows once to hold the most bodies it ever had (1.51
    MB for 45) and never shrinks: WebAssembly's memory cannot.
- **The level is shared data**: `world.ts` draws `level.blocks` and `physics.ts` collides against
  the same boxes. A level is a file (see Levels): add a block once, there, or in the
  workbench's Level tab. Enemy patrols live there too, and `validateLevel` says which patrol a
  moved block now blocks.
- **The map is laid out for fights** (`COVER` in `level.ts`, and the rows of cover in
  `content/levels/yard.json`): **walls** (too tall to see or shoot over, two ends to come
  round), **pillars** (hide one) and **barricades** (low enough to shoot over), about nine units
  apart in rows shifted against each other, so no long line of sight runs through and something
  to get behind is near wherever a fight happens. Enemies only take cover where there is some:
  thin the cover out and they stand in the open again. `validateLevel` checks that nowhere on
  the floor is further from something to hide behind than `ENEMY.farRange`, that a walker gets
  everywhere from the spawn, and that any two blocks either touch or leave a gap the enemies'
  grid has a cell in (a gap the player squeezes through and they cannot is a way out of every
  fight).
- **Movement has a little weight**: horizontal velocity accelerates toward what the keys ask for
  (`groundAcceleration`, full speed in ~0.1 s) and much more slowly in the air
  (`airAcceleration`), so a jump keeps its momentum. Hitting a wall zeroes the velocity into it.
- **She jumps, and once more in the air** (`MOVEMENT.airJumps`, 1; `stepPlayer`,
  `PlayerState.airJumps`): Space again before she lands is a second jump, on that step, whether
  she is rising or falling. It needs no drones: they are how it looks (see Drones), never what
  allows it.
  - **It is weaker than the first** (`airJumpSpeed` 7 against `jumpSpeed` 8.5): the two from the
    floor reach 2.43 units, under a wall's 2.6 (`COVER.wall.height`), so walls stay cover. A
    test holds the two numbers to each other: raise one and it says so. From a barricade she
    does get onto a wall.
  - **One a flight**: the count goes back to 0 when she stands on something. Walking off a ledge
    leaves it whole: a press within the coyote time is the ground jump, and the one in the air
    is still to come. With none left, a press is buffered for the landing, as before.
  - `jumped` is true for either jump (both sound the same), and `risingOnAirJump(player)` is
    true while she goes up on the second: the drones' cue.
- **Collision** is axis-aligned boxes resolved one axis at a time (x, z, then y). There is no swept
  test: it relies on one step's travel (≤ 0.67 units at max fall speed) being smaller than the
  player. Raise `maxFallSpeed` or speeds a lot and that stops holding.
  - **Touching is not overlapping** (`overlaps`): standing on a block is not being inside it, and
    nor is running into one by less than a nanometre (`OVERLAP_TOLERANCE`). Pushed out of a face,
    she is put half her width from it, and her box's side half her width from that, which can
    round a hair inside the block (`16 + 0.4 − 0.4` is `15.999999999999998`). Counted as inside,
    the next axis pushed her out of another face, or up onto the block's top: 7 of the yard's
    172 faces did it to her at the right step, alone or online
    (`physics.test.ts`, "stays at a face where pushing her out lands a hair inside the block").

# Explosions, the grenade launcher, the frag grenade and the C4

Moved word for word from [CLAUDE.md](../../CLAUDE.md), which keeps the rules most tasks need.

- **Explosions** (`lib/explosions.ts`, `engine/explosions.ts`, `lib/explosionLook.ts`; phases 3
  and 4 of the grenade launcher's spec): what a blast does, whatever burst, and how it looks.
  A rocket and a grenade each say where they burst and whose they were (`Burst`); the weapon's
  `BlastTuning` (a launcher's `launcher`, a grenade launcher's `grenade`) says how hard; the
  step makes each an explosion in part 7 and applies it. Neither knows the other: the next
  thing that bursts needs only a `Burst` and a `BlastTuning`.
  - **One door for bursts** (milestone 1 of the explosive system, 2026-12-31; `explode`,
    `lib/step/parts/blasts.ts`): everything one burst does, whatever burst. Its sound; then,
    for a weapon with a blast, the explosion kept to be drawn and the `exploded` event; its
    blast and square hit in one `resolveDamage` call, with the throws; the shoves of the pieces
    and of the bodies in the physics engine's world. Part 7 calls it for each burst of the step
    in turn, each on what the one before it left (someone the first fells is not in the
    second's). Its blast is found by its weapon in one table of every weapon that has one
    (`WeaponTables.blasts`, `lib/step/tables.ts`, read with `blastOf`; the physics debug view
    reads the same), not among the projectiles: what bursts need not have flown. A new part of a
    weapon's file that bursts is added to `weaponBlast` (`lib/weaponRegistry.ts`), and the table
    has it. What burst without flying is given to `stepBlasts` (`herBursts`: the charges
    she set off, then a grenade cooked too long in her hand) and goes through the same door, after
    what flew. Each `Burst` has the `id`
    of what burst, which its shrapnel is turned by.
  - **Damage falls off from the centre** (`blastShare`): all of `blastDamage` there, down to
    `edgeDamage` of it at `blastRadius`, measured to the nearest point of someone's box, and
    nothing past it. The throws and the pushes fall off with it. Evenly, unless the weapon's file
    says otherwise with either of two optional fields (the frag grenade has both): `innerRadius`,
    metres of all of it before it starts to fall (0 when absent), and `falloff`, the curve from
    there, `linear` (when absent) or `quadratic` (one minus the square of the way out: three
    quarters left half way, with an edge of 0). An inner radius at the radius or past it is all
    of it out to the radius, and a radius of 0 reaches only its centre. With neither, the
    numbers are to the bit what they were. The editor has them for a weapon whose file gives both
    (`blastShapeOf`, `Tuning.blasts`), so nothing it saves gives a launcher a part its file did
    not have; `contentProblems` (`blastProblems`) refuses an inner radius below 0 or past the
    radius. It is in points of health for everyone: off her 100, and off an enemy's own
    `health` (a soldier's 75), through the damage resolver (`resolveDamage`, see Weapons: one
    call a burst, its square hit and its shrapnel with it). Before phase 8 of the weapon spec an enemy took it
    in hits, one for every 25.
  - **It takes as much as it sees** (`exposureOf`): three lines from the burst up the middle of
    each box, to the legs, the middle and the head (`EXPLOSION.sightLines`); the damage and the
    throw are the share no block crosses. A wall hides all of someone, a barricade (1 m) the
    legs and middle of someone behind it, so a blast on the far side of one takes a third.
    Before phase 3 one line went to the middle, and a barricade hid all of anyone. The lines are
    `lib/ray.ts`'s, not Rapier's: the step never asks the world about the level (see The
    physics engine). `sightLinesOf` gives them, each clear or not, and an explosion keeps who it
    could reach as it went off (`Explosion.among`, the step's own list): nothing in the rules
    reads it, the physics debug view draws those lines.
  - **People are thrown at a speed** (`Wound.knock`, `knockback`), whatever they weigh: her
    (`knock`) and the enemies (`throwEnemies`), as their damage falls off. They are no dynamic
    bodies, and the speed is how a throw feels, tuned as one.
  - **What moves freely is pushed by an impulse** (`blastShoves`, `blastPush` in
    newton-seconds): the pieces of what was cut (`heftOf`: their volume at
    `FRAGMENTS.density`, a body's, so a soldier of some 103 L weighs 103 kg; `shoveFragments`)
    and the grenades in the physics engine's world (`BodiesPort.push`, from the world's next
    step on). Away from the burst, straight up from one right at it, only if it sees the thing's
    middle; it adds the impulse over the thing's mass, so a heavy piece barely moves and a light
    one flies, but nothing faster than `EXPLOSION.maxThrow` (20 m/s) at the centre, as much
    less further out as the damage: a crumb or a grenade beside it is not shot off at hundreds
    of metres a second. Before phase 3 every piece was thrown at `blastPush` m/s whatever it
    weighed.
  - **Kept while it is drawn** (`GameState.explosions`, `addExplosion`, aged by
    `ageExplosions` on game time and let go after `EXPLOSION.shown`, 2.5 s: a grenade's smoke).
    Nothing in the rules reads them, so keeping them longer changes no fight; pause, slow motion
    and single steps hold what is drawn, and the view keeps nothing of its own.
  - **A grenade's blast has a look of its own** (phase 4; `blastLook`, pure and tested: every
    flame, spark and puff from the explosion's id and age, rolled with `chance`). A white flash
    (0.12 s), flames spreading out and up from its centre to `BLAST_LOOK.fireball` of its radius
    and cooling from white through its weapon's `shot.color` and `impactColor` to an ember,
    sparks flung out and falling as streaks, and a shockwave ring running over the ground out
    to the blast's radius, so it shows how far it reached: all over by `BLAST_LOOK.fire`, the
    spec's 1 s. Its smoke, born from the fire, rises, swells and thins until 2.5 s. Its colours
    are its weapon's shot colours, not content of their own (decided with the owner: a look in
    the definition when the two launchers need to differ by more than that).
  - **Drawn in three draw calls, however many go off** (`engine/particles.ts`: one instanced
    quad a layer, each copy placed, sized, tinted and faded by attributes, shaped in its shader,
    fogged): the flash and sparks added up, the flames and smoke mixed in and drawn back to
    front (added up, a dozen flames came out white in daylight), the shockwave and a glow lying
    on what it burst over (`groundBelow`: the floor or a block's top, 3 cm above it, or they
    fight it for pixels). Nothing is made per blast; the layers are made with the view. A frame
    with a blast going off took about 6 more draw calls in a browser (100 to 106 or so).
  - **Its shader is nodes** (phase 2 of the rendering plan; `engine/nodes.ts`, see
    [docs/game/content.md](content.md)'s "What is drawn as nodes"): where a corner of a copy
    goes (facing the camera, stretched along its streak, or lying flat) and its colour there
    (a soft disc or a ring), written once for each kind of layer (`shaderOf`: added up or
    mixed in, facing or flat). three.js makes a program for each set of nodes, so the layers of
    a kind are given the same ones and share a program, as they did. A layer is one draw, both
    its sides (`forceSinglePass`: three.js would draw a see-through material's back, then its
    front). three.js writes a layer's shader, in JavaScript, the first time the layer is
    drawn: 0.6 to 1.3 ms on the frame of its first particle, where it only looked a program up
    before. The views that draw through `createParticles` know none of it.
  - **Its particles are still placed in JavaScript** (phase 6 of the rendering plan,
    2026-12-28). The plan was to move an effect's particles to the vertex shader wherever the
    benchmark showed what they cost the page. Each view was timed on its own (the Benchmark
    tab's Time each view; Medium, the cap off, mains power, three runs each). A frame of the
    heavy stage, median then 95th percentile in microseconds, for eight players and then for
    one: the blasts 135 and 235, then 20 and 105; the rockets with their smoke 70 and 115,
    then 15 and 40; the grenades with theirs 40 and 95, then 5 and 30; the backblasts 40 and
    70, then 5 and 30; the hot barrels' smoke 70 and 100, then 10 and 25; the laser's beam
    with its sparks 45 and 95, then 5 and 60. Together that is 0.4 ms of the 4.6 ms a frame
    of eight players takes there at the median and 0.06 of one player's 1.6, where the
    budget's line is 8 at the 95th percentile (6.5 and 3.1 there). So no effect was moved: it
    would move no line of the budget and no count, a kind of layer being one draw already.
    The views' time by what is drawn is in the benchmark's report now, to ask again when a
    scene has more of them.
  - **Under the picture's tone curve a glow is screened, not added** (phase 1 of the rendering
    plan; `engine/particles.ts`). A layer's shader ends as a classic material's does (`drawn`):
    through three.js's tone mapping, into the screen's colours, then fogged, so a particle goes
    through the curve as a lit surface does (before phase 1 the curve passed its shader by, and
    a blast was what clipped). What is mixed in is mixed toward the fog's colour; what is added
    up only thins into it, since added fog would glow. Added up, glows would still pass white
    once summed, on a canvas of 8 bits. So under a curve a layer that adds is screened
    (`CustomBlending`: one, and one minus the colour drawn, so each covers what is left to
    white of what is behind it), switched as it is drawn (`onBeforeRender`: the canvas and the
    scope's lens have the curve, any other target has not). Screened over sunlit ground a glow
    showed about half as much as added, and a blast read as dust: so half as much again of it
    is laid on (`SCREENED_GLOW`, 1.5), its colour its own. With no curve (the look's `none` at
    an exposure of 1) it is added as it always was, to the pixel.
  - **Room for the most the editor asks, the youngest first** (`BLAST`'s `bright` 256, `clouds`
    512, `ground` 32; phase 6). A blast is 21 bright, 28 clouds and 2 on the ground; at the
    editor's fastest (rounds 30, cooldown 0.1 s, reload 0.2 s) up to 27 go off together, and on
    the yard they asked for 187, 429 and 15. With room for 160 and 256 the oldest were drawn
    first and the newest dropped (100,514 clouds in 20 s, a new blast drawn without its fire);
    now the youngest are drawn first, so what a full layer drops is old smoke, and at the
    editor's fastest nothing was dropped (432 clouds at most, 195 bright).
  - **Its light is the game's pool's, made at the start, dark when unused**
    (`engine/lightPool.ts`: adding a light recompiles every material, so none is added per
    blast). Each lit blast offers the pool a light, in its fire's colour, fading in 0.45 s;
    the youngest are lit, as many as the tier gives blasts (`Quality.lights.blasts`, 2 on
    medium and high; `pickLights`, `lib/lightPool.ts`). A rocket's flame and the laser's beam
    are lit from the same pool. **None on the low tier**: each point light is worked out for
    every pixel of every lit surface, even at intensity 0, and the glow on the ground stands
    in for it there. See [content.md](content.md)'s "Light and shadow are a tier's".
  - **A rocket's looks the same** (since 2026-12-20, the owner's "make the explosion real"): its
    flash, fire, sparks, smoke, shockwave, glow and light, at its own radius (3.5 m) and in its
    own weapon's colours, and it shakes the view as a grenade's does. Before, it was a fireball
    in its `impactColor` and a core in its `shot` colour, swelling and fading over 0.7 s, with
    no light and no shake; that code (`createFireballs`) is gone.
  - **A blast opens away from what it went off against** (`facingAt`, worked out once a blast
    by the view, beside `groundBelow`): up off the floor or a block's top, out from a wall's
    face it went off within `BLAST_LOOK.against` (0.5 m) of, out of a corner, up in the air.
    Its fire, sparks and smoke are thrown out on that side (`opened`), its smoke still rises
    and its sparks still fall. Before, every blast opened up, so one on a wall lost half its
    fire and smoke inside it (a rocket's, since they burst at the nose). On the floor it is
    the blast it always was (a test holds it).
  - **Tested** (`explosions.test.ts`): the falloff, with an inner radius, along both curves and
    at their limits, the sight lines through a wall and over a
    barricade, wounds and throws as much as is seen, impulses over the mass, the cap, up at the
    centre, nothing behind a block. In the step (`game.test.ts`): a grenade lying in a blast is
    pushed away in a real Rapier world and does not burst, a light piece flies faster than a
    heavy one, and someone in two blasts of one step takes both and goes down once.

- **Grenade launcher** (`lib/grenades.ts`, `engine/grenades.ts`,
  `content/weapons/grenade-launcher.json`; built in phases from the owner's spec, all six): a
  weapon with a `grenade` (a `GrenadeTuning`) lobs grenades, which the physics engine moves (see
  The physics engine).
  - **Hold, let go, and a salvo falls on a circle** (its file's `salvo`, a `SalvoTuning`;
    `lib/salvo.ts`, pure; `GameState.salvo`). A grenade launcher without a `salvo` fires a
    grenade at the crosshair as fast as its fire's `rate` while the trigger is held (its `mode`
    is `automatic`), as this one used to; the
    tests still play with one (`TEST_GRENADE_LAUNCHER`).
    - **Charging** (`stepSalvo`): held, the circle's middle goes from `minRange` to `maxRange`
      of her over `chargeDuration`, evenly, and stays there. Only the range is charged. It is on
      the vertical line through the crosshair (`targetAhead`), however high or low the camera
      looks, on top of what stands there, and no further than the map's edge. The crosshair gives
      it its way, not its distance. She faces it, and the weapon points up the arc to it.
    - **Let go of, everything is settled in that step**: the circle, and a point for each grenade
      (`impactPoints`: `count` of them, or the rounds left, spread evenly over `radius` as a
      sunflower's seeds are, the whole turned by a roll of the seed, so a test replays it). The
      first leaves then and the rest `interval` apart, each up its own arc from wherever her
      muzzle is by then. **The nearest goes first**: sent after a further one, it caught it up
      and the two burst 0.01 s apart.
    - **Only the player lets go** (`Trigger.released`, `lib/mouse.ts`): the button taken away
      (Escape, another window, a cancelled pointer) calls a charge off and sends nothing, and so
      do another weapon, going down, and R, which reloads. On its way out a salvo ends only with
      another weapon or going down: the trigger and R do nothing, so one is never two. After it,
      nothing charges until its fire's `rate` allows another after the last grenade (75 a
      minute: 0.8 s), or the magazine is in. A launcher with a salvo fires on a `charge` (`fireProblems`).
    - **Its grenades do not throw one another off** (`Grenade.steady`, until one touches
      something): the blast of the first pushed the ones still flying up to 2.4 m off their
      points. Any other blast pushes them as before. Measured on a real world: each bursts within
      0.11 m of its point, 0.15 to 0.25 s after the last.
    - **What is drawn is what would be sent** (`Targeting`, worked out in the step from the very
      `lobShot` a grenade leaves on; `createTargetingView`): the arc is `arcAhead`'s, to the first
      block in its way or the ground, and only while it charges; the circle lies flat on the floor
      and on the top of each block it reaches, cut to their edges and the map's, shows faintly
      through what is in front, and stays until the last grenade has left. Its colour goes from
      the shot's `color` to its `impactColor` with the charge. One sheet of points draped over the
      blocks hung down the walls like a curtain: it is a disc a surface instead. It decides
      nothing: the physics engine flies the grenades.
    - **The low arc stays low**: near `minRange` it is almost flat, so a wall (2.6 m) close in
      front stops it, and the preview shows it stopping there. A slower shot (the weapon's
      `speed`) climbs higher, and reaches less.
    - **Online**, matches have no shooting yet. A salvo takes only the trigger and the aim ray, in
      the step, so a server running the step decides its range, points, rounds and blasts itself;
      nothing of the view goes back into the rules.
    - `contentProblems` (`salvoProblems`) refuses one on a weapon with no grenades, its nearest
      past its furthest, a circle whose far side is out of the grenades' reach, and more grenades
      than the magazine holds.
  - **Who carries one**: a character only (Alice, the one there is), when her loadout has it (the third weapon of her
    `arsenal`, on the key her pick puts it on; key 3 in the arena, which plays all four: see
    Weapons, "Her loadout"), held where she holds her gun (her `hold`, `heldAt`).
    `contentProblems` refuses a weapon of her loadout that is no weapon, a weapon with both a
    `launcher` and a `grenade`, and an enemy carrying one. Until phase 1 of the loadout key 3 was
    a field of her own (`grenadeLauncher`), refused when it fired no grenades.
  - **It lands where it is aimed** (its salvo's point; without a salvo, the crosshair):
    `lobShot` sends it from her weapon's muzzle on the low arc of the two that reach that point
    at its weapon's `speed` (`lobVelocity`, under `PHYSICS.gravity` times its `gravityScale`), the
    weapon pointed up that arc (`GameState.aim`, `GRENADE.aimAlong` up it), not at the point under
    it. One out of reach goes at 45° and falls short. `inherit` adds that share of her own going
    over the floor (0: none). It fires as its magazine allows, and only once the physics engine is
    in: before, nothing fires or charges, and no cooldown nor round is spent.
  - **Its magazine** (its file's `magazine`, `lib/magazine.ts`, its record in
    `GameState.weapons`; phase 5): 6 rounds, reloaded whole in 2.5 s, with no spare rounds to run out of (its file has no
    `reserve`: see Weapons). A grenade spends
    a round; the last sets it reloading at once, and so does taking it up empty; R starts a
    reload while it is not full. Nothing fires while it reloads (and the weapon is aimed at
    nothing, so the reload is drawn), and full again it fires, or begins to charge, in that same
    step if the trigger is held. A trigger pressed on it empty clicks (`dryFire`). Putting it away calls a reload
    off, its rounds kept (no reload runs in her pocket), and so does going down; she comes back
    with every magazine full, as a game starts. Only her
    weapons have one: `contentProblems` refuses a magazine on a weapon an enemy carries (they
    never reload). Rockets have none.
  - **Its recoil** (its file's `recoil`, `lib/recoil.ts`; phase 5): only seen. The weapon jumps
    back 8 cm in her hands and its muzzle tips up 8° (on game time, see Weapons), the view tips
    up 1.5° (on real time, see Camera), all back in 0.25 s; her aim, and so where the next
    grenade lands, never moves, and neither does she.
  - **A grenade's life** (`Grenade.phase`): made by the shot (`created`), put into the world as
    the same step's grenades fly (`flyGrenades`, the projectile engine's body motion, see
    Weapons: a ball, `ballOf`, with continuous collision),
    moved by it (`active`: the state keeps a plain copy of where the world left it), then burst
    or lost, taken out of the world and the state in that one step, so nothing bursts twice. It
    meets the level and the enemies, never her nor another grenade (`grenadeMembership`).
  - **When it bursts** (`detonation`, `burstsOn`): `impact`, on the first thing it touches;
    `bounce`, on an enemy it touches, bouncing off the level; `timed`, bouncing off everything;
    and any of them when its `fuse` runs out. One that touches the level and an enemy in the
    same step and bursts on both hits the enemy square (`Burst.struck`), whichever touch the
    world lists first (phase 8 of the weapon spec: before, the first touch won, and a square hit
    could be missed). A square hit adds its weapon's `damage` (25) to the blast, on that enemy. Under `GRENADE.lost` it is lost and nothing
    bursts. A knock it does not burst on, harder than `GRENADE.knockSpeed`, is heard
    (`grenadeBounce`, as loud as `clankLoudness` says).
  - **Its blast is an explosion, as a rocket's is** (see Explosions), its radius, damage,
    push and knockback the grenade's own: 100 at its centre down to nothing at 6 m, from
    everyone in it as much as it sees of them, her too; 800 N·s pushing the pieces and the
    other grenades. It has a look of its own (phase 4, see Explosions): flash, fire, sparks,
    smoke, a shockwave out to its radius, a light, and the camera shaken (see Camera).
  - **Seen and heard**: `createGrenadeView` draws each between the world's last two steps,
    turned as the world turned it (so one rolling is seen to roll): a ball in its weapon's body
    colour, a band in its accent, a light in its shot's colour blinking quicker as its fuse runs
    out. **A launcher's grenades are copies of three instanced meshes** (phase 6: shell, band and
    light, made with room for 8 and twice that as more fly), so forty cost the draw calls one
    does: four with the shell's shadow. A mesh a grenade, as before, cost four each: 39 at once
    took the frame from 111 draw calls to 265; instanced, 120. **In flight it leaves a smoke trail** (`lib/trail.ts`): a puff every 0.4 m it is drawn
    going while faster than 5 m/s (none rolling or at rest), each growing, rising and fading
    over 0.6 s, from a pool of 96 in one draw call; a grenade gone takes its trail with it, its
    puffs fading in 0.15 s. `grenadeLaunch` is its own recording (`grenade-launcher-shot.mp3`,
    the owner's). Its blast is still the rocket's `explosion` and its bounce the pieces' clank,
    and its reload's `reload`, `reloaded` and `dryFire` are made stand-ins (see Sound): the
    owner will give recordings later. **The HUD's slot 3** (`WeaponBar`) shows its rounds left
    of those it holds (`5/6`, and a pip each, those left lit), and while it reloads, how far
    (a bar, in twentieths); Help (`ControlsList`) says what R does, and how the salvo is fired.
  - **Many at once** (phase 6): each has its own id, is in the world exactly while it is in the
    state, bursts once, and never meets another. `game.test.ts` fires one every tenth of a
    second from a magazine of 30, set to burst on a 2.5 s fuse (some 25 in the world at once),
    and holds every step's world to the state, every blast to one grenade, and the world to the
    level's colliders and the people's at the end; `engine/grenades.test.ts` steps the game on a
    real world and holds every grenade drawn, at the end of the frame's way, to where the world
    has it, and at its start to where it had it a step before.
  - **Its numbers stay as they are** (phase 6, the owner's call): measured from her normal view,
    a grenade bursting 3.8 m ahead takes 44 of her health, 5.3 m ahead 18, 8.6 m ahead none. The
    6 m radius is kept.
  - **Tuned in the editor** (phase 5; Weapons, the grenade launcher picked): its Magazine
    (rounds, reload time), its Recoil (kick, muzzle climb, view kick, settles in), its Aim
    (aim speed, 0.9 of the mouse's since phase 9 of the weapon spec, `Tuning.aims`), its Salvo
    (nearest, furthest, charge time, circle radius, grenades, gap) and its
    Firing (its fire rate, `Tuning.fires`), Grenades (fuse, bounce, and the blast's five, as a
    launcher's rows:
    `Tuning.magazines`, `Tuning.recoils`, `Tuning.salvos`, `Tuning.grenades`). How it goes off (`detonation`)
    and the ball (radius, mass, friction, gravity, damping, drag, inherit) stay its file's.
    Export and Save to project write them back to `weapons/grenade-launcher.json`.
  - **Done when it held**. The salvo, in headless Chrome (M1 Pro, a scratch page mounting
    `GameView`, her untouchable): held, the circle went out from 9 m to 20 m, gold to orange, and
    stayed there held on; let go, the six left one after another, slot 3 counting down, and burst
    across it in turn. 1 and Escape while it charged spent no round, and a click during a salvo
    sent no other. Zoomed in on at 20 m as she walked, the circle did not flicker. Holding it cost
    one draw call more and about a millisecond of a frame, and twelve salvos in a fight left the
    scene's objects and textures as they were. The phases before it, when it fired at the
    crosshair, in a browser on the yard: 3 put it in her hands, a click lobbed a
    grenade onto the floor under the crosshair some 5 m off, seen in flight with its shadow,
    and it burst there 0.2 s later in a 6 m fireball, both sounds played; held, it fired every
    0.8 s. In tests on real worlds a lob lands within 6 cm of its point (to 20 m), one set to
    `bounce` bounces off a wall and bursts on its fuse, one set to `timed` rolls some 3 m and
    is still a second after it lands. Phase 4, in headless Chrome on the yard: a grenade left a
    faint trail in flight that faded 0.15 s after it burst; the blast flashed white and lit the
    wall behind it, its fire spread orange with sparks streaking out, its ring ran over the
    floor, and its smoke rose grey to 2 s and was gone by 2.5 s; one pool light was lit, none on
    the low tier, where the glow and the ring drew on the floor. A rocket on key 2 still burst
    as its fireball, with no light. The shake was measured as in Camera. Phase 5, in headless
    Chrome on the yard (a scratch page mounting the admin's game, her untouchable): the
    trigger held, six grenades left 0.8 s apart and slot 3 counted down from 6/6 to 0/6; the
    last set it reloading at once, with its sound, nothing left it for 2.5 s while the bar
    filled, and it was full and fired again in one step, the trigger still held. R with five
    left filled it in 2.5 s. 1 a second into a reload called it off, the rounds kept, and no
    reload ran with the gun in her hand; taken up empty, it reloaded from the start, and a
    click on it then clicked dry. Seen from her side (the drawn camera moved, in that page
    only), the weapon was let down and turned across her, her left hand back at the breech,
    half way through a reload, and on a shot it jumped back with its muzzle tipped up, then
    was where it had been aimed. The view's kick was measured as in Camera. Rounds raised to 8
    in the editor's Magazine part showed 6/8 on slot 3 at once, and R then filled it to 8/8.
    Phase 6, in headless Chrome (M1 Pro, a scratch page mounting `createGame`, her
    untouchable, 20 s with the trigger held): at the editor's fastest, 9 grenades at once, the
    frame at 129 draw calls at most (138 before), no particle dropped (100,514 before); set to
    burst on a 4 s fuse, 39 at once and 120 calls (265 before). Three minutes of it left the
    renderer's textures at 23 (86 before) and the scene's objects where they were. The
    physics debug view, on the arena: a blast drew its centre, its reach and its three rings,
    green lines to her and a red one to a soldier behind a barricade; grenades in flight drew
    their paths, velocity arrows and arcs ahead, those piled at a barricade their contacts and
    normals, over the level's colliders and the people's boxes; on the yard, seen from the
    side, one grenade's path, arrow and arc over a wall. In the workbench's Arena (a scratch
    page mounting `Workbench`), its Debug switch drew it over the game with its legend, and a
    grenade's blast its reach and rings. The admin's toolbar button at `/` was not tried in a
    browser (it needs an admin signed in): `EditableGame.test.tsx` holds it.

- **The frag grenade: thrown by hand** (`lib/throw.ts`, `lib/shrapnel.ts`,
  `lib/step/parts/throw.ts`, `content/weapons/frag-grenade.json`; milestone 2 of the explosive
  system, 2026-12-31): a weapon with a `grenade` and a `throw` (a `ThrowTuning`: `loft`, `cook`).
  The grenade is a launcher's in every way once it has left her hand: `launchGrenade`, the physics
  engine, `timed`. What is new is how it leaves, and its `shrapnel`.
  - **Hold to aim, let go to throw** (`stepThrow`, pure). It fires on a `charge`, and the seconds
    she has held it are her weapon's record's (`WeaponState.charge`), as a charged shot's are, so a
    reload, a switch and going down call it off with no rule of their own. It begins on a press
    only: a trigger held through a wait begins none, and a second throw takes a second press. Let
    go of (`Trigger.released`), it leaves in that step and spends a round. The button taken away
    (Escape, another window) calls it off and spends nothing. It is refused while its rate's wait
    runs, while the next is taken in hand, in a switch, and before Rapier has loaded.
  - **Along the crosshair, turned up by `loft`** (`lofted`), at its weapon's `speed`, with
    `inherit` of her own going over the floor (`throwVelocity`). It leaves from where the grenade
    is drawn in her hand, pulled back to her side of a wall she stands against (`throwFrom`):
    her arm reaches further than she stands off it, and it would be thrown through.
  - **The arc is the throw** (`landingOf`, `flightAhead` in `lib/grenades.ts`): worked out each
    step from the very velocity it would leave with, so it follows her as she moves and turns. It
    ends at the first thing the ball would touch (its `radius` allowed for): the floor, a block,
    someone, or the map's edge. The bounces are not predicted. It is drawn by the salvo's view
    from the same `Targeting`, whose `radius` of 0 means no circle: dots, and a larger one where
    it lands. On a real Rapier world the grenade passes within 5 cm of the arc's end in all eight
    cases tested (level, up, down, running, strafing, a wall, a block's top, a person).
  - **Cooking** (`cook`; built, shipped off): the fuse runs from the press, and it leaves with what
    is left. Run out in her hand it bursts there, in the very step a thrown one would have, spends
    its round and hurts her.
  - **Shrapnel** (`ShrapnelTuning`: `count`, `damage`, `range`): `count` rays spread evenly over a
    sphere (`sphereRays`), turned by a roll of the game's seed and the burst's id, so a game
    replays. Each is a `castRay` against the blocks, the floor and everyone's boxes, out to
    `range`, and takes `damage` off the first person it meets, her too; Rapier is never asked. They
    join the blast in the burst's one `resolveDamage` call as the kind `shrapnel`, so someone both
    reach goes down once. Where each ended is kept on the explosion (`Explosion.shrapnel`), read
    by no rule: `shrapnelTracers` draws them as tracers for 0.08 s, copies of the game's bars. No
    bodies and no meshes. They are not "fragments", which are the pieces of what the laser cut.
  - **Its numbers**, tuned from a scripted game. Looking level it first lands 11.8 m off after
    0.59 s and bursts at rest 15 m off; the furthest landing is 17.7 m, looking 30° up. The blast
    takes 100 out to 1.5 m, 90 at 3 m, 64 at 4 m, 22 at 5 m (from the burst to the middle of
    someone standing; it is measured to their box). Of its 48 pieces, on someone standing in the open:

    | Metres off | Pieces that hit, on average | Damage, on average |
    | ---------- | --------------------------- | ------------------ |
    | 2          | 1.45                        | 29                 |
    | 4          | 0.36                        | 7                  |
    | 5          | 0.21                        | 4                  |
    | 8          | 0.08                        | 2                  |
    | 12         | 0.04                        | 1                  |

    So the blast does the work close by, and shrapnel is luck past it.

  - **One in her hand and three spare** (its magazine: 1 round, 1 s to take the next, a `reserve`
    of 3): the one shipped weapon with a `reserve`, so the one that can run out. Going down and
    coming back gives them all back. While it is away and the next not yet in hand, her hands are
    drawn empty (`thrownAway`).
  - **She throws it with a clip of its own** (`throw.glb`, an underarm throw): the wind-up while the
    trigger is held, the swing as it is let go of. See [models.md](models.md)'s "A throw is laid
    over the others".
  - **It is quiet**: no `playerFired`, no muzzle flash, and no enemy hears the throw (they hear the
    blast). `grenadePin` as she takes aim and `grenadeThrow` as it leaves are stand-ins, sounds
    the game already had.
  - **Who carries one**: Alice and Moltar have it at the end of their `arsenal`, in no loadout of
    their own, so the Arena's four keys are as they were. No enemy and no drone may
    (`enemyWeaponProblems`, `droneWeaponProblems`: grenades and shrapnel are a character's).
  - `contentProblems` (`fireProblems`) refuses a throw whose fire is not `charge`, one with no
    grenade, one beside a salvo or a charge, and shrapnel on a weapon with no blast.
  - **Tuned in the editor**: Throw (Loft), Shrapnel (Pieces, Damage, Range) and Blast (Inner
    radius, and its Falloff, picked), after its Grenades. Whether it cooks is its file's.
  - **Online**: nothing yet. A throw takes only the trigger and the aim ray, in the step, as a
    salvo does.
  - **Tested** (`throw.test.ts`, `shrapnel.test.ts`, `step/parts/throw.test.ts`, on fixtures and a
    real Rapier world): it bursts on its fuse and bounces the same twice, the arc's end, the arc
    following her, every refusal and call-off, cooking, the same rays for the same roll, a wall
    stopping them, one going down once, and a game through JSON.
  - **Seen in headless Chrome** (a scratch page mounting `EditableGame`, frozen enemies, her
    untouchable, on the yard): held, the dots ran from the ball in her hands to a bright one and
    followed her as she strafed and turned; let go, it passed 3.4 cm from where the arc ended (on a
    block's side), bounced twice and burst 149 steps later (its fuse is 150, the throw's own step
    counted), its streaks out every way; the slot read 1/1 +3, then 0/1 +3 filling, then 1/1 +2.

- **The C4: planted by hand, set off with F** (`lib/planted.ts`, `lib/step/parts/planted.ts`,
  `engine/planted.ts`, `content/weapons/c4.json`; milestone 3 of the explosive system,
  2026-12-31): a weapon with a `plant` (a `PlantTuning`: a blast, with `reach`, `place`, `arm` and
  `expires`, seconds or `null`). It has no grenade, so nothing of it flies and Rapier is never
  asked about it: planting is `castRay` on boxes.
  - **Hold to see the spot, let go to plant** (`stepPlanting`, pure), as the frag grenade is held
    and thrown: the seconds held are her weapon's record's (`WeaponState.charge`), it begins on a
    press only, let go of (`Trigger.released`) it is planted in that step and spends a round, and
    the button taken away calls it off and spends nothing. Its fire's mode is `single`: `charge`,
    the mode and the part, are the PTR41's.
  - **Where** (`plantSpot`): the first block face, floor or enemy the crosshair's ray meets past
    her, however far. She may plant there when it is within `reach` of her eyes (`PLANT.eyes`,
    1.62 m up) and no block stands between them and a point 6 cm off its surface (`PLANT.proud`).
    So a spot at the very edge of a face, just out of her eyes' line, may count as seen. On the
    sky there is no spot.
  - **Refused, with a click and nothing spent**: out of reach, out of sight or on the sky, as she
    lets go; at her cap, in its cooldown or in a switch, at the press.
  - **Green or red** (`Targeting.spot`; `createPlantSpotView`): a ring lying on the surface, filled
    green where letting go would plant, red and struck through where it would not, so it is not
    told by its colour alone. It is interface (`asInterface`), so the passes leave it as it is.
  - **What it sticks to** (`PlantedOn`): on the level it keeps a point and its face's normal; on an
    enemy, the enemy's id and a place and a normal in the enemy's own frame, turned with it every
    step (`followed`).
  - **Her cap is hers** (`carries.charges`, 1 for Alice and for Moltar): it counts what is planted,
    apart from her rounds.
  - **Its life** (`GameState.planted`; `plantPhase`): `placing` for its `place` seconds, `attached`
    for its `arm`, then `armed` for good. Each is made with an id and ends once, by the projectile
    engine's own `launchProjectile` and `endFlight`. It is gone with no burst when the enemy it is
    on goes down or is respawned, and when it `expires`, which comes before F in one step.
  - **She goes down, and all of hers burst** (the owner's call, 2026-12-31), armed or not
    (`burstPlanted`, without `armedOnly`), in the step after the one that felled her: she may be felled once the
    step's bursts are done (part 10). What they down counts for her.
  - **It never runs out: it has a cooldown** (the owner's call, 2026-12-31). Its magazine is one
    round with no `reserve`, and its `reload` (5 s) is the cooldown (`recharge`,
    `lib/weaponState.ts`): it begins once her hand is empty and she has room for another under her
    cap, so with a cap of 1 as the charge planted bursts or is gone. It runs whatever she holds,
    putting the C4 away does not call it off (`WeaponContext.recharges`), and R does nothing.
    `reloaded` is heard as it ends, and its slot fills meanwhile. Coming back from being down
    gives her one at once.
  - **F sets off every armed charge of hers in that step** (`GameInput.detonate`,
    `KEY_BINDINGS.detonate`), whatever she holds, while she is up; one not armed yet stays. Once a
    press, a held key's repeat ignored. Each is a `Burst` given to `stepBlasts` (`herBursts`), its
    blast found by `weaponBlast` like any other's. A blast neither sets off nor pushes another
    charge. With some planted and none armed, F clicks; with none planted, it does nothing.
    The charges step before the weapon in her hand, so her cooldown begins in the step it is set
    off.
  - **It bursts 6 cm off its surface**, or the block it is stuck to would hide everyone from it.
    One on an enemy that has turned it into a wall bursts at the enemy's middle, as high.
  - **Its numbers**, and why: `reach` 3 m, an arm's length and a step (the floor out to some 2.5 m
    ahead), so putting one on an enemy means getting close. `place` 0.5 s and `arm` 1 s: at a run
    she is 9 m off by then, out of its blast; walking, 4.5 m, still in it. `expires` `null`: F
    clears a badly placed one. Its blast is the strongest she carries: 150 out to 2 m, by the
    quadratic curve to nothing at 6 m, the grenade launcher's radius. A soldier (75) in the open is
    down within 4.8 m (the frag grenade's blast: 3.2 m), and so is she within 4.3 m. Its
    cooldown is 5 s, longer than the rocket launcher's 3, as the wait is all that holds it back.
  - **Drawn from its look** (`"form": "slab"`): a slab with a lamp, in both hands (empty while the
    next is not in them) and planted, copies of two shapes of the game's (`charges`,
    `charge-lamps`, `engine/crowd.ts`). The lamp blinks 4 times a second while placing, 8 while
    attached, and is steady once armed. It throws no light, so it asks nothing of the light pool.
    On an enemy it is drawn on its body, nearer its middle than the wider box the rules plant it on.
    She has no clip for planting, and does not play the throw's.
  - **Heard**: `plant`, `plantArmed`, `plantRefused` and `detonate` are stand-ins, sounds the game
    already had. No enemy hears a charge planted; they hear its blast.
  - **On the HUD** its slot shows its rounds, and on a line of its own how many are planted of her
    cap (`herPlanted`, `lib/step/readouts.ts`).
  - **Who carries one**: Alice and Moltar have it last in their `arsenal`, in no loadout of their
    own. `contentProblems` refuses it to enemies and drones, to a character whose `charges` is 0,
    beside a launcher, a grenade, a salvo or a charge, with a fire that is not `single`, and one
    that expires before it is armed.
  - **Tuned in the editor**: Plant (Reach, Placing time, Arming time and its blast's rows) and Blast (Inner
    radius, Falloff). `expires` is its file's alone, and Export keeps it. The physics debug view
    draws the rings the blast would have round each planted charge, faint until it is armed.
  - **Online**: nothing yet. No charge can be put on a player.
  - **Tested** (`planted.test.ts`, `step/parts/planted.test.ts`, `engine/planted.test.ts`, on
    `TEST_SAPPER`, who may have two planted): on a wall, the floor, under a floating block and on an
    enemy; every refusal and call-off; one on a walking, turning enemy staying where it was put;
    F on armed ones only, on hers only, two at once, and pressed twice; its enemy down,
    expired; every charge of hers bursting as she goes down; the cooldown, eight times over and with
    her gun in her hands; an enemy downed by the charge on it down once; a game through JSON.
  - **Seen in headless Chrome** (a scratch page mounting `EditableGame`): the ring red out of reach
    and at her cap, green on the floor, a wall and an enemy; charges on all three, the last
    following its enemy as it walked and turned; the lamp blinking slowly, quickly, then steady;
    F bursting two at once (the cap raised to 2 for it), the enemy down once; the slot counting
    0, 1, 2, 0.

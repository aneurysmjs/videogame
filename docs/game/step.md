# The clock, the step, and the engine beside React

Moved word for word from [CLAUDE.md](../../CLAUDE.md), which keeps the rules most tasks need.

- **Physics runs at a fixed 60 Hz** (`tick` in `lib/clock.ts`: a pure accumulator, called once
  a frame by the engine's loop, `engine/matchEngine.ts`); rendering interpolates between the last
  two steps. Don't put `dt`-dependent game rules in the render path.
  - **Slow motion and single steps are the clock's, not the rules'**: `tick` takes the frame
    time, a time scale (`Game.setTimeScale`, 0 to 1) and the steps asked for while paused
    (`stepOnce`, `Game.stepOnce()`). At a quarter speed the steps come a quarter as often; each
    is still `STEP` long, so nothing in `lib/` knows. The animations, the shots and the pieces
    are drawn on the game's time (`elapsed`), the camera and the mouse on the real one (`real`),
    so looking round stays quick in slow motion. A step asked for while running is dropped.
  - **Any frame rate plays the same game** (tested in phase 12 of the weapon spec): from 4 to
    2,000 frames a second the clock runs 60 steps for each second, none lost; below 4, a frame
    runs at most 15 steps (`MAX_FRAME_TIME`), so the game slows rather than leap. A press, a
    release or a key is read once, by the first step after it (`readTrigger`, `readReloadKey`,
    `readWeaponKey`), so one fight played at 4, 60 and 1,000 frames a second is the same game,
    step for step (`lib/game.test.ts`).
  - **A benchmark draws a frame a step** (`CreateGameParams.frameTime`: the workbench's
    Benchmark tab, see [workbench.md](../workbench.md)): given `STEP`, the clock is told every
    frame took a sixtieth of a second, whatever the display took, so each frame runs one step,
    and what goes by real time (the camera, a scope coming up, a kill's beat) goes by it too: a
    run draws the same frames at any frame rate. With it go `CreateGameParams.random` (what is
    drawn at random, the laser's sparks, is rolled from it: `Math.random` unless given; no
    rule reads it) and `CreateGameParams.controls` (what she is played from: `createControls`,
    the keyboard and the mouse on the game's element, unless given; `engine/controls.ts`). A
    script's controls answer what a person's do, each step and each frame, and are given the
    game's setup and its state (a new object after every step) to answer from, so the loop and
    the rules never know who plays. None of the three is set for a game someone plays.
  - **A kill by the laser is a beat of slow motion** (R7 of the slicer's plan): the step says
    `cutDown`, and the match's source (`engine/localSource.ts`) runs the clock at `beatSpeed` of
    the speed it is set to (the arena's quarter included) for 40% of `beatLength`, then eases back
    to full by its end (`beatScale`, `lib/clock.ts`). The beat goes by real seconds (the source
    adds the clock's `real`), and not at all while paused; another kill starts it again, never
    deeper. Both numbers are the played character's tuning (the editor's Character section, saved
    in `characters/<id>.json`); `beatLength` 0 turns it off. A kill by a shot or a rocket is no
    beat.
- **The step** (`lib/game.ts`): one step of the whole game is one pure function,
  `stepGame(state, { input, dt, setup, ports })` → `{ state, events, cameraYaw }`. Every rule
  of the step is in it and in the parts it calls (`lib/step/parts/`, see "One file holds the
  order"); the engine holds none.
  - **A game is a match of one** (`lib/match.ts`):
    `stepMatch(match, { inputs, dt, setup, ports })` → `{ match, events, cameraYaws }` steps a
    match, a list of seats and what they share, with the inputs of each seat. `stepGame` makes the
    game the match of one it is (`matchOfGame`, on `matchSetupOf(setup)`), steps it, gives it
    back as the game (`gameOfMatch`, its fields in their order) and hears what it caused for
    seat 0 (`hearMatch`). Its signature and what it returns did not change, nor did any
    caller. `stepMatch` refuses a match whose setup, inputs or physics worlds are for another
    number of seats than it has.
  - **A match may have several seats** (Phase 2 of the several players plan, videogame-api's
    `docs/engineering/several-players-in-the-rules.md`). Nothing plays one yet: the game server
    will. `createMatchSetup({ content, level, tuning, seed, loadouts })` makes its setup, a seat a
    loadout, and `createMatchState(setup, spawns)` the match as it starts, each at the place given
    for her seat or else the level's spawn. Who comes back in a step is put at `stepMatch`'s
    `spawns` the same way: a room picks those places (`lib/online/spawns.ts`). Whoever takes a
    loadout from a page checks it first: `playedLoadout` (`lib/loadout.ts`) gives the pick, or her
    character's own for one she may not play.
    - **What one fires touches no other.** Her blasts, her shots, her drones and her beam meet her,
      the level and the enemies. Her rockets, grenades and charges are a list of her own
      (`FiredBySeat`: one a seat), with her own count of ids, in a physics engine's world of her own
      (`MatchPorts.bodies`, one a seat). What is rolled from an id (a salvo's scatter, the
      shrapnel) is then the same whoever plays beside her, so a seat of a match is a match of her
      alone, to the last digit, in whatever order they sit. An id names a thing only together with
      `by`.
    - **Her part runs once for each input** (`steer` and `stepHer`, `lib/step/parts/her.ts`: her
      controls, her move, F and her weapon), and the match's once a step: her shots in flight, the
      charges moving and arming, her drones, every burst, her health. Two inputs are two of her
      steps in one of the match's. With none (they are late) she stands as the last step left her,
      her weapons' timers too, and her laser's beam stays where it was without heating
      (`holdLaser`), until she goes down; her shots, her respawn and the others go on.
    - **With several there are no enemies**: whom they would chase is no rule yet, so `stepMatch`
      refuses it, and `createMatchSetup` leaves the level's out. With enemies a step takes one
      input.
    - **A match no engine draws is stepped on `NO_LASER_PORT`** (`lib/noLaserPort.ts`), which cuts
      nothing. Pieces are the match's, so on a port that cut, one player's would be in another's
      beam.
    - **It is plain JSON**, as a game is: `lib/severalSeats.test.ts` sends every step's through it,
      and refuses a `-0`, a `NaN`, an infinity or an `undefined` in one. The same file plays four
      players who fire everything for two minutes on each shipped level.
  - **Whose each field is** (`lib/step/matchState.ts`): a seat's (`SeatState`) is hers, each
    player has her own: her movement, heading, health, weapons, her guns' shots, salvo and its
    aim, laser and beam, a charge, her drones, their shots and what they stopped. The match's
    (`SharedState`) is shared: the enemies, their bolts and sounds, everyone's rockets,
    grenades and charges planted (a list a seat, each with who fired or planted it), the blasts and backblasts, the pieces and their knocks, the noises and the score.
    `before` is split the same way. A seat plays with her character, weapons and drones
    (`SeatSetup`), on what every seat shares (`SharedSetup`: the level, the content, the
    enemies' world, the tuning, the mode, `untouchable`), as one `GameSetup` made once a match
    setup (`seatSetupOf`): a game's seat plays the game's own setup, so its kept tables are
    the game's.
  - **A player's id comes from her seat** (`lib/seats.ts`): `playerId(seat)` is `-1 - seat`, so
    single-player's is -1, and `isPlayer` tells any seat's from an enemy's (from 0). A part
    reads her own as `StepScene.me`: what she fires is `by` it, what lands on her `to` it.
    What her interceptors stop, whom a player's grenade meets and the physics engine's layer
    for a player go by `isPlayer`.
  - **The game is one plain object** (`GameState`): the player, her heading, vitals and aim,
    which of her weapons she picked (`armed`, 1 to 4), the one she had before it (`previousArmed`,
    `null` until her first switch: what Q takes up) and the switch to it while it is not up
    (`switching`: the weapon in her hands and how far up it is, `null` once it is up; see
    Weapons, "Switching her weapons"), her weapons as they are now
    (`weapons`, a record each by weapon id: its cooldown, the shots asked of it, its
    magazine and spare rounds, its heat, and the seconds its charge has filled or its grenade has
    been held, see Weapons), the
    charge of the weapon in her hand and its warning laser (`charging`, a `Charging`: how full,
    0 to 1, whole in the step it fires; the laser's line, `null` that step; the enemy it is
    locked onto, `locked`; `null` while nothing charges; see Weapons, "A shot fired on a charge"), the shots of each gun she carries (`shots`, a `HerShots`: a `Shots` by the gun's id, `gunsOf`: those in flight, and the tracers of those that hit at once, drawn only), her `salvo` and what is drawn of it
    or of the grenade she is about to throw or the charge she is about to plant (`targeting`), what her laser's beam is doing (`laser`) and the beam to draw (`beam`, a `ShownBeam`), the enemies, their bolts by type, their sounds, the rockets in flight
    (`rockets`), the grenades (`grenades`), the charges planted (`planted`: each what it is stuck to,
    where it is in its life and its age; see The C4 in
    [grenades-and-explosions.md](grenades-and-explosions.md)), the explosions going off (`explosions`), the
    backblasts behind the tubes (`backblasts`, drawn only), the drones
    and their shots, what the drones stopped in the last moments (`interceptions`, drawn only: see
    Drones, "The Interceptor"), the pieces, the step's `noises`, the score (`enemiesDown`), and `before` (what the step began
    from, drawn between; set again on a respawn so nothing glides). `createGameState(setup)`
    starts one. **It goes through JSON and back unchanged**: no `Infinity` (a drone that has
    never fired has `sinceShot` `null`), no key left `undefined` (a piece given no triangle count
    has no `triangles`), no class, no `Map`. The test "a game's state through JSON"
    (`lib/game.test.ts`) plays her four weapons, rockets and grenades on Rapier, the laser
    cutting, enemies fighting, Sentinels firing, a Medic repairing her and an Interceptor stopping
    a bolt and recharging, and checks
    `JSON.parse(JSON.stringify(state))` against the state with `toStrictEqual` (which tells a
    missing key from an `undefined` one, and `-0` from `0`) every third step; `parts/planted.test.ts`
    does the same with a charge on a wall and one on an enemy. No serializer: the
    state itself is plain JSON, the groundwork for running `stepGame` on the game server.
  - **What it is played on is not state** (`GameSetup`: the level, the content, the weapons
    her loadout carries on her keys (`carried`; see Weapons, "Her loadout"), the enemies' world
    with its roster and seed, the tuning, the mode, untouchable),
    made by `gameSetup({ content, level, tuning, seed, loadout })`: a whole loadout
    (`{ character, weapons }`), the first character's own unless one is given
    (`defaultLoadout(defaultCharacter(content))`), whose character must be the content's
    (`characterOf` throws on another) and is the one played (`GameSetup.character`: the step
    reads her numbers from `tuning.characters.<id>`, `characterTuningOf`). It plays any loadout of
    her keys: her cap is a pick's, checked by `loadoutProblems` where a pick is made (see
    Weapons, "Her loadout"). Her loadout's drones are the setup's (`GameSetup.drones`, in lane
    order: `squadOf`), as many as it names (a type there is not throws); a respawn brings them
    back. The handle's setters change one or the other: `retuneSetup` and `retuneGame` for new
    tuning (told the character played, whose health moves her own: `retuneVitals`; how many
    drones fly is no setting), `resquadSetup` and `resquadGame` for other drones (the arena's
    switch: those that stay keep where they are, `resizeDrones`), `respawnEnemies(state, world)`.
  - **What she asks of it** (`GameInput`): the keys' intent, the camera's yaw, the trigger (of
    the weapon in her hand, her laser's beam too), the weapon picked (`pick`: 1 to 4, or none), Q
    (`swap`: her other weapon, `otherKey`; a key in `pick` comes first), the reload key
    (`reload`: R), F (`detonate`: her armed charges set off), and the aim ray from the camera through the crosshair, the middle of the
    view (`AimRay`), all read once per step before it.
  - **Its order is fixed** (its doc comment lists the eleven parts): controls, the weapon picked
    first (`pick`, `lib/inventory.ts`; Q's key worked out just before, `otherKey`), the weapon put away no longer reloading, then the switch
    counted on by the step's time (`stepSwitch`: what is in her hands neither fires nor reloads
    until the one picked is up); enemies, hearing the last step's noises;
    the player; the charges planted, each following what it is stuck to, and F setting off hers
    that are armed (`setOffCharges`), or all of them bursting if the last step felled
    her (`moveHerCharges`); then her weapon, launcher, grenade launcher or laser, as its lifecycle allows (see Weapons:
    time passes for every one of hers first, in her hand or not, its reload and its heat too
    (a laser at full heat overheats there, its beam off that step); the one in her
    hand fires if it may, a round spent, then a reload begins; a gun with a `handling` aims
    its shot along the crosshair's ray turned by its recoil and rolls it within its spread,
    then climbs (`turnAim`, `spreadShot`, `recoil`: phase 9); a gun with a `hitscan` finds
    what its shot hits there, hit with the others in the hits; a weapon with a charge of its own
    fills it while its trigger is held, shows its warning laser along the line its shot would
    take (`scanLine`), and fires by itself the step it is full (`stepCharge`); a launcher with a
    salvo charges and sends it here, a grenade a step at most; a grenade thrown by hand is aimed
    while its trigger is held and leaves the step it is let go of, `stepHerThrow`; a charge is planted likewise, `stepHerPlanting`); the drones, then what their interceptors stop of the enemies' bolts, rockets and grenades in flight (`stepInterceptors`, `lib/intercept.ts`: each gone before it lands or flies on, its body out of the physics engine's world); hits; the rockets and the grenades (sent into the physics engine's
    world, stepped once, there, then read), in one call (`stepProjectiles`, see Weapons), every
    burst an explosion, the charges she set off and one that ran out in her hand after them
    (`herBursts`), and a dud rocket's hit
    a blow; the backblasts of the rockets fired this
    step, whoever is behind a tube hurt and thrown; the pieces; the laser's beam, on while its trigger is held, a cut a step at most;
    bolts, what her drones repair (`squadRepair`, from the drones as this step moved them, after
    the bolts' damage so a hit is repaired from the step it lands, and never when it downs her),
    health and respawn (going down ends a switch on the weapon picked; the charges on an enemy that
    is down now are gone with no burst: `leftPlanted`; hers burst in the next step if she is); the enemies' own
    sounds. **Tests pin it by its
    effects** (`game.test.ts`): enemies see her where the step found her (they move first), a
    noise is heard in the step after it was made, a cut's pieces are what the rest of the
    step's beam meets, a Medic repairs her on the step a hit lands in (at full health before
    it, a repair first would give nothing), and from where this step moved it (one just out of
    range as the step begins, in range after its move, repairs), an Interceptor stops a bolt in
    the step it would have landed in (before the bolts' part), and a rocket before it flies. Each of them fails with its part moved. Move a part only with a test
    that says why.
  - **Every hurt goes through the damage resolver** (`resolveDamage`, `lib/damage.ts`, see
    Weapons) in the part that caused it: the hits (her shots and the drones', one call), each
    burst (its blast, square hit and shrapnel on her and the enemies, one call a burst: before phase 8 of
    the weapon spec her share of every blast waited for the bolts' part), the laser's cuts, and
    the bolts (one call a type). Summed in a call and taken off once, so someone hit twice at
    once goes down once.
  - **What it causes outside itself is a list of events** (`GameEvent`, in the order they
    happened): `sound` (a named sound, as she hears it from where she stood), `file` (an enemy's
    own sound), `loop` (the laser's hum and its sizzle, each every step, `null` to stop),
    `playerFired` (a muzzle flash, and the weapon's `recoil` to draw, or `null`) and
    `enemyFired` (muzzle flashes), `enemiesDown` (the score), `cutDown` (the
    laser killed: a beat of slow motion), `health` (whole points, when they change),
    `respawned`, `armed` (she picked the weapon on a key: a switch to it begins; her view draws
    the switch from `switching`), `reloading` (her launcher fired:
    it is ready in `seconds`) and `exploded` (a blast went off: where, how far it reaches,
    whose; the camera shakes). `createGame` plays them and decides nothing.
  - **The laser's work on meshes is a port** (`LaserPort<S, P>`, `lib/cuttables.ts`, in
    `GamePorts`): a thing to cut as a solid, put at its pose (`solid(target, at)`), where a ray
    meets it (`meet`), the contact in the solid's frame, the cut (`slice`) and drawing a piece
    (`addPiece`). The step hands the solids back and never sees a mesh. `createGame` gives one
    over its views (`Sliceable`, `sliceSolid`); tests give `createBoxLaserPort`
    (`lib/testLaserPort.ts`), boxes and no WebGL. **A whole game replays without WebGL**:
    `game.test.ts` plays a scripted player on the fixtures twice and gets the same game, cuts
    included.
  - **The physics engine's world is a port too** (`GamePorts.bodies`, a `BodiesPort`, see The
    physics engine), and optional: none until Rapier has loaded, none in a test that needs none.
  - **One file holds the order, a file a part its rules** (2026-12-25: `lib/game.ts` was 2,313
    lines, and is 380). `stepMatch` (`lib/match.ts`, since the match) calls the parts in their
    order and puts the match together;
    it is the one place the order is written, and the tests that pin it did not change. Each
    part is a pure function in `lib/step/parts/`, given what it changes of the game as the parts
    before it left it, and giving back a named result: `stepArming` (part 1's pick and switch)
    and `stepHerWeapon` (part 4) in `weapon.ts`, with where her shot goes in `aim.ts`;
    `stepFoes` (part 2) in `enemies.ts`; `stepSquad` (part 5) in `drones.ts`; `stepBlasts`
    (parts 6 and 7) in `blasts.ts`; `stepLaser` (part 9) in `laser.ts`; `stepBolts` and
    `stepSurvival` (part 10) in `vitals.ts`. `her.ts` holds a player's own part: `steer` (part 1,
    with the camera's yaw, her heading and her move) and `stepHer` (parts 3 and 4, once for each
    input). Parts 8 and 11 are a call or two each, and stay in `stepMatch`.
    - **What the parts share** (`lib/step/parts/scene.ts`): a `StepScene`, made once a step for
      each seat, read by every part and changed by none (the setup, `dt`, whether she was up
      as the step began, the kept tables, the physics engine's port), and in it a `StepLog`,
      the one thing every part writes to: the step's events and the noises the next step's
      enemies hear, each added as it happens (`sounded`, `knocked`), so they come out in the
      order the parts ran. No part returns a list of events to be joined.
    - **The parts hear nothing.** What they add is a `MatchEvent` (`lib/step/matchEvents.ts`):
      a sound with where it was made, whose own it is (her seat, for her jump, her shot, her
      reload, made where she stood as the step began; `null` for the world's) and its loudness
      (a knock's share, 1 for the rest); her own events with her seat. `hearMatch`
      (`lib/step/hearing.ts`) hears them after the step, for one listener: her own sounds at her
      ears, the rest from where they were made, then at their loudness, none out of earshot;
      her own events without their seat, and another seat's not at all. `stepGame` hears them
      for seat 0, from where she stood as the step began, with the camera's yaw once the keys
      have turned it, so it returns the events it always has. Two players hear one blast
      differently, so a match's step can't hear for them.
    - **What the step works on has a file each**, in `lib/step/`: the game
      (`lib/step/state.ts`: `GameState`, `createGameState`, `retuneGame`, `resquadGame`,
      `respawnEnemies`), what it is played on (`lib/step/setup.ts`: `GameSetup`, `gameSetup`,
      `retuneSetup`, `resquadSetup`, `squadPlanOf`), what she asks (`lib/step/input.ts`), what
      it causes (`lib/step/events.ts`, and as a match's step makes it `matchEvents.ts`, heard
      in `hearing.ts`), a match's state and setup (`matchState.ts`, `matchSetup.ts`), what the
      laser cuts in it (`lib/step/cuttables.ts`),
      and what the engine and the HUD read off it between steps (`lib/step/readouts.ts`:
      `chargeOf`, `spreadOf`, `scopeOf`, `herMagazines` and the rest). `lib/game.ts` exports
      `stepGame`, its `StepGameParams`, `GamePorts` and `GameStep`, and nothing else, and
      `lib/match.ts` `stepMatch`, its `StepMatchParams` and `MatchStep`: each name is imported
      from the file that owns it.
    - **What a setup gives is worked out once a setup** (`lib/step/tables.ts`). Every weapon
      as tuned, what each launcher fires, the switches, magazines, heats and handlings of those
      that have one (`weaponTablesOf`), each type of drone as the rules take it and what each
      type of enemy fires (`fighterTablesOf`: an `EnemyFire`, its bolts' speed, lifetime and
      the share of its weapon's damage they take off her) are made the first time a setup is
      asked for them and kept for as long as it lives (`keptForEach`, `lib/kept.ts`: a
      `WeakMap` by the setup itself). A setup is replaced, never changed (`retuneSetup`,
      `resquadSetup`, a new mode), so new tuning is a new setup with tables of its own, and
      none is ever behind its tuning. Before, the step made every one of them again sixty
      times a second, and each read between steps (`scopeOf`, `spreadOf`, the HUD's) made
      the weapon it asked about again. The weapons' tables never throw, so the readouts may
      ask them of any content; the fighters' are the step's alone, and say so for a type of
      enemy whose weapon is not there, as the step did.
    - **The split changed nothing played**: eight scripted games (the fixtures twice, and the
      yard, the courtyard and the arena with each character, her four weapons, rockets and
      grenades on Rapier, the laser cutting, drones of every type; 28,200 steps) were
      stepped before and after, every step's state, events, yaw and readouts hashed in a
      form that tells `-0` from `0`, a missing key from an `undefined` one and one order of
      keys from another: the same hash at every step. The content hash did not change. The
      rules hash did, from `b0560499eb5143e6` to `9f038ea763f44781`, for `lib/ray.ts` alone
      (below): the game server is built again by the merge, and a page loaded before it says
      a new version is out.
    - **What a step costs** (measured on 2026-12-25: an M1 Pro on battery, Node 26.13, the
      game's rules bundled as the game server's are, the same eight games, the step timed
      alone, three runs each turn about; the mean of the eight): 110 µs a step before and
      82 µs after, the median 82 and 60, the slowest step in a hundred 607 and 438, and what
      a step leaves for the garbage collector 227 KB and 181 KB. The yard is the heaviest
      level: with her, 135 µs and 99 µs, 1,048 and 726 at the slowest in a hundred. A frame
      has 16.7 ms. What came off, in three places. The kept tables: 14% of the mean and 11%
      of the garbage. The drones' way round the blocks (`reachable`, `lib/drones.ts`), which
      made a box for every block of the level for every drone every step and now writes
      into one: it left 43 KB a step, and leaves 8. And `lib/ray.ts`, the most called code
      of a step (every enemy's line of sight and every drone's way, asked of every block):
      `rayEntersBox` walked a list of its three axes for each box and `clearLine` made a
      function for each line; with the axes spelled out and a loop, a step is a sixth
      shorter again, and the slowest in a hundred a third. **What is left**, by a sampled
      profile of that fight in the yard: the physics engine's world, stepped once a step
      with or without anything in it, is a third of the time (see
      [physics.md](physics.md)); the enemies another third, and 72 of the 166 KB a step
      (`think`, `lib/enemies.ts`); her drones a seventh, and 29 KB; her own move 12 KB
      (`stepPlayer`, `lib/physics.ts`). `rayEntersBox` is a sixth of the time by itself,
      across the enemies and the drones: every line is asked of every block, and a level's
      blocks are in no grid. The step's own parts leave 8 KB, the new game they return.
    - **What planted charges cost it** (milestone 3 of the explosive system, 2026-12-31: the same
      machine on battery, 21 games of 1,300 steps that carry no C4, three runs each turn about):
      nothing to be seen without one (73.1, 73.4 and 73.1 µs a step before, 72.9, 73.4 and 73.3
      after). On the arena's walking enemies, 29.6 µs a step with none, 30.6 with one and 30.8
      with eight planted (one left by the end: her drones felled the enemy the others were on).
  - **The engine around it draws a match** (`createMatchEngine`, `engine/matchEngine.ts`): the
    stage, the keys and the mouse, the camera, and the loop. It does not know who steps the match:
    it asks a `MatchSource`. Each step is the source's; each frame it asks the source for the
    match as it is now, a `MatchFrame`, brings every view up to date with it, and draws.
    - **Single-player's source steps the rules on the page** (`createLocalSource`,
      `engine/localSource.ts`): each step, read the input, call `stepGame`, give the mouse its yaw,
      tell what it caused. It holds the game, what it is played on, the pause and the slow motion.
      It needs no WebGL, so tests run it.
    - **An online match's source has the server's** (`createRemoteSource`,
      `engine/remoteSource.ts`): each step sends her input and steps her prediction, her own
      part of the step (`lib/onlineClient/herPart.ts`); each frame has her and her weapon as that
      has them, and everything else as the server's states do (`lib/onlineClient/remoteFrame.ts`).
      So her seat's `alpha` and `owed` there are her page's own steps', the other seats' the
      states', and her drones, which are the states' too, have theirs in `dronesAt`. It never runs
      the rest of the step.
    - **A match's frame is plain data** (`MatchFrame`, `lib/matchFrame.ts`): a `SeatFrame` for
      each seat, which is a game as a game of one is drawn (the state, the setup it is played on
      now, its tuning, `alpha`, `elapsed`, `real`, `owed`, `step`: the steps run since the game
      began, whether it is her page, whether she respawned, whether she has just arrived), or
      `null` for a seat nobody is in, and once what the seats share. Of the
      rockets, grenades and charges a seat's game has her own; the shared lists have everyone's, by
      seat. Each seat counts her ids from 1, so a thing is told from another by seat and id.
    - **Each seat's views draw from her own game, and the match's once from what is shared**
      (`createMatchViews`, `engine/matchViews.ts`). Hers (`seatViews.ts`) are her character, her
      drones, her guns' shots, her laser's beam, her weapon's heat and its warning laser: each a
      `FrameView` (`sync(frame)`, `dispose()`, a `GameFrame`: her `SeatFrame` and the camera)
      adapting a `createXView` whose own `sync` keeps its parameters. The match's are the rockets,
      grenades, charges and blasts. What she aims is drawn for the player whose page it is, and
      only her view places the camera. The players come first, what leaves a muzzle last. A new
      thing to draw is a turn in that list. A seat's views are made as somebody is first in it,
      all in one holder in the scene. When she leaves, the holder is hidden, and all of hers with
      it. Who is in the seat next is drawn with the same views, unless she is another character or
      carries other weapons: then they are let go of, and hers are made.
    - **What only single-player has is given to those views, not known by them**
      (`createGameViews`, `engine/gameViews.ts`, through `more`): the enemies, their bolts and
      the pieces of a cut.
    - **`createGame` puts a game together and holds none of its parts.** It makes the source, the
      engine and the views, and round them the sound, the scope (`scopeControl.ts`, `scope.ts`),
      the lights thrown, the laser's port over the views (`laserPort.ts`), the camera a frame is
      drawn from (`drawnCamera.ts`: the shake, the kick, her aim's turn), what the HUD is told
      (`hudReports.ts`) and what frames cost (`frameStats.ts`, made only when the page asks
      for stats), and gives the handle. None of them reads another.
    - **A view keeps no setup of its own.** The handle's setters replace the setup
      (`setTuning`, `setDrones`, `setEnemyMode`), so a view reads `frame.setup`, and what it
      works out from it (her weapons' switches, the types of drone) it keeps with `keptFor`
      (`lib/kept.ts`): made once a change, never behind it.
    - **A frame reads no layout.** The view's height, which the HUD's pixels are worked out
      from, is the stage's (`stage.height()`), measured when the container resizes.
    - **The split changed nothing drawn**: a scripted game replayed in headless Chrome before
      and after (seeded, 6,600 frames over two levels and both characters) gave the same scene
      every frame (every object's matrix, material and buffer) and the same 1,432 reports to
      the page.
    - **What a frame costs** (measured on 2026-12-24: an M1 Pro on battery, headless Chrome
      159, 1280×720 at twice the pixels, 2,700 frames of a fight in the yard, twice each, turn
      about): 4.04 ms of the page's work a frame before and 3.31 ms after, the median 4.05 and
      2.75, with every frame 16.7 ms after the last in both (60 a second, none late). With the
      CPU slowed four times (Chrome's throttle), 7.7 ms and 6.6 ms, the worst frame in a hundred
      14.7 and 13.7: still none late. The loop's own code is 0.03 ms of it. What came off is
      three.js's work, in three places: a solid character drawn once and not twice, shadow
      casters that keep their program, and clips blended out no longer mixed (see
      [models.md](models.md)). Program lookups went from 25.6 a frame to 0.9, and what a frame
      leaves for the garbage collector from 783 KB to 638 KB.

- **Pause menu** (`components/PauseMenu.tsx`): Escape opens it (it lets go of the mouse, and
  letting go opens it; on a game whose mouse is already free, Escape itself does), and so does
  the toolbar's Menu button, and `Game.setPaused(true)` freezes everything: no time passes, so
  cooldowns, timers and bolts in flight all wait. **It covers the game, not the page**: it is
  drawn in the game's area, not as a modal dialog, so with the mouse free the header (the
  workbench, the account menu) and the editor stay usable. Resume carries on and takes the
  mouse again (`Game.play()`, from its click or Enter, which it starts on), and so does a click
  on the game around it: its dimmed backdrop lets the click through to the game, which locks
  the pointer, and the page closes the menu on the lock. Escape does nothing in it (it cannot
  take the mouse back). Restart starts a new game; Exit disposes it and shows a "Play again"
  screen, with the player's best once the API has answered (see Runs). Both keep the loadout
  `GameView` was given (see Weapons, "The game plays her loadout"). **Change loadout**, between
  Restart and Exit, is there when the page gives `GameView` an `onChangeLoadout` (Home does: see
  [docs/loadout.md](../loadout.md)'s "The flow at `/`"): it ends the game as Exit does (its run
  ends as `exit`) and hands the page back the choice of character and weapons; the exit screen
  has it too, beside Play again. Without it (the workbench), the menu is as it was.
- **Help** (`components/HelpMenu.tsx`): the keys of the loadout played and what each does
  (`ControlsList`), in a panel over the game as the pause menu is (`GameMenu`, wider, and
  scrolling when it is taller than the game). The toolbar's Help opens it (with the mouse free,
  before a game's first click too), and so does Help in the pause menu, after Resume. The game
  stays paused while it is open (`GameView`'s one `OpenMenu`: the pause menu or Help, either
  pauses it). Resume carries on as the menu's does, Back to menu opens the pause menu, and a
  click on the game takes the mouse and closes it. The keys used to be listed over the game,
  bottom left, all the time, over much of the view. Only Click to play stays there, while the
  mouse is free and no menu is open.
- **The game takes the focus as it mounts** (`GameView`, before the engine has loaded), and
  Enter on it takes the mouse as a click does (not while the mouse is taken, nor on a key's
  repeat), so a player who started from the loadout screen with Enter plays with Enter again.
- **Engine → React**: the `Game` handle (`setTuning()`, `setPaused()`, `play()`, `played()` (what
  the game has come to, for its run), `dispose()`; for the
  workbench's Arena, `setTimeScale()`, `stepOnce()`, `setEnemyMode()`, `setUntouchable()`,
  `respawnEnemies()`, `setDrones(drones)` (the drones that fly from now on, types by id: its
  Drones switch; a player's change with a new game), and `CreateGameParams.enemyMode` and
  `untouchable`; for its Camera tab,
  `setCamera()` and `lookFrom()`; for the physics debug view and the benchmark's other
  players, `setOverlay()`) plus the
  `GameEvents` callbacks passed to `createGame` (her weapons' and her aim's are `HudEvents`,
  `engine/hudReports.ts`, which `GameEvents` extends; `onEnemiesDown(total)` feeds the Scoreboard,
  `onPlayerHealth(health)` the HealthBar and DamageFlash via `lib/hud.ts`, `onHealthRetuned(health)`
  the HealthBar alone (her health moved by new tuning, `setTuning`: no hit), `onLoading(progress)`
  the LoadingBar, `onPointerLock(locked)` Click to play and the pause on letting go,
  `onFailure(error)` the page's words for a game that cannot be drawn (what draws it did not
  start, or lost its device: `GameView` disposes the game and says so, as when the engine's
  code never came; see [content.md](content.md)'s "Which renderer draws is a choice"),
  `onWeapon(weapon)` the WeaponBar: a `WeaponHud`, when the weapon in her hand, the reload,
  a magazine (rounds, of how many, and its reload, in twentieths) or a heat (in twentieths,
  and whether it is overheated) changes, `sameWeaponHud`; `onSpread(pixels)` the `Crosshair`:
  how far from the middle the next shot of the weapon in her hand may land, in half pixels,
  when it changes, read off the state after each step with `spreadOf`; `onCharge(share)` the
  `AimAreaRing`'s border (the `ChargeIndicator` for a weapon with no aim area): how full the charge of the weapon in her hand is, to the hundredth, when it
  changes, read off the state after each step with `chargeOf`; `onAimArea(pixels)` the
  `AimAreaRing` and whether the `ChargeIndicator` gives way to it: how far round the crosshair the aim area of
  the weapon in her hand reaches, in half pixels, 0 for none, when it changes and on a new
  game's first frame, read with `aimAreaOf`, through a scope at its zoom; `onScoped(scoped)` the
  `Crosshair`'s red dot: whether she looks through a scope, once its lens is half shown, when it
  changes).
  When the
  HUD needs more
  game state, add a callback there; React never touches three.js objects. The score and health
  come from the step's events (`enemiesDown`, `health`), which `createGame` hands to these
  callbacks: what React sees did not change shape when the step became `stepGame`.
  - **What the game reports never goes into `GameView`'s state.** Each report goes into a
    `createLatest` store (`src/lib/createLatest.ts`) that `GameView` holds, and only the
    component that shows it reads it (`useLatest`, `src/hooks/useLatest.ts`): `PlayerHud`, the
    final score, and the studio's `StatsReadout` (its store is `EditableGame`'s). Health is
    reported on every point, a dozen times a second while it comes back. In `GameView`'s state,
    each report drew the whole view again, the editor with it, and a model preview given a new
    object restarted on every hit.
  - **The editor is shielded from play**: `EditorSidebar` is `memo`ized, and every prop
    `EditableGame` gives it is stable (`useCallback`, module constants; its default models are
    found once, `PLAYER_MODEL`, `ENEMY_MODELS`, never in a default parameter, which is a new
    object each render), but `initialTuning`: the game's tuning, new after every change, which
    the sidebar reads only as it mounts and its `memo` leaves out. A new prop made in render
    undoes this. What `GameView` changes in itself (the mouse taken, the menu) never draws it
    again either: the sidebar is an element `EditableGame` made, the same one each time
    `GameView` draws. `EditableGame.test.tsx` counts the editor's draws through hits, healing, a
    robot down, the mouse taken and let go of, and a slider's step, and fails on one (see the
    studio's Editor, "A change draws only what reads it").

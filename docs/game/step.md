# The clock, the step, and the engine beside React

Moved word for word from [CLAUDE.md](../../CLAUDE.md), which keeps the rules most tasks need.

- **Physics runs at a fixed 60 Hz** (`tick` in `lib/clock.ts`: a pure accumulator, called once
  a frame by `createGame.ts`); rendering interpolates between the last two steps. Don't put
  `dt`-dependent game rules in the render path.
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
  - **A kill by the laser is a beat of slow motion** (R7 of the slicer's plan): the step says
    `cutDown`, and `createGame` runs the clock at `beatSpeed` of the speed it is set to (the
    arena's quarter included) for 40% of `beatLength`, then eases back to full by its end
    (`beatScale`, `lib/clock.ts`). The beat goes by real seconds (`createGame` adds the clock's
    `real`), and not at all while paused; another kill starts it again, never deeper. Both
    numbers are the played character's tuning (the editor's Character section, saved in
    `characters/<id>.json`); `beatLength` 0 turns it off. A kill by a shot or a rocket is no beat.
- **The step** (`lib/game.ts`): one step of the whole game is one pure function,
  `stepGame(state, { input, dt, setup, ports })` → `{ state, events, cameraYaw }`. Every rule
  of the step is in it; `createGame` holds none.
  - **The game is one plain object** (`GameState`): the player, her heading, vitals and aim,
    which of her weapons she picked (`armed`, 1 to 4), the one she had before it (`previousArmed`,
    `null` until her first switch: what Q takes up) and the switch to it while it is not up
    (`switching`: the weapon in her hands and how far up it is, `null` once it is up; see
    Weapons, "Switching her weapons"), her weapons as they are now
    (`weapons`, a record each by weapon id: its cooldown, the shots asked of it, its
    magazine and spare rounds, its heat, and the seconds its charge has filled, see Weapons), the
    charge of the weapon in her hand and its warning laser (`charging`, a `Charging`: how full,
    0 to 1, whole in the step it fires; the laser's line, `null` that step; the enemy it is
    locked onto, `locked`; `null` while nothing charges; see Weapons, "A shot fired on a charge"), the shots of each gun she carries (`shots`, a `HerShots`: a `Shots` by the gun's id, `gunsOf`: those in flight, and the tracers of those that hit at once, drawn only), her `salvo` and what is drawn of it
    (`targeting`), what her laser's beam is doing (`laser`) and the beam to draw (`beam`, a `ShownBeam`), the enemies, their bolts by type, their sounds, the rockets in flight
    (`rockets`), the grenades (`grenades`), the explosions going off (`explosions`), the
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
    missing key from an `undefined` one, and `-0` from `0`) every third step. No serializer: the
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
    (`reload`: R), and the aim ray from the camera through the crosshair, the middle of the
    view (`AimRay`), all read once per step before it.
  - **Its order is fixed** (its doc comment lists the eleven parts): controls, the weapon picked
    first (`pick`, `lib/inventory.ts`; Q's key worked out just before, `otherKey`), the weapon put away no longer reloading, then the switch
    counted on by the step's time (`stepSwitch`: what is in her hands neither fires nor reloads
    until the one picked is up); enemies, hearing the last step's noises;
    the player; her weapon, launcher, grenade launcher or laser, as its lifecycle allows (see Weapons:
    time passes for every one of hers first, in her hand or not, its reload and its heat too
    (a laser at full heat overheats there, its beam off that step); the one in her
    hand fires if it may, a round spent, then a reload begins; a gun with a `handling` aims
    its shot along the crosshair's ray turned by its recoil and rolls it within its spread,
    then climbs (`turnAim`, `spreadShot`, `recoil`: phase 9); a gun with a `hitscan` finds
    what its shot hits there, hit with the others in the hits; a weapon with a charge of its own
    fills it while its trigger is held, shows its warning laser along the line its shot would
    take (`scanLine`), and fires by itself the step it is full (`stepCharge`); a launcher with a
    salvo charges and sends it here, a grenade a step at most); the drones, then what their interceptors stop of the enemies' bolts, rockets and grenades in flight (`stepInterceptors`, `lib/intercept.ts`: each gone before it lands or flies on, its body out of the physics engine's world); hits; the rockets and the grenades (sent into the physics engine's
    world, stepped once, there, then read), in one call (`stepProjectiles`, see Weapons), every
    burst an explosion and a dud rocket's hit a blow; the backblasts of the rockets fired this
    step, whoever is behind a tube hurt and thrown; the pieces; the laser's beam, on while its trigger is held, a cut a step at most;
    bolts, what her drones repair (`squadRepair`, from the drones as this step moved them, after
    the bolts' damage so a hit is repaired from the step it lands, and never when it downs her),
    health and respawn (going down ends a switch on the weapon picked); the enemies' own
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
    burst (its blast and square hit on her and the enemies, one call a burst: before phase 8 of
    the weapon spec her share of every blast waited for the bolts' part), the laser's cuts, and
    the bolts (one call a type). Summed in a call and taken off once, so someone hit twice at
    once goes down once.
  - **What it causes outside itself is a list of events** (`GameEvent`, in the order they
    happened): `sound` (a named sound, already heard from where she stood), `file` (an enemy's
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
  - **The engine around it** (`createGame.ts`): each step, read the input, call `stepGame`,
    give the mouse its yaw, play the events. Each frame, one `GameFrame` (the state, the setup
    it is played on now, its tuning, `alpha`, `elapsed`, `real`, `owed`, whether she respawned,
    the camera; `engine/frame.ts`) to every view (`createGameViews`, `engine/gameViews.ts`),
    each a `FrameView` (`sync(frame)`, `dispose()`) adapting a `createXView` whose own `sync`
    keeps its parameters. The player comes first (`createPlayerView`: she places the camera),
    the laser last (it is drawn from her muzzle as drawn). A new thing to draw is a view in
    that list.
    - **`createGame` puts a game together and holds none of its parts.** It makes the stage,
      the input, the camera, the views, the sound and the physics, runs the loop and gives the
      handle. Each part is a `createX()` beside it: the views (`gameViews.ts`), her own
      (`playerView.ts`), the laser's port over them (`laserPort.ts`), the camera a frame is
      drawn from (`drawnCamera.ts`: the shake, the kick, her aim's turn), what the HUD is told
      (`hudReports.ts`) and what frames cost (`frameStats.ts`, made only when the page asks
      for stats). The loop tells each what happened; none of them reads another.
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
  `setCamera()` and `lookFrom()`; for the physics debug view, `setOverlay()`) plus the
  `GameEvents` callbacks passed to `createGame` (her weapons' and her aim's are `HudEvents`,
  `engine/hudReports.ts`, which `GameEvents` extends; `onEnemiesDown(total)` feeds the Scoreboard,
  `onPlayerHealth(health)` the HealthBar and DamageFlash via `lib/hud.ts`, `onHealthRetuned(health)`
  the HealthBar alone (her health moved by new tuning, `setTuning`: no hit), `onLoading(progress)`
  the LoadingBar, `onPointerLock(locked)` Click to play and the pause on letting go,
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

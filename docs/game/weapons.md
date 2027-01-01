# Weapons and the rocket launcher

Moved word for word from [CLAUDE.md](../../CLAUDE.md), which keeps the rules most tasks need.

- **Weapons** (`lib/weapon.ts`, `lib/arm.ts`; `engine/weapon.ts`, `engine/hold.ts`): every
  character holds one, and **every shot leaves its muzzle**. The rules and the drawing share one
  definition of where that is, so a tracer starts at the weapon on screen.
  - **A weapon is a definition of its own, and a character names the one it carries**
    (`content/weapons/<id>.json`, `WeaponDefinition`): its `look` (`body`, `accent`,
    `bulk`), its three `points` along it from the held end (`grip`, `support`, `muzzle`),
    its `shot` (the look of what it fires), its `cutFace` (what a cut through it shows), its
    `tuning` (`speed`, `damage`: what its shots do, the editor's Weapons section), its `fire`
    (`mode`, `rate`: how it fires, see below), and, if it has them, its `magazine` (`rounds`, `reload`, and a `reserve` of spare rounds if it keeps one: the reserve hers only), its `hitscan` (`range`: shots that hit at once in her hands, where an enemy's fly), its `heat` (`beam`, `cool`: a beam only), its `recoil` (`kick`,
    `climb`, `view`, `settle`: only seen), its `handling` (its recoil in the rules and its
    spread: a gun of hers only, see "How her weapons handle"), its `aim` (`speed`: how fast the
    mouse aims with it), its `switch` (`equip`, `unequip`: how fast she takes it up and puts it
    away, see "Switching her weapons") and its `scope` (`zoom`, `time`: what she sees through it,
    only seen, see "Looking through a scope"). A grenade she throws by hand has a `throw` and may
    have `shrapnel`, and a charge she plants has a `plant` (see
    [grenades-and-explosions.md](grenades-and-explosions.md)). A character's definition says
    `"weapon": "compact-gun"`, so **changing a character's weapon is one line**
    (`weapons.test.ts` shows it with the runner carrying a weapon that is not its own).
    `carriedBy(character, weapons)` (the
    registry's, `lib/weaponRegistry.ts`) gives what
    the rules and the views take: the weapon, its `Hold` and its `WeaponDesign`. Two
    characters may carry one weapon: a change to it changes it for both.
  - **A weapon is held at a place and turns about it**: the place is the character's (its
    `hold`, a `HoldPlace`: its held end is `side` to the holder's right, `height` up and
    `forward`), how far the muzzle is is the weapon's (`points.muzzle`); together they are a
    `Hold` (`weaponHold`: the place, and `length`), and it points from there at the target,
    `length` long. `aimWeapon` gives that pose and `muzzleOf` its far end: the origin of the
    player's shots (`muzzleFor`, the laser's beam too) and of the enemies' bolts. The player's
    comes round with her aim (`swings`: she turns to face a shot over a few frames, the
    weapon is on it at once), an enemy's stays on its right as it faces. A weapon of hers may
    have a place of its own (her definition's `holds`, by the weapon's id: her launcher's is on
    her shoulder; without one, her `hold`: `heldAt`). Move a muzzle
    by changing the character's `hold` or the weapon's `points`, nowhere else.
    `contentProblems` checks that every hold is over a barricade (something "low enough to
    shoot over" must be), an enemy's at its eye and within its shoulders, every character
    carries a weapon there is, and every weapon's grip comes before its support, both short
    of its muzzle.
  - **What a weapon does and what its holder does stay apart**: how fast its shots fly and
    what they take off whoever they hit are the weapon's (`Tuning.weapons`, `EnemyKind.weapon`,
    `DroneKind.weapon`);
    how often its holder fires, winds up and waits its turn are the character's
    (`fireInterval`, `windup`, `volleyGap`), with how many rounds it fires at a time, how far
    off its aim they go and how much of the weapon's damage each takes off her (an enemy's
    `burst`, `spread` and `damageShare`: see Enemies), and so is how far a bolt reaches
    (`ENEMY.boltReach`, `SHOOTING.reach`, a drone's range and `DRONE.shotOverreach`: a slower
    weapon's shots live longer, not shorter). A drone fires at its weapon's rate, when it is its
    turn (see Drones).
    How fast a weapon can fire at most is the weapon's (`fire.rate`): her gun's rate, a
    launcher's wait between rockets, and the soonest an enemy fires again (`fireIntervalOf`
    takes the longer of its own pace and the wait its weapon's rate leaves).
    The player's shots fly at her weapon's `speed` (one with no `hitscan`), and take its
    `damage` off the enemy they hit, as an enemy's take theirs off her (since phase 8: before,
    one hit, whatever its `damage` said). A magazine is the weapon's
    behaviour too, kept apart from what it fires (`lib/magazine.ts`: her weapons' lifecycle
    reads it to say whether the weapon may fire, and spends a round as it does; see below), and
    so is its recoil (`lib/recoil.ts`), which no rule reads, and its handling
    (`lib/handling.ts`, phase 9, below), which the rules read.
  - **How it fires** (`lib/fire.ts`, `WeaponDefinition.fire`, a `FireTuning`; phases 1 and 4
    of the owner's weapon spec): every weapon says what its trigger does, its `mode`, and how
    many shots (a tracer, a rocket, a grenade, or its beam coming on) a minute it fires at most,
    its `rate`: higher is faster (her assault rifle 500, the grenade launcher 75,
    the rocket launcher 20, her laser 1200). The rules wait `intervalOf` it between two shots
    (60 over the rate: 0.12 s, 0.8 s, 3 s, 0.05 s; the first three to the last bit what
    the files said as seconds before). `single`: one shot a press, held or not (the rocket
    launcher). `automatic`: shots at its rate while held, a click in between kept for when it
    is ready (her assault rifle; in an enemy's hands a mode means nothing, and the rounds of
    its type's burst leave at the rate). `burst`: a press asks for `fire.burst`
    shots (2 to 10), fired at its rate whether the trigger stays held or not, and a press on its
    way asks nothing more (no shipped weapon yet: `TEST_BURST_RIFLE` in the tests). `charge`:
    held, it charges: a grenade launcher's salvo fires as it is let go of, and a weapon's own
    `charge` (the PTR41's) fires by itself once full and is called off by letting go (see "A
    shot fired on a charge").
    `continuous`: a beam, on for as long as the trigger is held (her laser, see below); its rate
    is how often it may come on, so let go and held again it comes back once its interval is
    out (3 steps), and held on it spends nothing more. **One firing engine for every weapon**:
    `pullTrigger` (pure) takes the mode, the trigger and the shots asked of the weapon and not
    yet fired (its record's `pending`), and says whether it wants to fire this step and what
    stays asked: a kept click (`automatic`, at most one) or a burst's rest. The step calls it
    for whatever is in her hand, asks her record to keep that (`ask`), and waits after each
    shot. In an enemy's hands the mode means nothing: its AI says when it fires.
    `contentProblems` (`fireProblems`) wants a weapon to fire on a charge exactly when it has a
    salvo or a `charge` (never both, and a charge on shots only), in bursts exactly when it says
    how many shots, and a beam with no launcher, grenade,
    salvo nor magazine, and a `heat` only on a beam. The rate is the editor's Fire rate (the Firing part of a weapon,
    `Tuning.fires`, in shots a minute, so turning it up fires faster); the mode and the burst
    are its file's alone. It replaced three numbers that said the same thing as seconds between shots: her
    gun's `SHOOTING.fireInterval`, a launcher's `cooldown` and a grenade launcher's `cooldown`.
    A draft saved before reads either cooldown as its weapon's rate, 60 over it to the nearest
    (`readFires`).
  - **What a weapon is, and what one has been through, stay apart** (phase 2 of the owner's
    weapon spec). **Its configuration** is the same for whoever holds it and however many do,
    and nothing in a game changes it: its definition with the editor's tuning over it,
    `tunedWeapon(definition, tuning)` (`lib/weaponRegistry.ts`), a `TunedWeapon` (what its shots do,
    how it fires, its magazine, heat, recoil, handling, aim, rockets, grenades, salvo, throw,
    shrapnel and plant, each
    `null` that it lacks; the magazine is its file's with the editor's rounds and reload over
    it, so a `reserve` stays).
    It is the one place a file and the tuning are put together: the step reads it
    (`tunedWeaponOf`, `lib/step/tables.ts`: made once a setup and kept while it is the one
    played, see The step), and so do the roster (`rosterOf`) and the editor's Export and Save to
    project (`tunedContent`), so what is played is what is saved. Before, they each put the two
    together, and the export had left out the fire rate. **Her weapons' runtime state** is a
    record each, by weapon id (`GameState.weapons`, a `WeaponState`, `lib/weaponState.ts`): its
    `cooldown` (seconds until it may fire again, its interval after each shot, rocket or
    grenade), the shots asked of it and not yet fired (`pending`: a kept press, or the rest of a
    burst), its `magazine` (`null` while full; with a reserve, its `spare` rounds left too) and
    its `heat` (`null` while cold, see below). A weapon with no record is ready, full and cold.
    Only the step changes a record, by
    returning a new one, and firing one weapon changes no other's. Every cooldown is counted
    down once a step, before anything fires, in her hand or not (`update`), by one rule
    (`countDown`: under a millionth of a second left is none). So an interval of a whole number
    of steps is that many steps: her gun's had been counted apart, with `Math.max(0, …)`, and at
    600 a minute it fired every seventh step (about 514 a minute; the same at her 500).
    Putting a weapon away calls its reload off and drops its kept press; going down does the
    same to every one; coming back fills the magazines and their spare rounds, leaves every
    weapon cold, and leaves the cooldowns running. Which weapon
    is in her hand is the game's (`armed`), not a flag on each. Time is the step's: seconds
    counted down, never a clock. An enemy's weapon has no record: its holder keeps when it
    fires (`Enemy.cooldown`, its own pace held to its weapon's rate; `Enemy.burst`) and what is
    left in its magazine (`Enemy.magazine`: it reloads once it is empty, see Enemies). Her
    laser has a record like the others since phase 4; what its beam is doing (`GameState.laser`:
    the beam, the stroke it draws, the cuts queued) is the laser's, not its record's.
    Spare rounds and heat came in phase 5 (below), and what its firing has thrown her aim off
    (`handling`) in phase 9 (below); energy comes with the phase that uses it. Tested in
    `weaponState.test.ts`, and in `game.test.ts`: each record changes only as its weapon fires,
    her gun at 600 and 1200 a minute fires every 6 and 3 steps, and a fight with every weapon
    fired, emptied and reloaded leaves the content, the tuning and the setup, deep-frozen, as
    they were.
  - **What one of hers goes through: one lifecycle** (`lib/weaponState.ts`; phase 3 of the
    owner's weapon spec). **Its phase** (`WeaponPhase`, `weaponPhase`) is read off its record
    and what holds it (a `WeaponContext`: its magazine as tuned, its interval, whether it is in
    her hand with her up, whether a salvo of it is on its way out), never kept beside them, so
    the two cannot disagree: `unequipped` (not in her hand, or she is down: its cooldown runs
    on, nothing else), `ready`, `firing` (a salvo on its way out: its grenades leave at the
    salvo's own pace, the cooldown aside, and nothing cuts it short; or its beam on),
    `reloading`, `overheated` (its heat at full: it fires again only once fully cold, phase 5),
    `charging` (its own charge filling, the PTR41's: it may fire, and does once full) and
    `coolingDown`; since phase 10, `equipping` (picked, and not up yet) and `unequipping`
    (going away), read off the game's `switching` (see "Switching her weapons"). A shot, rocket
    or grenade is a step: the weapon goes from `ready` to `coolingDown` in it. Raising it to
    fire and lowering it after are drawn only (`WEAPON.raise`, `WEAPON.lower`); a switch was
    instant in the rules until phase 10 made it take time. **Its
    operations** each take a record and its context and give the record after, and a
    transition its phase does not allow gives back the very record it was given (a test says
    so of each): `update` (time passes for every one of hers, in her hand or not: cooldowns by
    `countDown`, a reload under way by `loadMagazine`, a heat by `warm`), `canFire` / `fire`
    (ready, or sending a salvo, with a round in it, not overheated: it waits its interval, a
    shot asked of it is spent, and a round leaves), `ask` (the shots the trigger asks of it,
    kept: refused while it is put away or she is down), `canReload` / `reload` (in her hand, a
    magazine not full with rounds to fill it from, not reloading, not sending a salvo), `loaded` (it would fire but for its cooldown: only so does it come up
    at what the trigger is held on, and a salvo go on), `outOfRounds` (a press clicks dry),
    `holdCharge` (how far its charge has filled: refused put away or in a switch),
    `unequip` (put away: its reload called off, the shots asked of it and its charge dropped), `unequipAll` (she
    went down: the same for every one) and `refill` (she came back: full, spare rounds too, and
    cold). Picking a weapon is the inventory's (`pick`, `lib/inventory.ts`, since phase 10; it
    was `equip`, in `lib/game.ts`), refused while she is down, for the key she has picked, and
    for a key with nothing on it; the step then puts the one in her hand away (`unequip`) and
    drops a salvo of it. **The orchestration is the step's, the firing each weapon's**: in
    parts 1 and 4 the step only calls these, and each kind of weapon only says whether it fired: her gun's
    `stepShooting` is handed a shot only once its weapon may fire (phase 4; it had kept the
    click itself before), a rocket
    goes as `fireRocket` and a grenade as `launchGrenade` once their weapon may, and a salvo
    (`stepSalvo`) charges only when it may and sends its grenades through `fire`. Then a
    reload begins on R, or by itself as the weapon in her hand is out of rounds (the last one
    gone, or taken up empty). It changed how the game plays in one thing, a bug the owner had
    fixed: a click kept for her gun (pressed while it reloaded or cooled down) fired once she
    was down, from where she lay, with no round spent; going down now drops it, and no weapon
    fires while she is down (`game.test.ts`). Otherwise the game plays as before: a scripted
    fight with every weapon on the fixtures, and on the yard and the arena as shipped, salvos
    included, replayed 2,500 steps each the same before and after, step for step, the bug's
    fix aside. Left out on purpose: the laser (its own record, `switchLaser`, until it is a
    weapon on key 4), the enemies (no record: their AI says when they fire), a click kept for
    every automatic weapon (only her gun kept one), and spare rounds, energy and heat (phase
    5). The laser and the kept click came in phase 4, spare rounds and heat in phase 5 (below).
  - **Every firing mode, and her laser a weapon on 4** (phase 4 of the owner's weapon spec).
    Her laser is a weapon file of its own (`content/weapons/laser.json`, `continuous`, rate
    1200), named by her definition's `laser` and held where her gun is (`slotsOf`,
    `GameSetup.laser`; since phase 1 of the loadout, on the key her `loadout` puts it on: see
    "Her loadout"): 4 takes it up as 1 to 3 take up the others (`pick`), and the left
    button fires it, its beam on while held (`firesBeam` says a weapon fires one). F and the
    right button no longer have to do with it (F sets off her C4 since 2026-12-31): the beam no longer stays on by itself (the old toggle,
    `switchLaser` and its `latched`, are gone), and it is never on with another weapon in her
    hand. It joined the lifecycle: its beam coming on is it firing (its interval waited, as a
    shot's), its phase is `firing` while the beam is on, putting it away or going down turns
    the beam off, and it never reloads. Its file keeps the fields every weapon has: its `shot`
    is how its beam looks (`beamStyleOf`, `engine/laserBeam.ts`: `color` the glow and the light,
    `impactColor` the sparks, `width` the core; `CUTTER` was those numbers), and its `tuning`
    is there but read by nothing, as a beam fires no shots: `Tuning.weapons` leaves it out, the
    editor shows only its Firing (and its Heat, since phase 5), and `Tuning.fires` has every weapon (`FIRES`,
    `tuning.schema.ts`). Its model is drawn from primitives in the rifles' form (its `look`:
    violet); a model of its own would go in with `pnpm asset:add --kind weapon`. Its damage is
    the cut, as before (see Laser). `contentProblems` wants her laser to fire a beam, no other
    key of hers to, and no enemy to carry one. The kept click is now the engine's, for every
    automatic weapon (an automatic grenade launcher keeps one too, as the tests' does); a burst
    keeps its rest in the same `pending`. Otherwise the game plays as before: the phase 3
    replay (every weapon, 2,500 steps each, on the fixtures, a salvo, the yard and the arena)
    gave every step's state and events the same before and after, the laser's key and the
    fixtures' automatic grenade launcher keeping a press aside, and the same again with that
    press patched out.
  - **What she has to fire with: spare rounds and heat** (phase 5 of the owner's weapon spec;
    `lib/magazine.ts`, `lib/heat.ts`, `lib/weaponState.ts`). Each is counted in her weapon's
    record, by the step, in its seconds: never a clock nor a timer of the page. **Spare
    rounds**: a magazine may keep a `reserve`, its file's alone (the editor changes its `rounds`
    and `reload`, `MAGAZINE_SETTINGS`), and its record its `spare` rounds left. A reload is
    still whole: as it ends it takes as many as the magazine lacks, or what is left
    (`loadMagazine`), and called off it takes none. With none left, R does nothing, an empty
    magazine does not reload by itself (`canReload`, `canRefill`), and a press clicks dry; coming
    back after going down fills them. Her frag grenade alone keeps one (3), as there is nothing to
    pick rounds up from (her C4 fills by itself instead, after a cooldown: `recharge`) (`TEST_RESERVE` in the tests); the HUD shows what is left beside its
    rounds, "1/1 +3" (`MagazineHud.spare`), and nothing for a weapon without. **Heat**: a weapon
    whose file has a `heat` (`beam`: seconds of beam from cold to full; `cool`: seconds from
    full to cold) heats while its beam was on through the step before, and cools otherwise, in
    her hand or not, at once, cutting or not (`warm`, in `update`; a cold weapon's heat is
    `null`). At full it is overheated: `canFire` refuses, its beam goes off that step,
    `laserOverheat` is heard once (a recording the owner gave, `laser-overheat.mp3`), and it fires
    again only once fully cold; a trigger still held then lights it again, and a press while
    it is overheated does nothing (no click). Her laser has 4 s of beam and cools in 2. Only a
    beam heats (`fireProblems`). The editor tunes it (her laser's Heat part, `Tuning.heats`:
    Beam time, Cooling time), and Export and Save to project write it. The HUD draws it as a bar
    on slot 4 (`herHeats`, `heatHud`: in twentieths, rounded up while overheated), red with
    "Overheated" while it is locked, and the weapon shows it: its muzzle glows as it heats, and
    overheated it smokes (`engine/heatView.ts`, see Laser). **Left out**: energy (no weapon uses any yet), and the
    enemies (no record, no heat). A reload was the step's since phase 3, and putting a weapon
    away still calls it off. It changed how the game plays in what was agreed alone: her laser
    overheats. A scripted fight replayed 2,500 steps each, on the fixtures, the fixtures' laser
    with a heat, a salvo, and the yard and the arena as shipped, gave the same state and events
    before and after on the fixtures and the salvo; on the yard the first difference is at step
    1,200 (her laser held from 960, 4 s on), on the arena at 2,450; and with heat patched out of
    the step, all five gave every step's state, events and laser calls the same as before. The
    levels' content versions changed (leaderboard bests start again), and so did the game
    server's content hash and bundle (a merge redeploys it); its rules hash did not.
  - **Carried, ready or aimed** (`Stance`, `holdWeapon`): lowered across the body with nothing
    going on, up while firing. The player's stays on what it was last fired at for
    `WEAPON.aimHold`. An enemy's goes by its mood (`enemyStance`: patrol lowered, search
    ready, chase aimed, at the player while it winds up, else at where it last knew them),
    and what is behind it (beyond `WEAPON.aimTurn`) is not aimed at through its own body. It
    comes up in `WEAPON.raise` and down in `WEAPON.lower`: this easing is drawing only, the
    rules never wait for it.
  - **Kicked and reloaded, drawn only** (`createArmament`'s `fire(recoil)` and `reloading`).
    A shot of a weapon with a `recoil` draws it pushed back along its barrel by `kick` and
    its muzzle tipped up by `climb`, easing back over `settle` of game time (`kickedPose` over
    the pose, never kept in it: settled, the weapon is where the rules have it, to the
    millimetre, `hold.test.ts`). A reload draws it let down and turned across her body
    (`WEAPON.reloading`, `reloadPose`), her left hand going back from the handguard to the
    breech and pushing twice; never while it is aimed (the laser's aim wins), and a reload
    drops the aim held after a shot, so it shows. Nothing moves where a shot leaves from:
    nothing fires while a magazine reloads. Her assault rifle's, her grenade launcher's and,
    since phase 9, her rocket launcher's (8 cm back, 5° up, the view 1°, settled in 0.4 s). What
    a weapon's `handling` throws her aim off is the rules' and is not this (see "How her weapons
    handle").
  - **Drawn from primitives** (`createWeapon`, from a `WeaponDesign`: the weapon's look and
    its grip and support, `designOf`; `createArmament({ root, hold, design, … })` takes both
    as values): a stock, receiver, grip,
    magazine, handguard and barrel, each a closed mesh (so the laser cuts it with its holder:
    it is among the enemy's `Sliceable` parts), and a sight strip in the colour of its shots
    (unlit, so it reads as glowing). Its barrel runs along +z from the held end, `Hold.length`
    long. A look with `"form": "tube"` (`WEAPON_FORMS`; a rifle without one) is drawn as a
    launcher instead (`tubeWeapon`): a low-poly tube from behind the shoulder to the muzzle,
    flared behind, a grip under it, a sight on its left side with a glowing lens, the left hand
    under the tube. `"form": "ball"` is a grenade held in both hands (`ballWeapon`: a body, a band
    in its accent, a fuse head and a lever), and `"form": "slab"` a charge held in both
    (`slabWeapon`: a slab with a lamp, the C4); nothing is drawn while either is `gone` from them.
    **It is drawn as one mesh** (`WeaponView.drawn`, `Armament.drawn`): its
    body's parts in one slot, its glow's in another, two draw calls where a mesh a part was
    eight. The laser still cuts the parts one at a time, hidden (`WeaponView.meshes`): merged,
    they overlap (the barrel inside the handguard), and the slicer cannot close a cut through
    shells that overlap (59 open pieces in 602 cuts of a box inside a box). An enemy's shadow
    follows `drawn`. `createMuzzleFlash` is a flash at the muzzle for `WEAPON.flash` seconds on
    each shot
    (`CharacterView.fire()`, `EnemyView.fire(id)` from the step): unlit and additive, never a
    light, which would recompile every material.
  - **Or from its model** (`assets/weapons/<model>.glb`, the definition's `model`; how to bring
    one in: `assets/weapons/README.md`). **A model is a look, as a prop is**: the muzzle, the
    hands' points and every rule stay the definition's. `pnpm asset:add --kind weapon` lays
    the file in the weapon's frame before it ships (`layWeapon`, `infra/weaponModel.ts`;
    `weaponFrame`, `lib/weaponModel.ts`: its longer flat side the barrel's line, its end of
    smaller cross-section the muzzle, the middle of that end on the axis, its butt at 0), and
    the game scales it for its far end to be at `points.muzzle`
    (`createWeapon(design, length, shape)`). The hands go where the model is at `grip` and
    `support` (`handPlaces`: a slice of it at each; shortcut: a magazine or a scope in a slice
    pulls a hand toward it). Each view loads the models its holders carry once (`createWeaponShapes`, from the page's
    store: `CreateGameParams.weaponModels`, `weaponModelsOf`; `weaponModelsOf` is the files' urls,
    nothing fetched) and arms them again when one is in: hers every weapon her loadout carries as
    the game starts (`PlayerLook.carriedModels`, since phase 3 of the loadout), the enemies' the
    weapon of each type that can spawn; until then, without one and when it fails to load, the drawn weapon stands in. Its
    meshes share the shape's geometry with their own copies of its materials (to fade and
    flash); a cut piece keeps the shape's own, opaque (`Armament.surfaces`). The look's `bulk`
    then only sizes the flash. Done when it held: Meshy's Iron reaper, an 11 MB GLB, came in as
    `iron-reaper` with one command (0.35 MB, laid the right way round), was picked in the Fit
    tab's Carries and fitted by its points, drawn in the player's and the runners' hands in a
    game, its muzzle where the rules fire from (`hold.test.ts`, to the millimetre), and cut
    with a runner by the laser, its pieces textured (`enemies.test.ts`, and in a browser).
  - **The models hold it with their arms bent to it** (`createArmament`). The clips know
    nothing of a weapon, so each frame, after the animator, the three bones of each arm are
    turned again (`findArms` finds them by name at load: `…RightArm`, `…RightForeArm`,
    `…RightHand`, as Mixamo and Meshy.ai name them): `bendArm` (pure) says where the elbow
    goes for the wrist to be where the grip is, the right hand on the grip and the left under
    the handguard. **The weapon is then placed from the right hand**, wherever it got to, so
    it is in the hand even out of reach, and stays in it when the arms are let go: going down
    releases them to the death clip (`alive: false`, over `WEAPON.release`).
  - **The fingers are closed in the mesh, at load** (`closeHands`). The
    models have a hand bone and no finger bones, and their hands are modelled open: nothing
    could curl them while the game runs. So the vertices that go with a hand bone, past the
    knuckles, are turned joint by joint toward the palm (`FINGERS`), into a hook that goes
    round a grip. Once per loaded model (copies share the geometry); the editor's preview
    loads its own and keeps the open hands.
  - **Every model holds a drawn weapon in two hands**: there is no case for a model whose arm
    is its weapon. `enemy-type-2/model.glb` as it is now has a cannon for a right forearm and holds
    its weapon with it, until it is replaced by a model with two hands; its `hold` is
    type 1's until then.
  - **Stand-ins carry one too**: the capsule, the robots and a model with no arm bones have
    the weapon drawn where it is held, with no hands on it.
  - **Tests**: `hold.test.ts` builds a small rigged model in a T and checks that the muzzle
    drawn is the one the rules give, to the millimetre, whatever is aimed at; the views'
    tests check the same through `CharacterView.muzzle()` and `EnemyView.muzzle(id)`. Keep
    that true: a weapon that looks right and shoots from somewhere else is the bug this
    design is there to prevent.
  - **Fitted in the workbench, tuned in the editor**: holds, looks and points are content,
    `WEAPON` a constant. They are fitted in the workbench's Fit tab, with sliders from
    `HOLD_FIELDS` and `WEAPON_FIELDS` (`lib/weapon.ts`): the definitions' schemas
    (`holdSchema`, `weaponLookSchema`, `weaponPointsSchema`) are built from the same rows, so
    a slider and a file cannot disagree. What its shots do (`speed`, `damage`) is the
    editor's Weapons section (`TUNING_FIELDS.weapons`).
  - **Done when it held**: the runner's `"weapon"` changed in its file from its light rifle
    to the soldier's rifle, and nothing else, gave it the soldier's rifle in its hands, its
    points and muzzle, and its fat red bolts at the rifle's speed and damage (a test, and a page
    in a browser). Moving the weapons out of the characters' files changed no fight:
    `weapons.test.ts` held every character's weapon to what its definition had, and replayed a
    fight on the yard with the arms as they were and as they are, step for step.
  - **The enemies' two rifles are gone** (2026-12-24, at the owner's ask): the soldiers and the
    runners fired one bolt at a time from a rifle and a light rifle of their own
    (`content/weapons/rifle.json`, `light-rifle.json`), and carry her assault rifle now, firing
    it in bursts out of its magazine (see Enemies). `weapons.test.ts` holds her weapon to what
    her definition had (`AS_SHE_WAS`) and replays her side of that fight against the enemies as
    they are. `enemyWeaponProblems` lets an enemy carry a weapon with a magazine (it reloads),
    a hitscan (in its hands the shots fly, at the weapon's `speed`) and a handling (not read:
    its type aims and spreads its own); it still refuses grenades, a beam and a charge. A
    draft's settings for the two rifles are read by nothing (`parseSavedTuning` keeps the
    weapons there are), and neither is what an enemy's bolt did, saved before weapons were
    content: it tuned those rifles.
- **Her assault rifle** (`content/weapons/compact-gun.json`, on key 1; phase 1 of the owner's
  weapon spec): the compact gun made into it. Its id stays `compact-gun` (an id never changes
  once shipped: saved settings are kept by it); its label is "Assault rifle". Automatic, 500
  shots a minute held (0.12 s apart); a magazine of 30, reloaded whole in 2.2 s (R, or by itself once
  empty), so slot 1 shows its rounds as slot 3 does; a recoil, only seen (2 cm back, 2° up, the
  view 0.3°, settled in 0.1 s, before the next shot). Its shots hit at once, out to 90 m (its
  `hitscan`, phase 7, below), each taking its `damage`, 25, off an enemy (a soldier's 75 is
  three; phase 8, below). It climbs and spreads as it fires (its `handling`, phase 9, below:
  0.15° up a shot and up to 0.1° aside, a 0.3° cone at rest opening 0.15° a shot to 1.5° more,
  1° more at a run and 2.5° in the air, back at 8° a second), and it keeps no spare rounds (a
  `reserve` would give it some, phase 5). The soldiers and the runners carry it too, since
  2026-12-24: in their hands its shots fly (at its `speed`, 60 m/s, which nothing of hers
  reads), in bursts out of its magazine, each taking their type's share of its damage off her
  (see Enemies).
- **What the launchers fire: one projectile engine** (`lib/projectiles.ts`, `lib/inFlight.ts`;
  phase 6 of the owner's weapon spec): rockets and grenades, from the shot to the burst,
  whoever fires them.
  - **What one is, and what one has been through, stay apart**, as for the weapons. What it is
    is its weapon's, as tuned, read once a step and the same for her and the rocketeers
    (`projectilesOf` → `ProjectileDefinitions`): each launcher's `RocketDefinition` (its speed,
    half its length, its `launcher`) and each grenade launcher's `GrenadeDefinition` (its speed,
    its `grenade`). What one has been through is the state's, a `ProjectileInFlight` each (its
    id, its weapon, who fired it, where it is, how fast it goes; a rocket's metres flown, a
    grenade's fuse and body), in a list of its kind's (`GameState.rockets`, `grenades`). The
    tables the step had built twice over (`launchersOf`, `grenadeTuningsOf`) and the two places
    a rocket's length was halved went into it.
  - **Both are bodies in the physics engine's world** (since 2026-12-20, the owner's call: "as
    real as possible"): a rocket a capsule rod pushed by its motor, dragged by the air and
    pulled by gravity, its fins holding its nose into its flight (`sendRockets`,
    `settleRockets`); a grenade a ball (`flyGrenades`). One world step moves both: the rockets
    are sent into it, the grenades, then it steps once, and each kind reads what it touched
    (see Rocket launcher). Before, a rocket flew straight, swept exact on boxes, and stayed out
    of Rapier: a straight shot with no gravity gained nothing from it. A contact hook now keeps
    "never its shooter" (`BodiesPort.addRod`'s `ignoring`), and the laser's cut takes a cut
    rocket's body out of the world.
  - **Made and ended alike** (`lib/inFlight.ts`): each is made with its kind's next id
    (`launchProjectile`), from its definition (`fireRocket`, `launchGrenade`). Each step its
    motion gives each a fate (it flies on, it bursts, or it is gone) and `endFlight` keeps
    those flying and ends the rest, once: what ended is in flight no more, so nothing bursts
    twice, and the world takes out each grenade that ended. One whose weapon fires no projectile
    is gone, nothing bursting: a rocket burst on the spot before (it cannot happen in a game).
  - **One call in the step** (part 7, `stepProjectiles`): the rockets sent, then the grenades,
    the world stepped once, then what each touched read (without a world nothing moves: they
    wait), every burst of the step returned, the rockets' first, and the hits of a dud rocket
    (see Rocket launcher). The step makes each burst an explosion, as before (`explode`, its blast
    found with `blastOf`).
  - **What ends one**: a rocket at the first thing it touches once its fuze has armed, or at
    its `range` (100 m at most in the editor), or lost under `ROCKET.lost`; a grenade as its
    `detonation` and its fuse say, or lost under `GRENADE.lost`. The map's edge (the world's
    walls, unseen) holds the grenades; a rocket flies over it (it bounds the people, not the
    rockets: the edge is a layer of its own, which rockets do not meet) and bursts at its range,
    out past the floor. A grenade that touches
    the floor and someone in one step, and bursts on both, hits the one square, whichever touch
    the world lists first (since phase 8: before, the first listed won, and a square hit could
    be missed). Projectiles never meet one another.
  - **Not this engine's**: her gun's shots (since phase 7 they hit at once, below), and the
    enemies' bolts and the drones' shots, `Flight`s of tracers (`lib/shooting.ts`) that hit
    and are gone.
  - **Played the same**: no content file, tuning or part of the state changed shape. A scripted
    fight with every weapon (the fixtures, a salvo launcher, grenades set to `timed`, a hot
    laser, and the yard and the arena as shipped, rocketeers included), replayed 2,500 steps
    each, gave the same state, events, physics world and laser calls at every step before and
    after. Every level's content version, the content hash, the rules hash and the game
    server's bundle stayed as they were. Tested in `inFlight.test.ts`, `projectiles.test.ts`
    (the definitions from the fixtures, rockets flying with no world, the world stepped once a
    step, a rocket and a grenade bursting in one step on a real Rapier world, each once, and
    the world empty after) and the motions' own tests.
- **Her shots hit at once: one hitscan engine** (`lib/hitscan.ts`, `lib/shooting.ts`; phase 7
  of the owner's weapon spec).
  - **One ray for every ray of the rules** (`castRay`): from an origin along a direction,
    between `near` and `far` (both counted), it finds the nearest of the blocks it is given,
    the targets it is given (each with an id) and the floor, and says where, how far and which
    target (`RayHit`; `null` for none). At the same distance a block comes first, then the
    targets in their order, then the floor; a ray that starts in a block or under the floor
    meets it at once. The crosshair's point (`aimPoint`), the laser's beam (`castBeam`) and a
    flying shot's sweep (`sweepProjectile`) go through it, each as it was: `lib/ray.ts` is
    unchanged.
  - **Her gun's shot** (`fireHitscan`, called by `stepShooting` when her weapon has a
    `hitscan`): a ray from her muzzle toward the crosshair's point (`aimShot`, as before), out
    to the weapon's `range`. It meets the blocks, the floor and the enemies still up after part
    2, and nothing else (not the drones, the pieces, the rockets nor her), and goes through
    nothing. What it meets is hit in part 6 of the same step, as a flying shot's is (its
    weapon's damage, through the damage resolver since phase 8), with an impact where it hit;
    no new event. A
    muzzle cannot be past a wall (it reaches about 0.3 m past her 0.8 m box, and the thinnest
    block is 0.6 m), and one in a wall hits it at the muzzle (`shooting.test.ts`). A gun of
    hers without a `hitscan` still fires shots that fly.
  - **Its tracer is drawn only**: each shot leaves a `Tracer` (`id`, `from` the muzzle, `to`
    what it hit or the end of its range, `age`) in `GameState.shots.tracers` (`Shots`: the
    `Flight` and its tracers), aged by the step and gone after `SHOOTING.tracerLifetime`
    (0.08 s). The rules read nothing of one: a game with its tracers stripped plays the same
    (`game.test.ts`). `createTracerView` (`engine/tracers.ts`) draws each as a streak in the
    weapon's `shot` look, running from the muzzle to the hit in 0.05 s (`tracerStreak`,
    `TRACER_LOOK`, `lib/tracerLook.ts`), a third of the line long (at least the shot's
    `length`); its impact is drawn with the others (`createShotView`).
  - **Shots, tracers and impacts are copies of two shapes** (`engine/shots.ts`,
    `engine/tracers.ts`; phase 6 of the rendering plan): every shot in flight and every
    tracer's streak, whoever's and of whatever weapon, is a copy of one bar (`barsOf`: a box a
    metre a side, sized and coloured a copy as its weapon's `shot` says), and every impact a
    copy of one ball (`flashesOf`: sized, coloured and faded a copy). Two draw calls for all
    of them, where each was a mesh of its own and each impact made a material as it landed.
    The shapes are the game's, shared by every view that draws with them
    (`engine/crowd.ts`); a view adds what the state holds each frame and keeps nothing, so a
    shot that is gone is simply not added again. Past `BAR_COPIES` (160: 64 until a burst's
    shrapnel, 48 bars a grenade, was drawn with them) or `IMPACT_COPIES` (64) one more is not
    drawn. The flashes are drawn before a frame's other see-through
    things (`IMPACTS_FIRST`). See [content.md](content.md)'s "What there are many of is drawn
    in copies".
  - **Content and the editor**: a weapon's file says `"hitscan": { "range": 90 }` (her assault
    rifle's alone; `HitscanTuning`). The editor tunes it (its Hitscan part, `Tuning.hitscans`:
    Range, 10 to 120 m) and hides its Speed, which stays in its file, read by nothing, unless
    a type of enemy carries the weapon (her assault rifle: its Speed is how fast their shots
    fly); Export and Save to project write it, and a draft saved before it takes the file's
    range. `contentProblems` wants a hitscan only on a weapon that fires shots (no launcher,
    grenade, salvo nor beam). An enemy may carry one since 2026-12-24: in its hands the shots
    stay bolts that fly.
  - **The laser stays a beam**: no damage a second and no energy (its damage is the cut), its
    `castBeam` through `castRay`. Where the beam meets the meshes (`createBeamMeet`,
    `contactOf`) moved from `engine/laserBeam.ts` to `engine/beamMeet.ts`; `laserBeam.ts`
    only draws.
  - **It changed how the game plays in what was agreed alone**: her shots hit at once. A
    scripted fight replayed 2,500 steps each (the fixtures, the fixtures with her gun hitting
    at once out to 90 m, a salvo, grenades set to `timed`, a hot laser, and the yard and the
    arena as shipped) gave every step's state, events, physics world and laser calls the same
    before and after on the fixtures, the salvo, `timed` and the hot laser; on the fixtures
    with her gun hitting at once, the yard and the arena, the first difference is at step 15,
    her first press. With `hitscan` taken out of every weapon, all seven were the same as before
    at every step; and the code before, with each of her shots swept 90 m at once, was the
    same as after at every step. The levels' content versions changed (leaderboard bests start
    again), and so did the game server's content hash and bundle (a merge redeploys it); its
    rules hash did not.
- **Every hurt through one damage resolver** (`lib/damage.ts`; phase 8 of the owner's weapon
  spec): weapons say what they do as damage, and one function takes it off.
  - **What a hurt is** (`Damage`): who it is on (`to`: an enemy's id, or a player's, from her
    seat: `playerId`, `lib/seats.ts`, -1 in single-player), how many points (`amount`), what it is (`kind`: `shot`, `strike` for a square hit,
    `blast`, `cut`) and where it came from (`from`: an enemy wounded turns to it; `null` for
    nowhere). It is not an event and is kept nowhere: the step makes the list and hands it on.
  - **Who a weapon reaches is decided where it was**: the shots' sweep and the hitscan's ray
    (ids hit), a blast's share and its sight lines (`blastWounds`), the laser's cut, the
    bolts' flight. The resolver only takes it off: `resolveDamage` is given the enemies, her
    vitals, the damages and whether she is untouchable, and gives the enemies and her vitals
    after them, and who went down.
  - **One call is one moment, so nothing counts twice**: what one target takes in a call is
    summed and taken off at once (a burst's blast and its square hit together), so someone goes
    down once, and with a burst's cry once. Two bursts are two calls, each taking its own.
    Nothing is taken off anyone already down, and nothing off her while shielded or
    untouchable (`damage` in `lib/vitals.ts`). An enemy left with some flashes, and flinches
    or turns to where it came from (`wounded`); one left with none goes down (`felled`). A cut
    takes all and slices it, with no flash (`damageEnemies`, the laser's `cut`).
  - **Health is in points for everyone**: her 100, the soldier's and the rocketeer's 75, the
    runner's 50 (a type's `health`, the editor's Health: 5 to 250, in 5s). Her assault rifle
    takes 25, a drone's shot its weapon's `damage` (the drone gun's 25; until phase 3 of the drone
    plan a constant, `DRONE.shotDamage`), a grenade's square hit 25 and
    a rocket's 10 (on her or an enemy alike), a blast its `blastDamage` at its centre (40 a
    rocket's, 100 a grenade's), and an enemy's bolt its weapon's `damage` off her, as before
    (since 2026-12-24 its type's `damageShare` of it: see Enemies).
    `EXPLOSION.hitWorth`, `VITALS.boltDamage`, `hitEnemies`, `woundEnemies` and `sliceEnemies`
    are gone; `GameState` kept its shape (`Enemy.health` is in points).
  - **The step's parts keep their places**: 6 (her shots and the drones', one call), 7 (one
    call a burst, on her and the enemies alike: her blasts were taken off in part 10 before),
    9 (the laser's cuts) and 10 (the bolts, one call a type).
  - **Left out, as the game has none of them**: hit locations, critical hits, armour and
    resistances, damage over time, and falloff for shots (a blast's stays). Who may hurt whom is
    as it was: a blast hurts everyone in it, whoever fired it; shots hit the other side only.
    Kill credit too: the score counts every enemy down, whoever downed it.
  - **A draft saved in hits** (an enemy type's `maxHealth`) is read in points, 25 to a hit
    (`parseSavedTuning`), and keeps no `damage` of a weapon no enemy carried then (her assault
    rifle and her grenade launcher take their files' 25; of the weapons there still are, an
    enemy carried the rocket launcher alone: `CARRIED_IN_HITS`). The API is untouched: it keeps
    a draft as it is given.
  - **It changed how the game plays in what was agreed alone**: a rocket's square hit takes 10
    off an enemy (25 before), and a grenade's hits the one it touched. A scripted fight
    replayed 2,500 steps each (the fixtures, hitscan, a salvo, `timed`, a hot laser, the yard
    and the arena as shipped) was the same before and after at every step on the fixtures, the
    salvo and `timed`; the others first differ at steps 542 to 1,794, each a rocket's square
    hit. With those two put back as they were, all seven were the same at every step (her
    health exactly, an enemy's to a millionth of a point: a share of 25 points and 25 times a
    share of a hit differ in the last digit), the laser called the same: the grenades' rule
    never came up. The levels' content versions changed (leaderboard bests start again), and
    so did the game server's content hash and bundle; its rules hash did not.
- **How her weapons handle: recoil in the rules, spread, and an aim of their own**
  (`lib/handling.ts`; phase 9 of the owner's weapon spec): her assault rifle climbs and spreads as
  she fires it, wider as she moves and in the air, and each of her weapons aims at a speed of its
  own.
  - **Its recoil turns where the next shot goes, never the camera**: each shot of a weapon with a
    `handling` adds `vertical` degrees up and up to `horizontal` left or right (rolled) to what its
    firing has thrown her aim off (`climb`, `recoil` in `lib/weaponState.ts`), kept in its record
    (`WeaponState.handling`: `up`, `right` and `bloom`, in degrees; `null` while settled). The next
    shot's aim ray is the crosshair's turned by it (`turnAim`: up about her right, then aside about
    the turned up) before its point is found (`aimPoint`), so a burst held climbs, and pulling the
    mouse down by as much keeps every shot on the crosshair's point (`game.test.ts`). The camera,
    the ray the engine casts, what she faces and the laser are never moved by it.
  - **It comes back once she stops firing** (`recover`, in `update`): at `recovery` degrees a
    second, straight back, and the firing spread with it; only in a step that begins with that
    weapon's cooldown already out, so never between two shots of a burst held; in her hand or not.
    Coming back from down clears it (`refill`). A weapon with no `handling` has none.
  - **Its spread is a cone round where it is aimed** (`coneOf`, `spreadShot`): `spread` at rest,
    `bloom` more a shot fired (up to `maxBloom` more, and back with the recoil), up to `moving` more
    at her full speed over the floor (`movingShare`: her speed as a share of the character's), and
    `jumping` more while she is off the ground. A shot goes anywhere in it alike (uniform over the
    disc it makes where it was aimed), rolled from the game's seed and the shot's id (`chance`,
    `lib/hash.ts`), never `Math.random()`: a game replays the same, and another seed sends its shots
    elsewhere. Shots that hit at once and shots that fly spread alike.
  - **What is drawn follows the rules, and nothing drawn is read** (`engine/drawnCamera.ts`
    turns the view, `engine/hudReports.ts` tells the crosshair): the
    view is turned by the offset of the weapon in her hand (`aimTurnOf`, between the last two steps
    as the rest is drawn, `aimTurnAt`), so the crosshair, in the middle, is where its next shot goes
    before its spread; its ticks open to the cone's edge (`spreadOf` → `spreadPixels`, in half
    pixels, `GameEvents.onSpread`, `Crosshair`; at rest, 4 px, as before). The drawn recoil
    (`recoil`) stays on top of it, only seen, and her weapon points at where each shot went (`aim`).
    Tests: a game with the drawn recoil at none and at its most plays the same; one replayed plays
    the same; three.js turning a camera as the view is turned gives `turnAim`'s direction
    (`handling.test.ts`); 30 and 144 frames a second play the same 120 steps.
  - **Each weapon aims at a speed of its own** (`aim.speed`, an `AimTuning`, `aimingAt` in
    `lib/mouse.ts`): the camera's `mouseSpeed` times it while that weapon is in her hand
    (`aimSpeedOf`, `MouseLook.setAimSpeed`), the mouse only (the arrow keys turn as before): her
    assault rifle and her laser 1, her grenade launcher 0.9, her rocket launcher 0.8. The rules take
    the aim ray as it comes. Online, the mouse turns as before (`createOnlineGame` sets none).
  - **Content and the editor**: a weapon's file says
    `"handling": { "spread": 0.3, "bloom": 0.15, "maxBloom": 1.5, "moving": 1, "jumping": 2.5, "vertical": 0.15, "horizontal": 0.1, "recovery": 8 }`
    (her assault rifle's alone; `HandlingTuning`) and `"aim": { "speed": 1 }` (each of hers). The
    editor tunes them under the weapon (its Handling part, `Tuning.handlings`: spreads 0 to 5° or
    10°, recoil 0 to 2° a shot, recovery 1 to 40°/s; and Aim, `Tuning.aims`: 0.25 to 2 ×); Export
    and Save to project write them, and a draft saved before them takes the files'.
    `contentProblems` wants a handling only on a weapon that fires shots (no launcher, grenade,
    salvo nor beam). In an enemy's hands it is not read: an enemy's AI aims its own shots, and
    spreads them by its type's `spread`. There is no Accuracy setting: the spread is it.
  - **Feedback by weapon**: her assault rifle's crosshair opens and its view climbs; her rocket
    launcher has a drawn recoil (above); no new shakes; her laser as it was.
  - **Left out**: the enemies (their AI aims their shots, as before), a spread or kick for rockets,
    grenades or the beam, anything online (`server/` and `lib/online/` as they were), and switching
    weapons (phase 10).
  - **It changed how the game plays in what was agreed alone**: her assault rifle's shots climb and
    spread. A scripted fight replayed 2,500 steps each (the fixtures, hitscan, a salvo, `timed`, a
    hot laser, the yard and the arena as shipped, and the fixtures' gun hitting at once with
    `TEST_HANDLING`) gave every step's state, events and laser calls the same before and after on
    the fixtures, hitscan, the salvo, `timed` and the hot laser; on the yard, the arena and the
    handling gun the first difference is at step 15, her first press. With her assault rifle's
    `handling` and her rocket launcher's `recoil` taken out of their files, all seven shipped and
    fixture fights were the same as before at every step, and each of the eight was the same played
    twice. The levels' content versions changed (leaderboard bests start again), and so did the game
    server's content hash and bundle (a merge redeploys it); its rules hash did not.
  - **Seen in a browser** (the yard, the enemies frozen, at 1280 × 800): held 1.2 s standing, her
    assault rifle climbed the view 0.15° a shot and the crosshair's ticks opened from 4 to 20 px,
    the impacts inside them; let go, both were back in about 0.2 s. Walking, the ticks opened to
    15.5 px before a shot and 2 px more a shot, and closed by 12 px as she stopped against a wall;
    in the air, 34 px from the step she left the ground, closed again as she landed. Twenty pixels
    of mouse tilted the view 3.40° with her assault rifle, 3.06° with her grenade launcher and 2.72°
    with her rocket launcher, whose rocket pushed it back over her shoulder and tipped the view up
    0.92°, level again in 0.36 s.
- **Switching her weapons: an inventory, and a switch that takes time** (`lib/inventory.ts`;
  phase 10 of the owner's weapon spec): the weapon she picks is hers at once, and fires only once
  the one in her hands has gone away and it has come up.
  - **Her keys are a list** (`Carried`; `GameSetup.carried`): the weapons her loadout carries,
    the first on 1 (`onKey`: the weapon at `key - 1`, none past the list's end; `inHand`,
    `carries`, `WEAPON_KEYS`, which left `lib/game.ts` for it). The inventory knows no content: a
    key's weapon is known by its id, and its switch is the tuning's by that id. No wheel; since
    phase 3 of the loadout, Q takes up her other weapon (`otherKey`: see "The game plays her
    loadout"). Phase 10 gave her four slots (`hers`, `launcher`, `grenadeLauncher`,
    `laser`), phase 11 one table of them (`HER_SLOTS`), and phase 1 of the loadout the list (see
    "Her loadout").
  - **A pick changes `armed` at once** (`pick`): refused while she is down, for the key she has
    picked and for a key she carries nothing on. The step then lets go of the weapon in her hand as
    before (`unequip`: its reload called off, its kept press dropped, a salvo of it dropped, its
    beam off) and says so (the `armed` event). A switch begins (`GameState.switching`: `drawn`, the
    key of the weapon in her hands, and `up`, how far up it is, 1 up and 0 away), counted in part 1
    right after the pick (`stepSwitch`), in the step's seconds: the weapon in her hands goes away in
    1 / its `unequip` seconds, then the one picked comes up in 1 / its `equip`, what is left of a
    step once the first is away carried to the second; the switch is over (`null`) once it is up.
    Another key half way needs no rule of its own: what is in her hands goes down from where it is,
    then the third comes up, or, when it is the one in her hands, it comes back up from there. Going
    down ends a switch on the weapon picked (`settleSwitch`). A weapon with no `switch` comes and
    goes at once, and a switch of no time ends in the step it began in: the game as it was.
  - **Nothing fires during it** (`equipping` for the one picked until it is up, `unequipping` for
    the one going away: `switchPhaseOf`, read off `switching`, never kept): both refuse a shot, the
    beam, a salvo's charge, a kept press, a reload and a dry click, as `unequipped` does, and the
    weapon is not aimed at the crosshair. Its cooldown, heat and recovery run on (`update`). A press
    during it is lost; a trigger still held as it comes up works as at the end of a cooldown: an
    automatic weapon fires, the beam comes on, a salvo charges, and a single shot wants a new press.
    R does nothing, and an empty magazine reloads by itself once it is up.
  - **Drawn from the rules, and nothing drawn is read** (`drawnSwitch`, `stowPose`,
    `WEAPON.stowed`): the view draws the weapon in her hands (ahead of the last step by what the
    frame owes, as the rest is drawn) eased from where it is held down to her right side, muzzle
    down, by its `up`; they swap at the bottom (`CharacterView.wield`), and the launcher comes up
    onto her shoulder from there. Its heat's smoke follows the weapon in her hands. **The HUD**
    marks the slot picked at once, faintly, with a thin bar for how far the switch has gone
    (`WeaponHud.switching`, `switchShare`: the first half going away, the second coming up;
    "Switching" to a screen reader, and `aria-busy`), and the crosshair is dim until it is up. No
    sound: there is no recording of one.
  - **Content and the editor**: a weapon's file says `"switch": { "equip": 3, "unequip": 5 }` (in
    times a second: higher is faster; `SwitchTuning`). Her assault rifle 3 and 5 (0.33 s up, 0.2 s
    away), her laser 2.5 and 5 (0.4 s and 0.2 s), her grenade launcher 2 and 4 (0.5 s and 0.25 s),
    her rocket launcher 1.5 and 3 (0.67 s and 0.33 s). The editor tunes it under the weapon (its
    Switch part, `Tuning.switches`: Equip speed and Unequip speed, 1 to 20 /s by halves); Export
    and Save to project write it, and a draft saved before it takes the files'. The rocketeer
    carries her rocket launcher, its switch with it: an enemy never switches, so only hers is read.
  - **Left out**: anything online (`server/` and `lib/online/` as they were: an online match has
    no firing and no switching yet), the enemies, a sound, a wheel or a key for the last weapon
    (Q came with phase 3 of the loadout),
    and a registry of weapons (phase 11).
  - **It changed how the game plays in what was agreed alone**: her weapons take time to switch.
    A scripted fight replayed 2,500 steps each (the fixtures, hitscan, a salvo, `timed`, a hot
    laser, the handling gun, the yard and the arena as shipped, and the fixtures with switches of
    their own) gave every step's state, events and laser calls the same before and after on the
    six without a switch; on the yard, the arena and the fixtures with switches the first
    difference is at step 300, her first switch (on the yard, her rifle away in 12 steps and her
    laser up in 24, its beam on at step 335). With every weapon's `switch` taken out of its file,
    all nine were the same as before at every step, and each was the same played twice. Tests:
    `inventory.test.ts` (the steps a switch takes, a key half way, a switch of no time) and
    `game.test.ts` (what fires during one, 30 and 144 frames a second through switches). The
    levels' content versions changed (leaderboard bests start again), and so did the game server's
    content hash and bundle (a merge redeploys it); its rules hash did not.
  - **Seen in a browser** (the yard, the enemies frozen, a step at a time, drawn from her side):
    each pair of her weapons switched in the steps its two speeds give (her rifle to her rocket
    launcher 12 away and 40 up, her rocket launcher to her grenade launcher 20 and 30, her grenade
    launcher to her laser 15 and 24), the weapon in her hands swinging down to her side and the
    next coming up from there; the slot picked was marked from the press, its bar filling, and the
    crosshair dim until the weapon was up. A click while one went away and another while the next
    came up fired nothing, to each of her four weapons; a click once it was up fired.
- **One registry of weapons** (`lib/weaponRegistry.ts`; phase 11 of the owner's weapon spec): the
  weapons are their files and nothing else. `content/weapons/<id>.json` is the one copy of each,
  found by `infra/content.ts`'s glob and read by `readContent` against `weaponDefinitionSchema`;
  one pure module is the door to them, and no other file keeps a list, a table or a copy.
  - **What the door holds**: `findWeapon` and `weaponOf` (one weapon by its id; `weaponOf` throws,
    naming the ids there are), `weaponCategory` (below), `tunedWeapon` (moved from
    `lib/content.ts`), `tunedWeapons` (every weapon as tuned, by id, made once a step) and
    `tunedParts` (one part of each weapon that has it: the magazines, heats, handlings and switches
    the step reads), `tunedDefinition` (a weapon's file with the editor's tuning written in: what
    Export and Save to project write), `carriedBy`, `heldAt` (where she holds a weapon),
    `carriedOf` (the weapons a loadout carries, on her keys), `laserOf` and `launcherOf` (the
    first of them that fires a beam, rockets), `droneWeaponOf` (the weapon a type of drone carries,
    or `null`), `carriersOf` (who carries a weapon: the characters whose arsenal has it, then the
    types of enemy, then the types of drone, each by id), `weaponProblems` (every check of the
    weapons and of who carries them, run by `contentProblems`: a type of drone's since phase 3 of
    the drone plan, `droneWeaponProblems`, see Drones) and `weaponModelProblems`. Until
    phase 1 of the loadout it held `HER_SLOTS`, `slotsOf` and `herWeapons` (see "Her loadout").
    `WeaponDefinition` stays in `lib/content.ts` with the other definitions.
  - **What a weapon fires is worked out, never written** (`weaponCategory`): `beam` (it fires
    `continuous`), `rockets` (a `launcher`), `grenades` (a `grenade`, thrown by hand too), `planted` (a `plant`), `hitscan` (a `hitscan`),
    else `shots`. A file cannot say one thing and have the parts of another. The step reads it
    (what part 4 fires), so do the HUD (a key shows a launcher's reload) and the editor (a hitscan's
    shots have no speed). The checks read the parts themselves, so a file with two is refused for
    each, as before.
  - **The copies it took the place of**: about 25 lookups by id (`weapons.find(…)`, the editor's
    own map of the weapons, the Fit tab's), now `findWeapon` or `weaponOf`. Her four keys, written
    out in five places (`gameSetup`, the HUD's slots, `herWeapons`, the checks, the Fit tab), now
    `HER_SLOTS` (since phase 1 of the loadout, her `loadout`'s list: see "Her loadout"). The step's four tables of parts, each building every weapon's tuning again, now
    `tunedParts` of one `tunedWeapons`. The editor's export, which listed each part by hand, now
    writes every part the tuning has (`tunedDefinition`), so a new part cannot be left out of it.
  - **The schema and the type are one**: `WeaponSchemaIsItsDefinition`
    (`infra/content.schema.ts`) fails the type check when a field is in `weaponDefinitionSchema`
    and not in `WeaponDefinition`, or the other way, or optional in one only.
    `TunedPartsAreTheFiles` does the same for `TunedWeapon` against the file's parts.
  - **Three new checks** in `contentProblems`: a weapon on two of her keys (its state is kept by its
    id, so the two keys would share a cooldown and a magazine), two weapons with one id, and a
    weapon drawn as a model not in `assets/weapons/` (`weaponModelProblems`: the Fit tab shows it,
    and a test holds the shipped manifest to it). Left out: the editor's Save to project still
    does not run `contentProblems`.
  - **A new weapon is a file**: `pnpm asset:add` writes one from what every weapon has of the
    first (`look`, `points`, `shot`, `cutFace`, `tuning`, `fire`) and none of its parts, which are
    added to the file. `weaponRegistry.test.ts` shows it with a carbine written in the test as its
    file would be: `readContent` reads it, `contentProblems` passes it, it is on her key 1, and
    `stepGame` fires it as its file says: bursts of 3 shots 6 steps apart, each hitting at once,
    6 rounds, then 30 steps of reload, her aim kicked and back.
  - **The plan's names, and the fields that are them** (the files keep their names):

    | The plan            | The weapon's file                                          |
    | ------------------- | ---------------------------------------------------------- |
    | `category`          | none: `weaponCategory`, from its parts                     |
    | `fireMode`          | `fire.mode`                                                |
    | `fireRate`          | `fire.rate` (rounds a minute)                              |
    | `damage`            | `tuning.damage`                                            |
    | `magazineSize`      | `magazine.rounds`                                          |
    | `reloadTime`        | `magazine.reload` (seconds)                                |
    | `effectiveRange`    | `hitscan.range` in metres (a launcher's: `launcher.range`) |
    | `recoil.vertical`   | `handling.vertical`                                        |
    | `recoil.horizontal` | `handling.horizontal`                                      |

  - **Left as they are**: the drones' shots (constants in `DRONE`: no file, nobody tunes them;
    since phase 3 of the drone plan, a weapon of their own, `drone-gun.json`, see Drones), the
    beam's reach (`LASER.range`, a constant of `lib/laser.ts`, though it is a characteristic of a
    weapon), `readContent`, the groups of `TUNING_FIELDS`, the fixtures, and anything online
    (`server/` and `lib/online/` as they were).
  - **The game plays the same**: the nine scripted fights of phase 10 replayed 2,500 steps each,
    and every step's state, events and laser calls were the same before and after. The levels'
    content versions, the content hash and the rules hash did not change, nor did the scripted
    client's bundle. The game server's bundle changed in layout only (`firesBeam` in the
    registry's module, two modules in another order): the same code, but a new fingerprint, so a
    merge redeploys it once.
- **Every weapon behaviour tested** (phase 12 of the owner's weapon spec, its last): the plan's
  27 items checked against the tests the phases had written, and a test for each gap, on the
  fixtures alone (one new: `TEST_ASSAULT_RIFLE`, her gun with every part the shipped assault
  rifle has but its switch). Tests only, but for one bug they found, fixed by agreement (below).
  - **Where each item is tested** (under `src/modules/game/`; "new" is phase 12's):

    | The plan's item                | Tested in                                                                                                                                                                              |
    | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | Ammunition consumption         | `lib/magazine.test.ts`, `lib/weaponState.test.ts`; `lib/game.test.ts` ("its magazine": a round a grenade)                                                                              |
    | Reload lifecycle               | `lib/magazine.test.ts`, `lib/weaponState.test.ts`; `lib/game.test.ts` (by itself, on R, called off); new: the assault rifle through its magazine, firing as it is in                   |
    | Fire-rate restrictions         | `lib/fire.test.ts`; `lib/game.test.ts` (a press sooner than its rate is lost; shots a whole number of steps apart)                                                                     |
    | Weapon switching               | `lib/inventory.test.ts`, `lib/weaponState.test.ts`                                                                                                                                     |
    | Cooldown                       | `lib/weaponState.test.ts`; `lib/game.test.ts` (fires again only once its cooldown is over)                                                                                             |
    | Energy consumption             | none: no weapon uses energy (phase 5). The laser's heat runs the other way: `lib/heat.test.ts`, and through the step ("her weapons' resources")                                        |
    | Firing modes                   | `lib/fire.test.ts`, `lib/salvo.test.ts`; `lib/game.test.ts` (phase 4: single, automatic, burst, continuous; the salvo)                                                                 |
    | Damage calculations            | `lib/damage.test.ts`                                                                                                                                                                   |
    | Explosion falloff              | `lib/explosions.test.ts`                                                                                                                                                               |
    | Projectile lifetime            | `lib/rockets.test.ts` (its range), `lib/grenades.test.ts` (its fuse), `lib/inFlight.test.ts`                                                                                           |
    | Recoil and spread calculations | `lib/handling.test.ts`; `lib/recoil.test.ts` (the kick drawn)                                                                                                                          |
    | Assault rifle firing           | `lib/hitscan.test.ts`, `lib/shooting.test.ts`; `lib/game.test.ts` (phases 7 and 9); new: `TEST_ASSAULT_RIFLE` held through its magazine, each shot a hit                               |
    | Rocket projectile collision    | `lib/rockets.test.ts`, `lib/projectiles.test.ts`; `lib/game.test.ts`; new: a rocket fired at a wall she stands against, and at a soldier pressed against her                           |
    | Grenade trajectory, explosion  | `lib/grenades.test.ts`, on a real Rapier world; `lib/game.test.ts` (lobbed onto the crosshair, burst once)                                                                             |
    | Laser continuous damage        | `lib/laser.test.ts`; `lib/game.test.ts` (a cut a step); new: held still on a soldier, it cuts it down once `LASER.burnTime` is out; on the floor, nothing                              |
    | Weapon switching, in play      | `lib/game.test.ts` (phase 10); new: the fight at three frame rates                                                                                                                     |
    | Resource management            | `lib/magazine.test.ts` (spare rounds), `lib/heat.test.ts`; `lib/game.test.ts` (phase 5); new: the fight at three frame rates                                                           |
    | Physics and damage systems     | `lib/game.test.ts` (the grenades on Rapier, every hurt through `resolveDamage`); new: a grenade lobbed on the run carries `inherit` of her going                                       |
    | Empty ammunition               | `lib/weaponState.test.ts`; `lib/game.test.ts` (a dry click, and a reload taken up empty)                                                                                               |
    | Simultaneous reload and firing | `lib/game.test.ts` (nothing fires while reloading on R); new: R and a press in one step, the round then the reload, from full too                                                      |
    | Switching during reload        | `lib/weaponState.test.ts` (its reload called off); `lib/game.test.ts` (put away, and in a switch)                                                                                      |
    | Hitting several things         | `lib/grenades.test.ts` (whichever touch the world listed first); new: in `lib/rockets.test.ts`, the nearest of several met in one step                                                 |
    | Leaving the playable area      | `lib/grenades.test.ts` (lost under the floor); new: a rocket flies on over the edge to its range, a grenade bursts against the edge's wall                                             |
    | Duplicate impact processing    | `lib/inFlight.test.ts`, `lib/projectiles.test.ts`, `lib/rockets.test.ts` (none bursts twice)                                                                                           |
    | Extreme frame rates            | new: `lib/clock.test.ts` (4 to 2,000 frames a second, and below 4); `lib/game.test.ts`, one fight at 4, 60 and 1,000 through the real input readers; 30 against 144 (phases 9 and 10)  |
    | Invalid configuration          | `infra/content.test.ts`, `infra/tuning.schema.test.ts`, `lib/weaponRegistry.test.ts`; new: every part of a weapon's file held to its rows, and a draft's bad setting its default alone |
    | Movement while firing          | `lib/handling.test.ts` (wider on the move); new: her shot leaves from where the step moved her, and firing changes nothing of how she moves                                            |

  - **Frame rates**: no bug. See the step's "Any frame rate plays the same game".
  - **The bug, fixed by agreement: a rocket at point-blank** (`rocketShot`,
    `lib/step/parts/aim.ts`). Her
    launcher's muzzle is 1.05 m from her shoulder. Up against a wall, the crosshair's point is
    nearer her shoulder than that, so the muzzle is in the wall or past it. Fired at 15 points on a
    wall 0.6 m thick, a rocket burst inside it 9 times (where its blast reached no one, her
    included), flew back over her shoulder 4 times (to burst at its range, 60 m behind her) and
    burst on the floor behind her twice; at a soldier pressed against her, it flew back past her.
    Now hers leaves along her launcher, never back past it, and from no further out than the first
    thing between her shoulder and its nose (a block, the floor or an enemy): it bursts there, her
    in its blast. Her gun and her grenade launcher had no such bug: a shot whose muzzle is in a
    wall hits it at once (phase 7), and a grenade bursts on the face. Rockets stay swept, not
    bodies in the physics engine's world: Rapier pushes a ball made 0.4 m or more inside a 0.6 m
    wall out of its far side, which is worse.
  - **Seen in a browser** (a wall 0.6 m thick, its face 0.4 m in front of her spawn, the shot
    paused on its blast's sound): before the fix, the rocket went back over her and burst in the
    air past the map's edge behind her; with it, the fireball is on the wall's face, her in it.
  - **The game plays the same but for that**: the nine scripted fights of phase 10, replayed
    2,500 steps each. Six are the same at every step (their rockets go off in the open). Three
    (her gun hitting at once, her hot laser, her gun handling) are the same up to step 1,950,
    where she fires her launcher standing behind a pillar, its tube in it: its rocket bursts on
    the pillar's face, not inside it, and the fights go their own ways from there. The levels'
    content versions, the content hash, the rules hash and both bundles of the game server did not
    change (`lib/game.ts` and `lib/shooting.ts` are not in them).
  - **Left out**: energy (no weapon uses it); the editor's Save to project still does not run
    `contentProblems`; anything online.
- **Her loadout: the weapons she carries are a list** (`CharacterDefinition.arsenal` and `loadout`,
  `carriedOf`; phase 1 of the owner's loadout spec, 2026-12-20: the rules, no screen yet): her keys
  are no longer four fields of her definition, each naming a weapon, but a list of weapons.
  - **Her file says what she may carry and what she carries**: `arsenal`, every weapon she may take
    into a game, each once (her assault rifle, rocket launcher, grenade launcher and laser), and
    `loadout.weapons`, those she carries, in the order of her keys, the first on 1. `holds` gives a
    weapon a place of its own, by its id (her rocket launcher's shoulder); any other is held at
    her `hold` (`heldAt`). Her old fields (`weapon`, `launcher`, `launcherHold`, `grenadeLauncher`,
    `laser`) are gone, and the schema refuses them.
  - **The setup carries it** (`gameSetup({ …, loadout })`, by default her file's;
    `GameSetup.carried`, a `Carried<CarriedWeapon>`): `carriedOf` makes each weapon as she holds
    it, and throws on a loadout of none or of more weapons than she has keys. The inventory reads
    her keys off it, the step finds her laser and her launcher in it (`laserOf`, `launcherOf`: the
    first that fires a beam, rockets), and the HUD lists it (`weaponSlots(content, loadout)`). Her
    keys' bindings are `weapon1` to `weapon4` (`lib/keyboard.ts`), named for no weapon.
  - **Every gun she carries has its shots** (`GameState.shots`, a `HerShots`: a `Shots` by the
    weapon's id, one for each that fires shots, `gunsOf`): shots in flight fly on with their gun's
    tuning, and hit for its damage, once another weapon is in her hand. With one gun, as shipped,
    it is the game as it was. The view draws each gun's shots and tracers in its own look.
  - **The checks** (`characterWeaponProblems`, every character's, in `weaponProblems`): a weapon of her arsenal that is no
    file, or that is in it twice; a loadout of none or more than 4 weapons, with one not in her
    arsenal, one on two keys (its state is kept by its id), or two that fire a beam (her beam's
    state is one: one beam at most); a place of its own for a weapon not in her arsenal. Every
    place of hers is held over a barricade, as before. Since phase 2 her loadout's part is the
    loadout's rules' (`loadoutProblems`, held to her keys until phase 5, below), and the registry
    keeps her arsenal and her holds.
  - **The Fit tab** (see the workbench): her launcher's group is now "Hold of its own" (`ownHold`),
    for the first weapon of her arsenal that has one (`ownHeldOf`); the weapon she carries is the
    first of her loadout (`carriedWeaponOf`), and picking another puts it first.
  - **The game plays the same**: her loadout as shipped is her four weapons on the same keys. The
    yard as shipped, replayed 3,200 steps for each of two seeds (moving, aiming, bursts, every key,
    reloads, running) gave every step's state and events the same before and after.
    `createOnlineGame` takes her first weapon through `carriedOf`; `server/` and `lib/online/` are
    as they were. Her file changed, so the levels' content versions changed (leaderboard bests
    start again), and so did the game server's content hash and bundle (a merge redeploys it); its
    rules hash did not.
  - **Left for the phases after**: a screen to pick her weapons, a cap of 2 (her file carries 4 for
    now; phase 2 put the cap in her file, for a pick), Q to swap, fetching only the models she
    carries, and keeping her pick.
- **Her loadout's rules: who plays, her caps, and a pick checked** (`lib/loadout.ts`,
  `lib/slots.ts`; phase 2 of the owner's loadout spec, 2026-12-20: the rules, no screen yet). Pure,
  in `lib/`, so the screen that picks a loadout and the game server that is sent one check it with
  the same rule.
  - **A loadout is who plays and what she carries** (`Loadout`, `lib/content.ts`:
    `{ character, weapons }`). Her drones will be one more field; whatever takes a loadout takes it
    whole (`loadoutProblems`, `gameSetup`) or takes its weapons alone (`carriedOf` and
    `weaponSlots`, a `Pick<Loadout, 'weapons'>`), so none of them changes for it. Her file's
    `loadout` keeps its JSON (`{ "weapons": [...] }`) under its own type, `DefaultLoadout` (a
    `Loadout` without its character, which is the file's), so it gains what a loadout gains.
    `defaultLoadout(player)` makes it a whole loadout, hers.
  - **Her file says who she is and what she may carry**: `"id": "player"` (a name, as a weapon's
    id is: what a pick is kept under and checked against; her file is named for it,
    `content/characters/player.json`, as a weapon's is) and
    `"carries": { "weapons": 2 }` (`CarryCaps`: 1 to 4, her keys, says the schema; since then her
    `drones` too, and `charges`, how many she may have planted at once, which no pick reads). Characters
    were one then; since phase 2 of the character system they are a list (`Content.characters`,
    see Content), which `findCharacter`, `characterOf` (it throws, naming those there are) and
    `defaultCharacter` (the first by order) search.
  - **Slots, knowing nothing of what fills them** (`lib/slots.ts`): `SlotRules` (`min`, `max`,
    `distinct`, `ordered`) over ids, so a drone's bays (repeats allowed, places meaning nothing)
    take the same rules. A pick is a list, filled from the first slot with no gaps (the first on
    key 1). `slotProblems` finds fewer than `min`, more than `max`, an item not offered, and one
    in two slots where each is in one (`distinct`). The edits a screen makes: `putInSlot` (in
    place of what is there, or after the last filled; where each item is in one slot and it is in
    another already, the two change places), `removeFromSlot` (those after it move up a slot; it
    may leave fewer than `min`), and `swapSlots` (the first two unless told: the picker's edit;
    Q in a game moves no key, see "The game plays her loadout").
    Where places mean nothing (`ordered: false`), moving an item does nothing. Each returns the
    same list when nothing changes, and no edit fills more than `max` or puts an item in two
    slots where each is in one.
  - **Her rules and a pick's problems** (`lib/loadout.ts`): `loadoutRulesOf(character)` gives her
    weapons' `SlotRules`: 1 at least (she always has one in her hand), as many as she `carries`
    at most, each on one key, on her keys in order. `loadoutProblems(loadout, { content })` holds
    a loadout to them: its character is one the content has (else that alone: there is no
    arsenal to hold the rest to), and its weapons keep to her cap, her arsenal, one a key, and
    one beam at most. Each `LoadoutProblem` says where (`part`: character or weapons), what
    (`check`: a slot's, `unknown` or `beams`), the ids it is about, and a sentence (not
    translated: a screen words what a player reads from the rest).
  - **Her cap was a pick's only, until phase 5** (the owner's choice): her file's own loadout kept
    her four weapons, so the game played as it did until the screen shipped, and `contentProblems`
    held it to her keys (1 to 4, `defaultLoadoutProblems`) rather than her cap. Phase 5 brought it
    within her cap and took that exception away: `contentProblems` checks it with
    `loadoutProblems`, as any pick (see "The flow at `/`", below). The messages are those of
    phase 1, worded by the loadout's rules: "The player's loadout carries 0 weapons: "player"
    carries 1 to 2, one a key."
  - **The setup takes a whole loadout** (`gameSetup({ …, loadout })`, her own unless given): its
    character must be the content's (`characterOf` throws on another), and it plays any loadout
    of her keys (`carriedOf` still throws on none or more than 4). Her cap is checked where a
    pick is made, by the screen and later the server, not by the game.
  - **The game plays the same**: her own loadout is her four weapons on the same keys. The yard as
    shipped, replayed 3,200 steps for each of two seeds (moving, running, jumping, bursts, every
    key, the beam, rockets, grenades, reloads; switches, cuts, blasts and a respawn among its
    events), gave every step's state and events the same before (a worktree of `main`) and
    after. `server/` and `lib/online/` are as they were, and the rules hash did not change (none
    of its 12 files did). Her file changed, so the levels' content versions changed (leaderboard
    bests start again), and so did the game server's content hash and bundle (a merge redeploys
    it). The new rules are not in the server's bundle: it checks no loadout yet.
  - **Left for the phases after**: storage and zod for a saved pick, categories, stat tables, any
    screen, Q, fetching only the models she carries (phases 3 to 5), and holding her file's
    loadout to her cap (phase 5). Phase 4's screen words these problems for a player
    (`weaponPickProblems`) and keeps what of a saved pick still passes them (`keptLoadout`): see
    [docs/loadout.md](../loadout.md).
- **The game plays her loadout: the HUD follows it, Q takes up her other weapon, and only what
  she carries is fetched** (phase 3 of the owner's loadout spec, 2026-12-20: still no screen).
  - **Given to the game** (`GameView`'s `loadout`, `CreateGameParams.loadout`; her own,
    `defaultLoadout`, unless given): `createGame` hands it to `gameSetup`, and `GameView` reads it
    as a game starts, as it reads the level. Restart and Play again keep it; a change starts a new
    game with it, as a change of level does, and the same weapons in a new object do not
    (`loadoutKey`). Nothing passed one until phase 5: Home and the studio's `EditableGame` showed
    her own, and the arena and the Camera tab called `createGame` with her own, so the live game
    was as it was, and a loadout of two was played in tests and a scratch page only (the owner's
    choice: an admin control would be a second picker, and admins get the same screen and cap).
    Since phase 5 Home passes the pick made on the screen (the admin's game too), the arena plays
    her whole arsenal (`arenaLoadout`) and the Camera tab her own.
  - **The HUD lists what the game plays** (`weaponSlots(CONTENT, loadout)` in `GameView`, from
    the one loadout it hands the game): a pick of two is two slots, on 1 and 2 (the bar shows
    none with one weapon, as before). A slot says what its weapon fires (`WeaponSlot.fires`,
    `weaponCategory`) and whether it charges a salvo (`salvo`), so the keys in Help
    (`ControlsList`'s `slots`; the arena passes those it plays) list one number key a weapon, Q with two
    or more, and the salvo's and the laser's rows on the keys of the weapons that have them, none
    for one she does not carry. Its words: `game.controls.switch` no longer names her four
    weapons ("take up the weapon on that key: the bar at the bottom right names them (a launcher's
    blast hurts you too)"), `game.controls.swap` is Q's ("take up your other weapon: the one you
    held before"), and the game's description for a screen reader (`game.view.label`) says "The
    number keys switch weapons and Q takes up your other one; a laser keeps its beam on …" in
    place of "1 to 4 switch weapons; 4 is the laser …".
  - **Q takes up her other weapon** (the owner's choice, over swapping what is on keys 1 and 2):
    `swap` in `KEY_BINDINGS` (`KeyQ`), `readSwapKey`, `GameInput.swap`. Part 1 of the step turns
    it into a key (`otherKey`, `lib/inventory.ts`) and picks that key as a key pressed is picked
    (`pick`, then `stepSwitch`): the same switch at the same speeds, the same `armed` event, the
    weapon put away let go of as before. The key is the one she had picked before
    (`GameState.previousArmed`, set by every pick that changes her weapon, `null` until her
    first): with two, the one not in her hand; with four (the arena's; her file's until phase 5),
    the one she held last. Before her first switch, the next key after hers she carries a weapon on (key 2);
    with one weapon, none. During a switch it goes on toward it: the weapon still in her hands,
    picked again, comes back up from where it is. While she is down it is refused, as a key is.
    A number key and Q before one step: the keyboard keeps the later; a `GameInput` with both plays
    the key. A number key's auto-repeat no longer picks again (a pick is once a press, as Q is),
    which changed nothing a player sees (a key picked again was refused). Keys never move:
    `swapSlots` is the picker's edit. The wheel switches nothing.
  - **Only the models of what she carries are fetched, as the game starts** (the owner's choice,
    over the first time she takes one up): her view asks for every weapon she carries as it is
    made (`PlayerLook.carriedModels`), so the loading bar counts them and her first switch to one
    draws it at once; a weapon she does not carry is never fetched. A model that comes in arms her
    again only when it is the weapon in her hands. The enemies' view already asked for the weapons
    of the types that can spawn at the start. Measured before (a scratch page on the yard, every
    `.glb` the page fetched): none of her weapons nor of the yard's enemies has a model, so the
    shipped game fetches no weapon's (the wall, her model and death clip and the two enemy
    models, 7.7 MB) and players see no difference. With a stand-in model (`iron-reaper`, 352 KB)
    on her grenade launcher: before, fetched as her rocket launcher reached the bottom of a
    switch to it, there before the launcher was up on a fast line, 1.4 s after it at about 1.6
    Mbps (drawn from its look until then); now fetched with her model as the game starts, and not
    at all for a loadout without it.
  - **The game plays the same with her own loadout**: the yard as shipped, replayed 3,200 steps
    for each of two seeds (moving, running, jumping, bursts, every key, the beam and three cuts,
    rockets, grenades, reloads, 18 switches, her going down and coming back), gave every step's
    state (but `previousArmed`, which `main` has not) and events the same before (a worktree of
    `main`) and after. The rules hash (`b0560499eb5143e6`), the content hash and the levels'
    content versions did not change (leaderboard bests stand), and the game server's bundle is
    the same code (none of this is in it), so a merge does not redeploy it. `server/`,
    `lib/online/` and `createOnlineGame` are as they were.
  - **Tests**: `keyboard.test.ts` (Q once a press, the later of a key and Q), `inventory.test.ts`
    (`otherKey` with one, two and three weapons, before a switch and during one), `game.test.ts`
    ("Q: her other weapon": step for step as its key, back and forth, the one held before with
    four, back up from where it is, refused while down and with one, a key first), `hud.test.ts`,
    `ControlsList.test.tsx`, `GameView.test.tsx` ("given a loadout": the game and the bar get it,
    Restart and Play again keep it, a change starts a new game), `character.test.ts` (every
    carried model asked for as she is made, each once), `input.test.ts`.
  - **Seen in a browser** (the real `GameView` in a scratch page, the enemies frozen, a stand-in
    model on her grenade launcher; headless Chrome refuses pointer lock, so the page said the mouse
    was taken): with her own four, Q took up 2, then 1, then after 4, 1 and 4 again; the
    grenade launcher's model was fetched at the start and nothing after. With the laser and her
    rifle, the bar showed two slots (Laser on 1, Assault rifle on 2), the hint 1 and 2, Q, and the
    laser on 1 + Click with no salvo's row; Q went 2, 1, 2, and 3 and 4 did nothing; no weapon
    model was fetched.
  - **Left for the phases after**: the `loadout` module and its picker, storage, categories and
    stat tables (phase 4, below), the flow at `/` and her file's default moving to 2 (phase 5),
    and anything online. Still one beam a loadout, and the HUD shows the first rockets weapon's
    reload.
- **The screen that picks her loadout** (`src/modules/loadout/`; phase 4 of the owner's loadout
  spec, 2026-12-21: built and tested; shown at `/` since phase 5, below): a generic picker over a
  catalog (slots under `SlotRules`), her arsenal as one (`weaponCatalog`: Rifles, Launchers and
  Energy from `weaponCategory`), her weapons' numbers from the parts the rules play
  (`WEAPON_STATS`, `weaponStats` over `tunedWeapon`), and her pick kept per character, versioned,
  in this browser. The game never imports it: it is given a loadout (`GameView`'s `loadout`).
  Nothing of the game changed: the rules hash, the content hash and the levels' content versions
  are as they were. All of it: [docs/loadout.md](../loadout.md).
- **The flow at `/`: the screen before her game, and her own two** (phase 5 of the owner's
  loadout spec, 2026-12-21; the last).
  - **The screen comes first**: once signed in, `/` shows the loadout screen before the first
    game of a visit (a page load), her last pick on it and Start focused, so Enter starts. The
    game plays the pick (`GameView`'s `loadout`); Restart and Play again keep it; Change loadout
    (Change weapons until phase 6 of the character system), on the exit screen and in the pause
    menu (`GameView`'s `onChangeLoadout`), shows the screen again, and from the menu ends the run
    as Exit does (`exit`). Start always begins a new game and a new run. The admin gets the same
    screen, read with their draft's tuning, the studio's tools in the game after it. The game
    imports nothing of the loadout: Home holds the pick. All of it:
    [docs/loadout.md](../loadout.md)'s "The flow at `/`".
  - **Her own is two, held to her cap as any pick**: her file's `loadout` is the assault rifle
    (`compact-gun`) on 1 and the rocket launcher on 2, what the screen opens with for a player
    who has picked none. `defaultLoadoutProblems` is gone, and `loadoutProblems` its `rules`
    option with it: `contentProblems` checks her file's with `loadoutProblems`, named "The
    player's loadout", so four weapons there are now a problem.
  - **The fixtures follow** (`lib/fixtures.ts`): `TEST_CONTENT`'s own loadout is her first two
    (`TEST_GUN` on 1, `TEST_LAUNCHER` on 2), within her cap of 2, as the shipped one is;
    `TEST_HER_FOUR` is her four on keys 1 to 4, for the tests that press 3 and 4 (the step's, the
    HUD's, the bar's, the grenades', the registry's).
  - **The arena plays her whole arsenal** (`arenaLoadout`, the studio's `lib/arena.ts`: on keys 1
    to 4), so an admin tries every weapon there without the screen; the Camera tab plays her own.
  - **What it changed**: the rules hash (`b0560499eb5143e6`) did not change. Her file did, so the
    content hash went from `a22e7cb37eb6012c` to `6ff79fff8810a326` and the levels' content
    versions with it (arena `1c49ce00e4b6b9c2` to `102353c2fbfb6b28`, courtyard
    `8f7603ada6b46b4e` to `8c9f9f7bc58a479a`, yard `0ab27adf429e6107` to `f382899a56f5effe`):
    leaderboard bests start again, and the game server's bundle, which holds the content, changed,
    so a merge redeploys it. Online, a seat still takes up the first weapon of her own loadout
    (`createOnlineGame`, through `carriedOf`): the assault rifle, as before. `lib/online/`,
    `server/`, `createOnlineGame` and the step (`lib/game.ts`, `lib/inventory.ts`, `createGame`)
    are as they were, so no replay was run: only her default changed, and a game of her four
    plays in the step's tests as it did (`TEST_HER_FOUR`).
- **A shot fired on a charge: the PTR41** (`lib/charge.ts`, `content/weapons/ptr41.json`;
  the owner's request of 2026-12-23). A precision weapon: held, it charges; full, it fires by
  itself, once. In her arsenal after the laser, and in Moltar's (his arsenal is hers); nobody's
  own loadout, so it is played from a pick.
  - **One more part of a weapon, not a new engine**: its file says `"fire": { "mode": "charge" }`
    and has a `charge` (`ChargeTuning`: its `duration`, 1.2 s, its `aimArea`, 3°, and the look of
    its warning `laser`, `color` and `width`; no laser, it charges unseen). Everything else is a part the
    game had: a `hitscan` (120 m), a `magazine` of 1 round reloaded in 1.5 s (its recovery: the
    reload's sounds, the HUD's bar and R as for any magazine), a `recoil` (only seen: the kick
    and the view's turn), a `switch`, its `shot` (a thick red tracer) and its `tuning`'s damage,
    100, so one shot downs every enemy (75, 75, 50). Its fire rate, 60 a minute, is a floor
    inside the reload. It has no `handling`: the charge changes neither its spread nor its aim.
  - **The rule** (`stepCharge`, pure, of the seconds charged, the trigger, whether the weapon may
    fire and the step's time): a press begins it, while the weapon may fire (`canFire`); it fills
    by each step while the trigger is held; in the step it reaches its duration it fires, that
    step's trigger unread (let go of in the very step it fills, it fires: the full charge wins);
    let go of before, or the weapon no longer able to fire (put away, she went down, it emptied),
    it is called off: nothing fires, no round is spent. A trigger held through the reload begins
    nothing: the next shot wants a new press. The seconds charged are the weapon's record's
    (`WeaponState.charge`, kept by `holdCharge`, dropped by `unequip`, `unequipAll`, `fire` and
    `refill`), counted by the step, never a clock; its phase is `charging`. A charge of a whole
    number of steps fires on its last (`FULL_WITHIN`, as `countDown` has).
  - **It locks onto an enemy: its aim area** (`lockOn`, `lib/charge.ts`; the owner's ask of
    2026-12-23, after the rest). Its `aimArea` is degrees round the crosshair: an enemy up whose
    body's middle is within it, seen from the camera, and in sight of the muzzle within its range
    (a ray to it meets it before any block, enemy or the floor), is locked onto, the nearest the
    crosshair if there are more. The laser then ends on it, and the shot, when it fires, goes
    from the muzzle to its middle: `aimed` is that shot in place of the crosshair's. Once locked,
    the lock holds out to `LOCK_HOLD` (1.5) times the area, before any other, so it neither
    flickers at its edge nor jumps to one passing nearer; past that, behind cover or out of
    reach, it lets go. An angle, so the area is a circle round the crosshair on the screen,
    the same at any distance (3° is about 1.6 m across at 30 m), and the HUD draws it: the
    `AimAreaRing`, a thin white circle round the crosshair while the weapon is in her hand
    (`aimAreaOf`, `GameEvents.onAimArea`: pixels of the view worked out as the crosshair's
    spread is, `spreadPixels`; about 36 px at 800 px tall), dim during a switch; its border is
    the charge, filling as it does (see "Seen and heard"; the owner's asks of 2026-12-23, with
    the sound below). Higher locks from further off;
    0, never. Only the laser and the shot go to it: the camera, her aim and how she turns stay
    hers. The lock is kept in `Charging.locked` (the enemy's id) from step to step, so it holds
    and the shot in the step it fires goes where the laser was locked. Tested in
    `lib/charge.test.ts` ("lockOn") and `lib/game.test.ts` (an aim 7° off a soldier misses it
    without an area and hits it with one of 8°, her moves the same).
  - **In the step** (part 4): the weapon's charge steps before it fires; `charged.fires` stands
    in for `pullTrigger`'s `wants`, so the shot is fired as any hitscan shot is (`stepShooting`,
    `fireHitscan`), aimed by `aimShot` at the crosshair as it is in that step, and hit in part 6
    through the damage resolver. While it charges the step aims too, and the warning laser is the
    line the shot would take: `scanLine` (`lib/shooting.ts`), which `fireHitscan` itself uses, so
    the laser ends where the shot would land and the shot goes where the laser pointed then.
    `GameState.charging` (`Charging`) holds what is shown: the weapon, how full (`chargeFilled`;
    1 in the step it fires), the laser (`origin`, `end`, `striking`; `null` that step) and whom
    it is locked onto (`locked`);
    `null` while nothing charges, and as she goes down (part 10). `chargeOf(state)` reads how
    full. The laser hits nothing and the rules read it once: the enemies' `PlayerView.beam`,
    when her laser's beam is off (see Enemies).
  - **Seen and heard**: `createChargeLaserView` (`engine/chargeLaser.ts`) draws the laser from
    her muzzle where the weapon is drawn (`CharacterView.muzzle`, after her, as the laser's beam)
    to the step's end: a thin core in a faint glow, a line a pixel wide so it shows at any
    distance, and a spot where it lands, in its file's colour and width, brighter and pulsing
    quicker as it fills. Made once, hidden while nothing charges, its geometries and materials
    disposed with the game; nothing allocated a frame. `onCharge(share)` (`GameEvents`, to the
    hundredth) fills the border of the `AimAreaRing`, the circle of its aim area round the
    crosshair, in red, clockwise from twelve, drawn from the reported share alone: it follows the
    game filling and eases only when emptying (a charge called off, or after the shot;
    `useEmptying`, `motion-reduce` honoured). A charged weapon with no aim area, so no circle,
    shows the same as the `ChargeIndicator`, a pie below and right of the crosshair, which fades
    once empty; the PTR41 has an area, so its pie is never seen. Its charge is
    silent; its shot is the named sound `chargedShot`, the owner's recording `ptr-41-shot.mp3`
    as it came (peak 0 dB, at 0.7, twice the rifle's volume). The muzzle flash, recoil and view
    kick are the `playerFired` event's, as every gun's.
  - **The editor and the screen**: its Charge part tunes the duration and the aim area
    (`Tuning.charges`, `CHARGE_FIELDS`: 0.2 to 5 s, 0 to 15°); the laser's colour and width are its file's alone
    (`CHARGE_SETTINGS`). A draft saved before takes its file's. The loadout screen shows its
    Charge time (`loadout.stat.charge_time`) and no fire rate nor damage a second (it does not
    fire at a rate). The controls hint names its key (`WeaponSlot.charges`,
    `game.controls.charge`). `contentProblems` refuses a charge beside a salvo, on a weapon not
    fired on a charge, on rockets, grenades or a beam, and on an enemy's weapon (their AI says
    when they fire).
  - **Limits, as agreed with the request's own rules**: shots are found by the hitscan engine
    (`castRay`, exact on the boxes the rules play), not by Rapier, which holds only the rockets
    and the grenades; the laser and the shot share it, and nothing is ray-cast in three.js.
    There is no falloff, hit location or armour for shots (see the damage resolver's "Left
    out"): a `falloff` in `HitscanTuning` read in `fireHitscan` would be the smallest change.
    Online, nothing fires yet (`createOnlineGame`), so there is nothing to replicate:
    `lib/online/`, `server/` and the protocol are untouched, and the step being pure and
    input-driven, a server stepping it would show the same charge and laser. The workbench's
    Arena plays the first four of her arsenal (her keys are 1 to 4), so the PTR41 is played from
    a pick on the screen.
  - **What it changed**: the rules hash (`b0560499eb5143e6`) did not change. The content did (a
    weapon and both arsenals), so the content hash went from `01933d02d65e2655` to
    `c049de12fb9b95e6` (its aim area and its shot's sound included) and the levels' content versions with it: leaderboard bests start again,
    and the game server's bundle, which holds the content, changed, so a merge redeploys it. A
    game played without the PTR41 plays as before: the step's tests on the fixtures pass with no
    number changed, but for the new `charge: null` in a weapon's record they spell out.
  - **Tested**: `lib/charge.test.ts` (it fills, fires once in the step it is full, is called off
    by letting go or by the weapon put away, a release in the filling step fires, a whole number
    of steps fires on time), `lib/weaponState.test.ts` (`charging`, `holdCharge`, dropped by
    `unequip`, `unequipAll` and `fire`), `lib/game.test.ts` ("her weapon fired on a charge": once,
    in step 30 of a half-second charge, the soldier hit; its round spent and its reload begun,
    held on it fires no more; a press while it reloads is lost; let go of early, nothing; let go
    of as it fills, it fires; its laser follows her aim and the shot lands where it pointed in
    that step; a switch or going down drops it; it charges in silence, its shot its one sound;
    its aim area, as tuned, for the HUD; a soldier fighting gets out of its line),
    `lib/content.test.ts`, `lib/hud.test.ts`, `engine/chargeLaser.test.ts`,
    `components/AimAreaRing.test.tsx` (its border filled to the charge),
    `components/ChargeIndicator.test.tsx` (it gives way to the circle), `hooks/useEmptying.test.ts`,
    `components/ControlsList.test.tsx`, `infra/tuning.schema.test.ts` and the loadout's
    `weaponStats.test.ts`, on the fixtures `TEST_CHARGE`, `TEST_CHARGE_FIRE`, `TEST_ONE_ROUND` and
    `TEST_CHARGED_RIFLE` (in no content until a test puts it in).
  - **Its scope** (3.5×, up in 0.25 s; see "Looking through a scope"): its circle and its charge
    on the border are drawn in the lens at the zoom, so the circle is 127 px there.
- **Looking through a scope** (`lib/scope.ts`, `engine/scope.ts`; the owner's request of
  2026-12-24): the right button held with a weapon that has a `scope` takes the camera to her
  eye, behind a round lens that shows what she aims at `zoom` times nearer. What the player sees
  is in [controls-and-camera.md](controls-and-camera.md), "Through a scope".
  - **One more part of a weapon, only seen**: its file says `"scope": { "zoom": 3.5, "time": 0.25 }`
    (`ScopeTuning`: how many times nearer, and the seconds it takes to come up, as many to go
    down): the PTR41 3.5× in 0.25 s, her assault rifle 2× in 0.18 s (an enemy carrying it never
    looks through it). The rules never read it but to say which scope she may look through
    (`scopeOf`, `lib/step/readouts.ts`: the weapon in her hand's, none in a switch or while she
    is down,
    kept through a reload). Her shots, their spread, her moves and the aim ray are as without it,
    and nothing of it is in `GameState`: a game replays the same. Online, nothing of it (the
    rules hash, `b0560499eb5143e6`, did not change).
  - **The editor**: its Scope part (`Tuning.scopes`, `SCOPE_FIELDS`: Zoom, 1.5 to 8×, and Time,
    0.05 to 0.6 s), under Aim; Export and Save to project write it, and a draft saved before it
    takes the files'. The registry gives it with the weapon (`TunedWeapon.scope`, `null` for none).
  - **The controls**: Help names it on the keys of the weapons that have one
    (`WeaponSlot.scoped`, `game.controls.scope`, Right click).
  - **What it changed**: the content (two weapons' files), so the content hash went from
    `1325fde19c101069` to `60b5549e94841334` and the levels' content versions with it:
    leaderboard bests start again, and the game server's bundle, which holds the content,
    changed, so a merge redeploys it.
  - **Tested**: `lib/scope.test.ts` (how far up, the camera's move and the lens's, the zooms and
    fields of view, the mouse's speed, the eye's place, the turn that keeps the crosshair's point
    under it), `lib/game.test.ts` (`scopeOf`, `crosshairPoint`), `lib/mouse.test.ts` and
    `engine/mouseLook.test.ts` (the right button), `engine/scope.test.ts` (the passes: none but
    the frame while down, the lens before the eyepiece, the target's size, the shadows reused,
    the rear's colours, the rig rising), `engine/hudReports.test.ts` (`onScoped`, the circle at
    the zoom), `components/Crosshair.test.tsx` (the dot), `components/ControlsList.test.tsx`,
    `lib/hud.test.ts`, `lib/weaponRegistry.test.ts`, `infra/tuning.schema.test.ts` and the
    editor's `EditorSidebar.test.tsx`, on the fixtures `TEST_SCOPE` (4×, 0.2 s) and
    `TEST_SCOPED_GUN` (her gun with it, in no content until a test puts it in).
- **Rocket launcher** (`lib/rockets.ts`, `engine/rockets.ts`,
  `content/weapons/rocket-launcher.json`): a weapon with a `launcher` (a `LauncherTuning`) fires
  rockets, not shots.
  - **Who carries one**: the player, on key 2 (the second weapon of her `loadout`; 1 is her
    gun), and the rocketeer (`content/enemies/rocketeer.json`: the soldier's model, `share`
    1 like the others, so about a third of the yard's enemies). The left button fires the weapon
    in her hand (`inHand`): the launcher fires once a press (`single`), held or not, and a press
    sooner than its `rate` allows (20 a minute, one every 3 s) is lost; a pick changes it while
    she is up and has one on that key, once the switch is over (see "Switching her weapons":
    her view draws the weapon in her hands from the rules' `switching`, `CharacterView.wield`).
    Her gun's shots in flight fly on, and her launcher reloads whichever she holds.
  - **She holds it on her right shoulder**, not in front of her chest as her gun
    (her definition's `holds`, under the launcher's id, `heldAt`: 0.2 m to her right, 1.52 m up, the
    tube over the shoulder beside her head, its flare behind it). Her arms are short: the
    grip, 0.3 m along, is what her right hand reaches from there, so the tube is drawn where
    the rules have it (measured in a browser: its held end within a millimetre of the hold,
    lowered and aimed). `contentProblems` holds it over a barricade, as her gun's.
  - **A rocket is a body in the physics engine's world** (since 2026-12-20): a capsule rod of
    its `shot`'s width and length and the launcher's `mass` (2.6 kg), with continuous collision
    detection, so it never goes through a wall between two steps. It leaves the tube at the
    weapon's `speed` (25 m/s: it is seen going), its motor lights `motorDelay` out (0.15 s,
    about 4 m) and pushes `thrust` (160 N) along its nose for `motorBurn` (0.8 s), and it
    coasts after (`rocketImpulse`, `motorBurning`: boost, then sustain, to about 60 m/s 30 m out
    and 70 m/s at its most). The air drags on it, ½ρC_dA v² (`dragCoefficient` 0.4 on its
    front, `ROCKET.airDensity`), and gravity pulls it (`gravityScale` 0.3924 of the world's
    25 is the Earth's 9.81 m/s²): it drops about 4 m over 30 m, 12 m over 60. Its fins turn its
    nose into its flight and keep it from spinning (`finsHold`, from `ROCKET.finSpeed`). A
    contact hook keeps it from touching who fired it (`BodiesPort.addRod`'s `ignoring`).
  - **Where it bursts**: on the first block, floor or body it touches (`settleRockets`),
    at its nose as the step began, put back `ROCKET.standOff` along its way: the world stops a
    fast body at the surface and reports the touch a step later, and the point it gives lies
    behind the nose, so the nose is what counts. At its `range` (60 m flown) it bursts in the
    air; under `ROCKET.lost` it is gone, nothing bursting. Hers leaves along her launcher, out
    from her shoulder through its muzzle and never back past it, and from no further out than
    the first thing between her shoulder and its nose (`rocketShot`, since phase 12): against a
    wall, or behind a pillar with the tube in it, it bursts on the near face, her in its blast.
  - **Its fuze arms `armDistance` out of the tube** (5 m): a rocket that touches anything
    nearer bursts on nothing. It is a dud (`Rocket.dud`): its fins let go, its motor burns on,
    it bounces and tumbles (`ROCKET.restitution`, `friction`) and is gone after
    `ROCKET.dudLife` (3 s); the first person it strikes takes `ROCKET.dudDamage` (10, a blow,
    `DudHit`), once, and its knocks are heard as a grenade's bounce. Point-blank against a
    wall she stands against, nothing goes off. Rocketeers fire at no one nearer.
  - **The sight allows for the drop** (`lib/rocketSight.ts`): `predictFlight` flies a rocket as
    the world would, step for step (its motor, drag and gravity, the solver's substeps), to
    within a millimetre over a second; `sightedTarget` raises the aim until the predicted
    flight passes through the point aimed at (6 tries at most, to a centimetre), so her rocket
    comes down through the crosshair's point, 30 m off as at 5. The tube tilts up with it
    (`sightedShot` in `lib/step/parts/aim.ts`: the muzzle pointed at the raised point). A target
    past its
    range is aimed at as far as it flies.
  - **Its backblast** (`lib/backblast.ts`): as the rocket leaves, the motor's gas comes out of
    the back of the tube, a cone `backblastLength` long (4 m) and `backblastAngle` wide (60°)
    behind the launcher's pivot (`backblastOf`: its hold's `length` back from the muzzle). It
    hurts and throws whoever is in it but the one who fired, as a blast does (`blastWounds`):
    `backblastDamage` (30) right behind the tube, nothing at its end, and a throw of
    `backblastThrow` (6 m/s) there; a block between shields. Rocketeers hold their fire with
    an ally behind them (`clearBehind`, at the wind-up and as they fire). Each is kept
    `BACKBLAST.shown` (1.2 s) in the state, `GameState.backblasts`, to be drawn. Her untouchable
    shield spares her the damage of another's, as of any blast.
  - The weapon's
    `shot` is its look: `width` and `length` its size, `color` its flame, `impactColor` its
    blast. It is 20 cm by 1 m so that a cut anywhere along its body leaves two pieces over
    `FRAGMENTS.minVolume`: thinner, a cut off its middle was a graze and it flew on.
  - **Its blast is an explosion** (see Explosions): it hurts everyone in its radius, whoever
    fired it and their side included, as much as it sees of them, and pushes the pieces. A
    square hit adds the weapon's `damage` (10), on her or an enemy alike (before phase 8, an
    enemy took a hit, 25 points). Untouchable, she takes none of it.
  - **It throws her too** (`Wound.knock`, `knock` in `lib/physics.ts`): away from it over the
    floor at the launcher's `knockback` (9 m/s) times the same share as its damage, and off her
    feet, so her feet do not brake the throw at once. The lift is `MOVEMENT.knockLift` (2 m/s)
    at most, and never added to a jump: even at the top of both jumps a blast does not put her
    on a wall (a test holds it). The step adds it to her velocity after the blasts, and the next
    step moves her: at the centre, about a metre and a half. As much as a block shields her
    from the damage, it shields her from this. Untouchable, she is not thrown; the spawn shield (2 s after a
    start or a respawn) spares her health, not the throw.
  - **It throws the enemies too** (`throwEnemies`, `Enemy.thrown`, `slide` in
    `lib/enemies.ts`): the same push, over the floor only (they never leave it), added to how
    each was thrown after the blasts; from the next step on it slides that way, slowing at
    `ENEMY.throwBrake` (25 m/s²: from the centre about 1.6 m, in a third of a second). A
    block, the map's edge, the player and the others up stop it on that axis, as they stop it
    walking (`moveBody`), and it slides on along them. Till it stops it is off its feet
    (`offItsFeet`): it neither walks nor turns, a wind-up is lost and none is started; it still
    notices and makes up its mind. One the blast fells is thrown with the rest: its body
    slides, through anyone, as it falls. Frozen (the workbench's arena), it is thrown all the
    same.
  - **Enemies with one** fire no faster than its fire's `rate` (`fireIntervalOf`), wind
    up only within its `range` and no nearer than its `armDistance`, and never where the blast
    would take in themselves or an ally (`clearOfBlast`), nor with an ally in its backblast
    (`clearBehind`), at the wind-up and again as it fires. They lead her by how long the rocket
    takes to get there (`averageSpeed`, `flightTime`: its motor and drag, not its tube's speed),
    and their sight allows for the drop as hers does (`EnemyKind.rocket`, a `RocketBallistics`:
    its speed, radius and launcher; `null` for a kind with no launcher).
  - **The laser cuts a rocket in flight** (`ROCKET_CUTTABLE`): its pieces are duds, so nothing
    bursts; the motor's half (the hindmost) burns on for `ROCKET.burn`, pushing at
    `ROCKET.thrust` (`motorBurns`, `Thrust`), and no piece hurts anyone.
  - **Seen and heard**: the launcher is drawn as a tube (its look's `form`, see Weapons).
    `createRocketView` draws a rocket as closed solids (body, nose, nozzle,
    fins) in its launcher's look, turned as the world turns it. While its motor burns, an unlit
    flame shows behind it, a light flickers at its nozzle in its `shot` colour (one at a time,
    the youngest rocket's, from a pool made with the game: none on the low tier), and it leaves
    smoke (`ROCKET_TRAIL` in `lib/trail.ts`: a puff every 35 cm, lasting 1.8 s, from a pool of
    400 in one draw call), which lingers where it was left after the motor is out or the rocket
    gone. Its blast is drawn by the explosions' view, as a grenade's is (see Explosions), and
    shakes the view. Its backblast is a flash at the back of
    the tube, then fire cooling to smoke and dust thrown back along its cone
    (`backblastLook` in `lib/backblastLook.ts`, `createBackblastView` in
    `engine/backblasts.ts`: two draw calls). `rocketLaunch` and `explosion` are recordings the owner gave
    (`rocket-launcher.mp3`, `rocket-launcher-explosion.mp3`), used as they came: see the sounds'
    README. The HUD's `WeaponBar` shows her weapons on their keys, the one in her hand, the
    reload, her magazines and her laser's heat (`weaponHud`, `weaponSlots`, which lists her
    loadout; her laser since phase 4 of the weapon spec, its heat since phase 5), and
    Help (`ControlsList`) says what the number keys of her loadout, Q and R do.
  - **Tuned in the editor** (Weapons, the launcher: Firing, `Tuning.fires`, and Rockets,
    `Tuning.launchers`: its range, blast, motor thrust and burn, arming distance, and its
    backblast's reach and damage), its defaults in its weapon's file. Its `motorDelay`, `mass`,
    `dragCoefficient`, `gravityScale`, `backblastAngle` and `backblastThrow` are the file's
    alone (`LAUNCHER_SETTINGS` says which the editor sets). A draft saved before they existed
    takes the file's.
  - **Done when it held**, in a browser: 2 put the launcher in her hands, a click sent a rocket
    off with its flame and it burst in a fireball, both sounds played; the HUD's reload went
    from empty to ready in twentieths over the 3 s cooldown, and 1 put her gun back. Three
    rocketeers fought her in the arena (10 rockets, 10 blasts in 20 s). In slow motion the
    laser cut a rocket and its halves flew on as duds (the cut's sound, no blast); scripted
    sweeps in real time kept meeting the floor or the barricade first, so cutting one by hand
    at full speed is not checked.

# Enemies, player health, drones

Moved word for word from [CLAUDE.md](../../CLAUDE.md), which keeps the rules most tasks need.

- **Enemies** (`lib/enemies.ts`) have three moods, shown by the color of the light over their
  heads (a robot's eye, without the model):
  - **patrol** (yellow): walk a loop of points from the level's file, stopping at each to look round
    (`pause`, `glance`: the way they will go next, then to either side). They notice the player
    only in a cone in front (`fieldOfView`), within `sightRange`, with nothing in between, or
    very close by (`hearingRange`).
  - **chase** (red): they know where the player is, and fight from a place they chose
    (below), firing a burst of their weapon's rounds after a visible wind-up (the eye flares
    white, and stays so while the burst lasts).
  - **search** (orange): they lost the player, were shot, or heard something. They check a
    list of places (below), looking left and right at each, and give up when it is done or
    after `memory` seconds.
  - **They fight from a place, not at a distance** (`fight`, and `pickSpot` in
    `lib/tactics.ts`): every `rethink` an enemy scores the places round the player and round
    itself, and goes to the best. A place must have a **clear line of fire for the whole
    body** (the eye and both shoulders, `bodyPoints`: an eye past the end of a wall is not a
    place to shoot from) and be between `nearRange` and `farRange`; it scores better near
    `idealRange`, for a short walk, apart from allies' places and bearings (so a group
    **spreads round the player** instead of queueing), out of the lines allies shoot along,
    behind a low block, and by the end of a wall it can step behind (`corner`). It stays while the
    place holds (`spotHolds`), and **moves on after each burst, when it is hit**
    (`Enemy.shift`), and after `hold` seconds anyway. It runs to a far place (facing the way
    it goes) and sidesteps to a near one facing the player, as it does backing off from a
    player who came too close. Winding up and firing its burst, it stands still. Change how
    they position
    themselves by changing the weights in `TACTICS`, not by adding branches to `fight`.
  - **They aim where the player will be** (`leadAim`): the bolt is sent to where a player who
    keeps going will be when it arrives (movement over the floor only, so a jump still dodges),
    or straight at them when that point is behind a block. `EnemyTuning.aimLead` ("Aim ahead"
    in the editor) is how much of the way: 0 is the old "shoots where you are". They **zero
    in**: the first bursts at a player just spotted get only part of it (`ENEMY.zeroIn`,
    counted a burst at a time: `Enemy.aimed`), so there are a few seconds to react, and
    breaking out of sight buys them again. The dodge is to change direction as the burst
    begins: each round is aimed again as it leaves, so it works less well than it did against
    one slow bolt, and cover works better.
  - **They fire bursts, out of their weapon's magazine** (`think`; since 2026-12-24, when the
    soldiers and the runners were given her assault rifle in place of single-shot rifles of
    their own). A wind-up ends in a burst of `EnemyTuning.burst` rounds ("Burst" in the
    editor): the first at once, the rest at the weapon's fire rate (`intervalOf` of
    `EnemyKind.fire`; what a step is late by comes off the next wait, so the rate holds), each
    aimed as it leaves and then sent somewhere within `spread` degrees of that (`spreadShot`
    of `lib/handling.ts`, rolled from the game's seed, its id, its life and its age: the same
    game, the same places). `Enemy.burst` is the burst in hand (`left`, `wait`); while it
    lasts it stands still, its weapon on her. A burst is over with its last round, when the
    magazine is empty, when it loses its line of fire, and when it is thrown or brought down;
    hit, it finishes it. Then it rests (`cooldown`: its `fireInterval`, a little more for
    some, and no less than a reload it has to make: `restOf`) and moves on.
    - **Its magazine is its own** (`Enemy.magazine`, `null` while full; `EnemyKind.magazine`,
      the weapon's rounds and reload as tuned, `null` for a weapon that has none): a round
      comes off it, an empty one is reloaded at once from nothing (`loadMagazine`), nothing
      winds up meanwhile, and it comes back full with its holder. A soldier's four rounds a
      burst from a magazine of 30 is seven bursts and two rounds, then 2.2 s.
    - **In its hands the rounds fly**, at the weapon's `speed`, those of a weapon that hits at
      once in hers too: her assault rifle's go 60 m/s from an enemy. So they are bolts as
      before (`GameState.bolts`), an Interceptor can stop them, and the weapon's own handling
      (its recoil and spread, hers) is not read.
    - **A launcher fires one rocket**, dead on, whatever `burst` and `spread` say.
    - **`burst` 1, `spread` 0 and no magazine** is the single shot they fired before. The
      fixtures' types are so (`TEST_TUNING`, `TEST_ROSTER`), so the tests older than bursts
      did not change.
  - **A shot takes a share of its weapon's damage off her** (`EnemyTuning.damageShare`,
    "Damage share"; `EnemyFire.damage` in `lib/step/tables.ts`, read by the step's part 10),
    so a weapon she carries
    too can hurt her less than it hurts them. Her assault rifle takes 25 off an enemy; a
    soldier's round takes 0.12 of that off her (3) and a runner's 0.08 (2), so a whole burst
    (12 and 6) is about what one bolt of the rifles they had took (10 and 5). A rocket takes
    all of its own. **Measured** on 2026-12-24, over 9 scripted games of 50 s (the three
    levels, three seeds, two Sentinels): she lost 60 health a game to their shots (hit in 25
    steps, of 45 rounds fired), to 55 with the old rifles (9 of 16 bolts). The first numbers
    tried (4 and 3 rounds within 1.5° and 2°, taking 10 and 5) cost her 249 a game in all to
    149, and she went down 17 times to 6: rounds at 60 m/s hit two times in three whatever she
    does, where a bolt at 18 m/s could be walked out of, so each had to take less.
  - **A bolt leaves the muzzle of their weapon, and the weapon needs the line** (`lineOfFire`
    in `lib/enemies.ts`): the origin is `muzzleOf(aimWeapon(…))` for the enemy's type, held on
    its right. Seeing the player is not enough to wind up: the eye comes round a corner before
    the weapon does, and a bolt sent then went into the wall (some 3 in 100 did). So it winds
    up only with a clear line from the muzzle, and gives up a wind-up that loses it.
  - **They keep track round a corner**: for `intuition` seconds after losing sight, an enemy
    still knows where the player is (`notice`), so it comes round a block the right way and
    its place to shoot from follows. It cannot wind up without seeing them. Then it searches.
  - **A search is a list of places** (`hunt`, `searchPoints`): where the player was last
    known to be, then where they were heading, then places round about, hiding places first.
    It runs to the first and goes on at `searchPace`. **A group splits them up** (`splitUp`):
    a place one searcher is going to comes off the others' lists, and of two going to the same
    place the nearer keeps it.
  - **They hear, and tell each other**: `stepEnemies` takes the step's `noises` (`Noise`).
    `gunfire` (the player's shots, within `earshot`) brings patrolling and searching enemies
    to where it came from; a `cry` (one of them going down, within `alertRange`) brings those
    patrolling. `stepGame` collects them during a step (`GameState.noises`) and gives them to
    the next. An enemy
    that sees the player keeps every ally within `alertRange` informed, each step, so one
    walking up to a fight joins it. Being shot sends an enemy looking for the shooter.
  - **They take turns to shoot**: only one winds up or fires its burst at a time, with
    `volleyGap` after each burst (one that is reloading holds nobody up: its reload is its own
    wait), so a crowd stays fair, and **never with an ally in the way**, nor, with a launcher,
    with itself or an ally where its rocket would burst (`clearOfBlast`: the blast's radius
    round where the player will be), nor with an ally behind its tube (`clearBehind`: in its
    backblast), nor at a player nearer than its rockets arm (`armDistance`). Keep those rules
    if you add enemies or weapons.
  - **They take cover between shots, and wait their turn out of sight** (`Enemy.shelter`;
    `pickShelter`, `isHidden` in `lib/tactics.ts`). An enemy has nothing to do in the open
    while it cannot shoot yet (more than `peek` left of its cooldown) or others are ahead of
    it in the line (`aheadInLine`: the shortest cooldown first, then whoever has waited
    longest, `Enemy.waited`). If something tall is a short straight dash away
    (`TACTICS.shelterSteps`), it goes where nothing of it shows, and comes out when it is
    next. A group that used to stand round the player waiting now shows a few at a time and
    fires as many bolts. The limits, each with a test:
    - not from a player it has only just spotted (`peek` is no less than `reaction`): first it
      shoots;
    - not from a player closer than `nearRange`, who would only follow it round: it backs off,
      facing them;
    - never longer than `hideFor` without news, so it does not lose track. **An ally that sees
      the player keeps hidden ones informed** (`stepEnemies`), so only one alone has to come
      out to look;
    - it comes back out the short way, where it was (`shift` is dropped on hiding): sent
      somewhere else from behind a wall it was unseen for so long that it went searching for a
      player standing in the open;
    - with nothing to get behind, all of this does nothing: it fights in the open as before.
  - **They close in from cover to cover** (`ENEMY.advanceBeyond`; `pickBound`, `wayInShadow` in
    `lib/tactics.ts`). While the place an enemy will shoot from is further off than
    `advanceBeyond`, each `rethink` it makes for the hidden place on its way there
    (`Enemy.shelter` again): against a wall or a pillar with nothing of it showing, no further
    than `TACTICS.bound`, at least `boundGain` nearer its place, the least out of its way, and
    not where an ally stands. It comes at it **through its shadow**: what hides a place hides
    the line behind it too (from the player through the place and on), so it crosses to that
    line and comes up along it, instead of running at the place in plain view. Within
    `advanceBeyond` the rules above take over: it waits behind that wall if it cannot shoot
    yet, or steps out to its place. The limits, each with a test:
    - it winds up and shoots on the way as it would anywhere;
    - only while it would hide at all: with news of the player within `hideFor`, and not from
      one closer than `nearRange`;
    - the hidden place is chosen again each `rethink`, for where the player is now (one they
      have moved to see is given up), and so is the place to shoot from;
    - with nothing to come up behind on its way it goes straight in, and it does not turn
      aside for a wall that is not on its way.

    **On this map it is a short leg**: they notice from `sightRange` at most and shoot from
    about `idealRange`, so the first place is some 6 units off, and they are shot in the fight
    far more often than on the way in. It shows where there is ground to cover (a long line of
    sight, an enemy an ally called over), and changes little in a fight at close quarters.

  - **A hit makes them duck**: it puts off the next shot by `flinch`, which is what sends an
    enemy with cover behind it. One hit while winding up shoots first.
  - **They get out of the laser's way**: `PlayerView.beam` is the beam as it was last step
    (`stepGame` passes it). Within `beamRoom` of it an enemy gives up a shot it was winding
    up, holds its fire, and goes behind something, or straight away from the beam when there
    is nothing. One that stays put is still cut. A charging weapon's warning laser (the PTR41's,
    `GameState.charging`, see Weapons) is a beam to them too, while her laser's is off: they get
    out of its line as they do the cutter's, only while fighting (a patrol does not notice it),
    and the shot, when it comes, hits whoever is still on it.
  - **They find their way** with `lib/navigation.ts`: a walkable grid built once from the
    level (`createEnemyWorld`), A* on it, and the route pulled straight wherever a straight
    line is clear. They go straight when the line is clear and re-plan every
    `repathInterval`.
  - Each step they move first, then the player (who collides with them like blocks), then the
    shots (`Target`s, reporting the ids hit), whose damage the damage resolver takes off
    (`resolveDamage`, `lib/damage.ts`, see Weapons): a type's `health` is in points (75 for
    type 1, three of her assault rifle's 25), and one goes down at none, then a respawn at the
    patrol start its `respawnDelay` later. One badly hurt (`ENEMY.badlyHurt`: 25 points or
    fewer left, of a type with more) takes its places further back. Enemies **never move into
    the player** or closer
    into each other, so nobody is shoved and nobody gets stuck. The aim (`aimPoint`) counts
    them too.
  - **How much they do is a mode** (`EnemyMode`, `stepEnemies({ mode })`, `Game.setEnemyMode`):
    `fighting` (the game), `patrolling` (they walk their patrols and never see, hear or notice
    the player: the rules are given a player who is down and no noises) or `frozen` (each one
    up stands where it is: no step, no shot; it can still be shot, cut and go down, and comes
    back at its respawn). For the workbench's Arena; the game always fights.
  - **Everything they decide is pure and has no randomness**: what differs between enemies
    comes from their `id` (the directions each weighs, how long each holds a place). So a
    fight can be replayed in a test: `enemies.test.ts` runs whole fights (`skirmish`) and
    checks what happened. Test a new behaviour that way, and check the test fails without it.
    The fight tests tune every type the same (`everyKind`), so the types rolled change nothing.
  - **Types of enemy are content, not code** (see Content): each is a definition in
    `content/enemies/` (`soldier.json`: `enemyType1`, the armoured soldier; `runner.json`:
    `enemyType2`, the runner, quicker to move and to fire but down with 50 health (two of her
    shots), and hurting half as much; `rocketeer.json`: `rocketeer`, the soldier with a rocket
    launcher, see Rocket launcher). **No file in `lib/` names one.** The rules get them as `EnemyWorld.roster`, a
    `Roster` of `EnemyKind`s (`{ id, tuning, hold }`: what the rules need, nothing of the look),
    in `order`; `rosterOf(definitions, tuning)` builds it (each type's weapon as `tunedWeapon`
    has it, see Weapons), and `Game.setTuning` builds it again. They fight by the same rules; every rule reads the enemy's own kind (`kindOf`;
    `think` hands `fight`, `hunt` and `patrol` an `OwnWorld`, and takes the muzzle from the
    kind's `hold`). Turn-taking goes by the shooter's type: after one fires, everyone waits that
    type's `volleyGap`.
    - **The type is rolled at every spawn and respawn** (`rollType`, walking the roster in
      order), weighted by each type's `share` (0: never; every share 0: all the first type). It
      is random-looking but pure: a hash of `EnemyWorld.seed`, the enemy's `id` and its `lives`
      (respawns so far). So a test replays a game, while `createGame` draws its `seed` with
      `Math.random()` (a test page can pass one) and each game has another line-up. A new
      `share` shows at the next respawns; nobody already up changes type. A test pins the
      line-ups a few seeds rolled before the types were definitions.
    - **Bolts belong to their shooter's type**: `stepEnemies` returns `EnemyShot`s (a `Shot`
      with its `type`, and `by`: the id of who fired, for the flash at its muzzle), and
      the game keeps one `Flight` per type (`GameState.bolts`), each with the speed, lifetime
      and damage of the weapon that type carries (`EnemyKind.weapon`, the damage by the type's
      `damageShare`), and `createGame` one shot view per type in the look of its weapon's `shot`
      (the soldiers' and the runners' are her assault rifle's: thin and yellow).
    - **To add a type**: copy a file in `content/enemies/`, give it a new `id` and `order`, and
      change what makes it itself. Nothing else: the editor, the schema, saved settings, the
      rules and the views all go through the definitions. Its `model` is a folder in
      `assets/characters/` (another type's, or a new one; none: the robot). An `id` is what
      saved settings keep: never change a shipped one (`label` is the name people see).

- **Player health** (`lib/vitals.ts`): how much she has is her character's (`health` in her
  file's `tuning`, a row of the editor's Character section: Alice's is 100), read in the step
  through `characterTuningOf`; the rest (`VITALS`: the hurt flash, `regenDelay`, `regenRate`,
  `respawnDelay`, `spawnShield`) is the same for everyone. Bolts (`stepFlight` with the player
  as the only target) take the `damage` of the weapon that fired them, by the share of it the
  type that fired takes (`damageShare`), through the damage resolver as every hurt is (`resolveDamage`: her points and an enemy's are the same points);
  health comes back after `regenDelay` without a hit, up to her character's and never past it
  (`stepVitals(vitals, { dt, maxHealth })`). Drones that repair (the Medic) give it back sooner,
  from the step she is hit, and add to it (`repair`, see The Medic below). She starts with all of
  it (`freshVitals`). At 0
  the player is down: input is ignored except looking around, enemies forget them, and after
  `respawnDelay` they come back at the spawn with all of it again and a short `spawnShield`.
  Changed in the editor while she is up, her health moves by as much (`retuneVitals`, through
  `retuneGame`, as `retuneEnemies` does an enemy's): never under a point, nor over the new
  health; down, she comes back with the new one. The HUD shows it out of her character's, as
  tuned now (`HealthBar`'s `max`); a retune reaches it as `onHealthRetuned`, which is no hit.
  Enemy bolts and the player's shots in flight are the same `Flight` data (`lib/shooting.ts`),
  drawn by two `createShotView`s with different styles. Her assault rifle's shots hit at once
  instead (its `hitscan`, see Weapons): their hits join the others in the same step, their
  tracers are drawn by `createTracerView`; an enemy's never do: in its hands the same rifle's
  shots fly.
- **Drones** (`lib/drones.ts`): her loadout's fly round the player the whole time (two
  Sentinels in each character's own; see "Who flies" below). An orbiter (the Sentinel) laps on
  its own route from `DRONE_ROUTES` (how far out, how high, how fast and which way round, how much
  it rises and falls), taken in lane order: weaving up and down, a tilted lap the other way round,
  then wide and slow round her chest, and tight and quick over her head. So each character's own
  two weave and tilt round her, one each way, rather than fly two flat circles (the first two
  lanes were the flat ones until 2026-12-24); four fly all four. A follower (the Medic) keeps to a
  spot of its own over her (`FOLLOW_SPOTS`,
  see The Medic below). A drone eases toward its place (`DRONE.follow`), so they trail a little
  when the player runs and never move in step. Add or change a drone's route by editing a route.
  - **Types of drone are content**: a type a file in `content/drones/`, named for its id
    (`sentinel.json`, `medic.json` and `interceptor.json`), with its label, `order`, `role` (a
    label only, one of `DRONE_ROLES`), `notes`, its capabilities (below), the weapon it carries
    (`weapons`, below), `tuning` (how fast and how far out it laps, its `range`, how much it
    repairs and from how far, how far it stops what is fired at her and with how much ammo)
    and its own colours (`look`: its body and its lights idle, locked, firing, repairing and off;
    every type has all of them, a colour its capabilities never show included). What the whole squad shares is
    `content/squad.json`: the gap between turns (`volleyGap`). Each `Drone` has a `type`; the
    squad's lanes are a `SquadPlan` (a type a lane, `squadPlanOf` in `lib/step/setup.ts`: the
    setup's drones). A new type is a file alone: the
    editor shows it and Save writes it, with no code. Each type's shots fly as a `Flight` of
    their own (`GameState.droneShots`, by type, as the enemies' bolts are), as far as its own
    `range` takes them, at its weapon's speed.
  - **Who flies is her loadout's** (phase 4 of the drone plan): `Loadout.drones`, types of drone
    by id, one more than once, in no order that means anything. Each character carries a number
    of drones (`carries.drones`: her slots, 2 for Alice and Moltar) and a loadout of his own
    (two Sentinels each), which a player's pick keeps to (`loadoutProblems`: as many as her
    slots, no fewer, each a type there is). **A player picks them** on the loadout screen since
    phase 6 of the drone plan: from two types of drone (three ship), a Drones section under her
    weapons fills
    her slots with any types, a type in as many as she likes, each character keeping his own; a
    player who changes nothing flies his own two Sentinels (see [docs/loadout.md](../loadout.md)'s
    "Her drones"). Nothing of the game changed for it. The game plays
    as many as it is given, none included, and gives out the lanes in the types' `order`, drones
    of one type together as given (`squadOf`, a stable sort: `["b", "a", "b"]`, with `a` first
    in order, flies `[a, b, b]`); `gameSetup` keeps them (`GameSetup.drones`), refusing a type
    there is not, and a respawn brings them back. The tuning says nothing of how many fly: the
    editor's count slider and `squad.json`'s `count` went, and `retuneGame` resizes nothing. The
    workbench's Arena changes the squad of the game running (`Game.setDrones`: `resquadSetup`,
    which a respawn then brings back, and `resquadGame`, through `resizeDrones`, as the count's
    slider did). **Play changed in one way, on purpose**: a game flies two Sentinels, not four,
    as no player has drones in a kept pick yet. Replays of whole games (the yard, the arena and
    the courtyard, two seeds each, 3,000 steps) were byte for byte `main`'s, four Sentinels
    from a loadout changed in the game to 7, 2 and 4 against the count retuned 4→7→2→4, and the
    first character's own against the count at 2. Each caught a mistake planted to test it: her
    own made three differed from the first step, and a change that made new drones in place of
    resizing them differed from the first change.
  - **What a type does is its capabilities**, each a `{ kind }` in its file: how it flies
    (`movement`), whom it shoots (`targeting`), what it stops of what is fired at her
    (`interceptors`, a list, empty or not, one of a kind at most) and what else it can do
    (`abilities`, a list, empty or not). There are two kinds of each: the Sentinel's `orbit` (its
    lap on its lane's route), `nearest` (the nearest enemy in reach with a clear line) and `lift`
    (under her feet on a jump made in the air), the Medic's `follow` (a spot over her, turned with
    her facing), `none` (no target) and `repair` (her health back), and the Interceptor's
    `bullets` (the enemies' shots in flight) and `projectiles` (their rockets and grenades). Each
    kind is a pure function in `lib/drones.ts` (`courseOf`, `markOf`, `canLift`, `canRepair`) or,
    an interceptor's, in `lib/intercept.ts` (`supplyOf`, and what it stops), picked by a `switch`
    that covers every kind: its `default` takes a `never` (`unknownKind`, given the capability itself,
    as a union of two narrows to `never` whole), so a kind added to a union without its `case`
    fails to type-check. The schema refuses a kind it has no rule for, and a capability with more
    than its `kind` (strict objects, a discriminated union on `kind`).
    - **Their numbers stay in the type's `tuning`** (`tuning.drones.<id>`, the editor's rows), one
      shape for every type: `orbit` reads `orbitSpeed` and `orbitSize`, `nearest` reads `range`,
      `repair` reads `repairRate` and `repairRange`, `bullets` reads `interceptRange`,
      `bulletAmmo` and `bulletRecharge`, `projectiles` reads `interceptRange`, `projectileAmmo`
      and `projectileRecharge`; `follow`, `none` and `lift` read none. That is
      one table, `DRONE_SETTINGS_READ`, and `settingsReadBy(type)` the settings a type's
      capabilities read (`capabilityKinds(type)`: its movement, its targeting, each interceptor,
      each ability): the editor shows a type those sliders alone. Every file has every
      setting (the Sentinel's `repairRate` is 0, and its notes say it never repairs; the Medic
      keeps an orbit and a range it never reads; both keep an ammo of 0 for interceptors they have
      not), so a draft saved before a setting was there
      reads it from the file (`parseSavedTuning`). How often it fires, how fast its shots fly and
      what they take off are its weapon's (below). What stays fixed stays in `DRONE`,
      `DRONE_ROUTES`, `FOLLOW` and `FOLLOW_SPOTS`.
    - **The rules take a type as a `DroneKind`** (its id, its tuning, its capabilities and its
      weapon, by id: `DroneKinds`), never its file: `droneKindsOf` in `lib/droneKinds.ts`
      builds them
      from the content and the tuning (a type the tuning has nothing for flies on its file's own,
      and carries its weapon as tuned, as the enemies' roster does). `createDrones`, `stepDrones`
      and the step's drone shots (how far each type's fly, how fast, what they take off) read
      them through `droneKindOf`, which says so of a type there is none of.
    - **What is the squad's, not a type's**: the lanes (`DRONE_ROUTES`, `routeOf`, `slotAngle`),
      the followers' spots (`FOLLOW_SPOTS`, by rank), the turns (`volleyGap`), who lifts
      (`liftersOf`), and that no two touch.
  - **The Medic** (`medic.json`, phase 5 of the drone plan): it follows her, aims at nothing and
    repairs her. No character's own loadout has one; a player flies it by picking it on the
    loadout screen (phase 6 of the drone plan, see [docs/loadout.md](../loadout.md)'s "Her
    drones"), an admin also in the workbench's Arena (see [docs/workbench.md](../workbench.md)),
    and the tests do.
    - **`follow`: a spot over her, turned with her facing.** The spots are a constant list,
      `FOLLOW_SPOTS`, as `DRONE_ROUTES` is: twelve, on one ring 1.6 m out and 2.9 m up
      (`RING_RADIUS`, `RING_HEIGHT`), 30° apart, ahead of each shoulder first (±60°, then ±120°,
      0°, 180° and the rest between). The n-th follower of the squad, in lane order
      (`followerRanks`), takes the n-th spot, whatever lane it is in. Its place is on the ring at
      an angle (`Drone.angle`, which for a follower is that, not a lap's) that swings toward its
      spot as she turns, easing in at `DRONE.follow` and never faster than `FOLLOW.swing` (4
      radians a second); a half turn at once goes round the positive way, so every follower
      goes round the same way and they keep their spacing. It closes on its place at
      `DRONE.follow`, as an orbiter does, so it trails her a little when she runs. Next to a
      block it tucks in over her head (`reachable`). While she is down it stops turning and sinks
      to `FOLLOW.restHeight` (0.85 m, above the orbiters' 0.35), and goes back up to its spot when
      she does.
    - **Why there, and never at her shoulders**: no two drones may touch, Sentinels and Medics
      mixed. The laps top out at 2.7 m, and a Sentinel diving from its lap to under her feet
      passes through every point within 1.4 m of her below about 3.1 m. A spot by her shoulder
      would be crossed by a lap or by a lift, and a spot that turns with her faces a half turn in
      one step (the mouse): moved in a straight line, followers would cut across her middle. So
      the spots are above every lap and outside every dive, and a follower comes round its ring
      rather than across it. Measured at the default tuning, standing, running every way,
      turning steadily or a half turn in one to ten steps, lifting at every point of the laps
      (a jump and another in the air, the second 4 to 38 steps in, facing eight ways): the
      closest two drones come is 0.44 m (4 + 4), 0.45 m (6 + 6), 0.46 m (2 + 2), 0.53 m
      (1 + 1), 0.74 m (twelve Medics), against the 0.4 m at which two touch. The trade: Medics
      hover high over her, not at her side.
    - **`none`: it aims at nothing.** `markOf` gives no mark, so it looks the way she does, never
      fires and never holds up the turns of the drones that do. A type that aims at nothing and
      carries a weapon is refused (`droneWeaponProblems`: it would never fire it).
    - **`repair`: her health back.** Each Medic gives her its `repairRate` a second while she is
      up, under her health, and its centre is within its `repairRange` of her middle (her feet
      plus half her height); several add up, never past her health, and never from down
      (`repairsOwner(drone, { kind, patient })` says whether one repairs her this step,
      `squadRepair(drones, { kinds, patient, dt })` how much the squad gives, and `repair` in
      `lib/vitals.ts` adds it). It starts at once after a hit; her own regeneration still waits
      `VITALS.regenDelay`, as a repair leaves `sinceHit` alone. In the step it is part 10, after
      the step's bolts and before `stepVitals`, from the drones as part 5 moved them (see
      [step.md](step.md)). The defaults: 4 a second within 6 m, every spot well inside it.
    - **It does not lift** (`canLift` is false): a squad of Medics alone lifts no one, and with a
      Sentinel and a Medic the Sentinel goes under her feet alone. Her jump in the air is the
      physics', and never reads the drones: a test plays it the same with Medics, Sentinels or
      none.
    - **Lanes**: a follower takes a lane id as every drone does (a type a lane, in the types'
      order), and never flies `routeOf(id)`. Past four drones, an orbiter that shares a route
      with a follower's id keeps the gap the follower would have flown in (`slotAngle` counts
      every lane), so the orbiters of that route are spread for more drones than lap it.
    - **Changed in the game running** (`resquadGame`, the Arena's slots): a Medic kept takes a
      route's angle as every drone kept does (`resizeDrones` knows lanes, not kinds), and swings
      round its ring to its spot within a second, perhaps past another follower; a new one flies
      out from over her head. Only a look, and only in the Arena: drones block nothing.
    - **Seen**: its lights show its look's `repairing` colour while it repairs her, worked out from
      the game's state by the rules' own `repairsOwner` (`engine/drones.ts`); nothing is added to
      `Drone` or `GameState`. A thin beam in that colour runs from it to her chest as drawn
      (0.62 of her height, from her model as the player's view placed it that frame), breathing,
      with three motes running down it to her: it comes on in 0.12 s as the repair begins and
      dies away in 0.3 s once it ends (she is whole, out of reach, or down). It is unlit, and
      laid over what is behind it rather than added: added, its pale green came out white over
      a sunlit ground and read as a tether. Only a look: no rule reads it, and no sound.
    - **Shots**: `GameState.droneShots` has a flight for each type that carries a weapon, none for
      the Medic, so a game with no Medic is the same state as before it.
  - **The Interceptor** (`interceptor.json`, the owner's request of 2026-12-24): a defense drone
    that stops what is fired at her. It laps as a Sentinel does (`orbit`), aims at nothing
    (`none`), carries no weapon and lifts no one; what it does is its `interceptors`, its slots.
    No character's own loadout has one: a player flies it by picking it on the loadout screen
    (under Defense), an admin also in the workbench's Arena. The rule is `lib/intercept.ts`.
    - **Two kinds of interceptor, a slot each**: `bullets` stops shots that fly (the enemies'
      bolts, each type's `Flight` in `GameState.bolts`), `projectiles` what a launcher fired (an
      enemy's rocket or grenade, a body in the physics engine's world). A type has none, one or
      both, one of a kind at most (the schema refuses two). The shipped Interceptor has both; a
      type with `bullets` alone stops bullets and nothing else, which is one line less in its
      file. There is no rank that unlocks a slot: nothing in the game has ranks yet.
    - **Each has ammo of its own, a drone's own count**: its type's `bulletAmmo` (20) or
      `projectileAmmo` (2). A stop spends one. A drone keeps what it has spent, not what it has
      left (`Drone.ammo`, an `AmmoUse` a kind: `spent` and `recharged`; `FULL_AMMO` for one just
      made), and what is left is its type's ammo as tuned now less that (`ammoLeft`), so a retune
      applies at once and `createDrones` and `resizeDrones` need no kinds for it. So of 30 bolts
      fired at her one Interceptor stops 20 and 10 fly on.
    - **It comes back by itself**: one every `bulletRecharge` (6 s) or `projectileRecharge`
      (15 s) while some is spent (`rechargeAmmo`), to the step; a recharge of 0 gives none back. A
      respawn brings all of it back (her drones are made again), and so does a place in the squad
      that takes another type. Why 6 s: in scripted games of 50 s on the three levels (two seeds
      each, a Sentinel and an Interceptor) the enemies sent 19 to 28 bolts within its reach, about
      one every two seconds. At 3 s a bullet its ammo never fell under 10 of 20, so the limit
      never showed; at 6 s it fell to 3 to 10, and at 10 s it ran out once. Slower than the
      enemies fire, so a long fight empties it; quick enough that a lull fills it. That was
      against single bolts. Since the enemies fire bursts (2026-12-24) they send about 50 rounds
      in such a game, more than it gets back: over 9 games she lost 33 health a game to their
      shots with one Interceptor beside a Sentinel, to 60 with two Sentinels (1 to 55, against
      the bolts). It stops the best part of a burst and runs dry in a long fight, which is the
      limit its ammo is for.
    - **What it stops** (`stepInterceptors`): an enemy's, within its type's `interceptRange` (5 m)
      of the drone itself, with nothing solid between them (`clearLine`); a bolt only while it is
      still coming at her (one that has gone by her is let go). Hers are never stopped (her
      rockets and grenades are `by` her; her shots and her drones' are other flights), nor a
      rocket gone dud. One a step for each interceptor of each drone, the one nearest her middle
      first, the drones in lane order, and nothing twice: two Interceptors stop two bolts in one
      step. Never while she is down, nor by a drone lifting her (no Interceptor lifts, but a type
      could have both).
    - **What is stopped is gone**: a bolt hits nothing; a rocket or a grenade bursts nowhere, as
      when the laser cuts one (`withoutStopped` takes each out of the game, and the step takes
      its body out of the physics engine's world: `bodiesStopped`). No damage, no blast, no
      decal.
    - **In the step** it is the end of part 5 (see [step.md](step.md)): after `stepDrones` and
      its shots are launched, before the damage resolver. So a bolt fired in part 2 of that step
      can be stopped in it, and one that would have hurt her in part 10 never does; a rocket or
      grenade is stopped before part 7 flies it. `GameState.interceptions` keeps each stop for
      `INTERCEPT.shown` (0.25 s) to be drawn (`ShownInterception`: the drone, where it was, where
      what it stopped was, its age), and each makes the sound `droneIntercept` where that was.
    - **Seen and heard**: each stop is a zap from the drone to where what it stopped was, with a
      spark there (`engine/drones.ts`: unlit, laid over what is behind it as the repair beam is,
      thinning and fading while the state keeps it, a pool of them used again), and the drone's
      eye and band flare as for a shot. With every one of its interceptors out of ammo
      (`outOfAmmo`) its lights show its look's `off` colour, as with her down, until one comes
      back. The HUD shows what the squad has left of all it holds, a row a kind
      (`squadAmmo`, `GameEvents.onInterceptors`, `InterceptorAmmo` under her health and the
      score): nothing for a squad with no interceptor.
    - **A game with no Interceptor plays as before**: a type with no interceptor is stepped to
      the very same drone, nothing is stopped, `GameState.interceptions` stays empty, and every
      drone carries a `FULL_AMMO` it never reads. The Sentinel's and the Medic's files gained
      `interceptors: []` and the five settings (ammo 0), which changes the content's hash.
  - **What a type fires is a weapon of `content/weapons/`** (phase 3 of the drone plan), which its
    file names by id (`weapons`: one at most, or none). The Sentinel carries the drone gun
    (`drone-gun.json`: 60 m/s, 25 damage, 25 shots a minute, which is a shot every 2.4 s to the
    last bit, and its shots' look, moved there from the Sentinel's file). It is a weapon like any
    other: the editor tunes it in its Weapons section (its speed, damage and fire rate) and Save
    writes it to its own file; a weapon of a character or an enemy could be a drone's too.
    - **`DroneKind.weapon`** is its weapon as tuned (`tunedWeapon`): its `WeaponTuning` and its
      `FireTuning` (`DroneWeapon`), or `null`. The firing pass fires a drone when its time since
      its last shot (`sinceShot`) has reached its weapon's interval (`intervalOf`, 60 over its
      rate), or it has never fired, and it is its turn. `sinceShot` is `null` until a drone first
      fires (one just made, or flown in by a change of squad): it stays `null` while the drone
      does not fire, counts up from 0 once it has, and a `null` never holds up another's turn
      (`someoneElseFired`). It was `Infinity`, which JSON writes as `null`; replays of whole
      games were byte for byte the same after. The view shows no flash for a `null` (its eye
      flares for `FLASH`, 0.15 s, after a shot). So a rate turned up in the editor applies at
      once. Its fire's mode means nothing in a drone's hands, as in an enemy's: its rate and the
      squad's turns say when.
    - **A type with none never fires**: it still picks a target as its `targeting` says and faces
      it, and never holds up the turns (its `sinceShot` stays `null`). The step has nothing of
      its to fly, and the engine draws no shots for it.
    - **Its shots** are launched at its weapon's speed, live its range and `DRONE.shotOverreach`
      over that speed (`droneShotLifetime(tuning, weapon)`: how far past its range one flies is the
      drone's, how fast the weapon's), and each hit takes its weapon's damage, in the step's
      order as before (types in content order, hits in flight order). Two types may share one
      weapon: their shots stay apart, each type's flight as long as its own range says.
    - **What it may carry** (`droneWeaponProblems`, in `weaponProblems`, worded as the enemies'
      are): a weapon there is, one at most (a drone keeps one `sinceShot`, not one a weapon), that
      fires shots that fly (`weaponCategory` is `shots`: no beam, rockets, grenades nor hitscan),
      with no magazine (it never reloads), no handling (it aims its own) and no charge. The schema
      takes one id at most, and `readContent` refuses an id that is no weapon, as it does for a
      character's or an enemy's.
    - **Play did not change**: the replay of whole games (the yard, the arena and the courtyard,
      two seeds each, 3,000 steps, the count retuned 4→7→2→4) was byte for byte the same as
      before; launching drone shots at 61 m/s, or a hit taking 30, made it differ.
  - **`stepDrones` runs the squad in a fixed order**, each part for every drone before the next:
    tasks (the abilities: who lifts this step), movement, targeting, firing. Firing walks the
    drones in lane order, each seeing those before it as they are this step and those after it as
    they were (`someoneElseFired`), exactly as when each drone was stepped whole in turn: a
    replay of whole games was byte for byte the same.
  - **Route radii stay at least half a unit apart**, more than a drone is wide, so two drones can
    cross paths without touching. A test checks that they never do.
  - **They shoot the nearest enemy within `range`** that they have a clear line to (`clearLine`,
    `lib/ray.ts`), patrolling or not, and **take turns** like the enemies do: one shot at a time,
    `volleyGap` apart. `range` is a little under `ENEMY.farRange` on purpose: an enemy holding
    back is only reached by the drones passing on its side, and all of them join in once the
    player closes in. At `farRange` or more the drones do most of the fighting by themselves.
  - Next to a block a drone tucks in over the player's head rather than fly through it. While
    the player is down the drones hold fire and sink (an orbiter to the floor, a follower a
    little higher); they come back with the player at the spawn.
  - Each step, after the player's weapon: drone shots in flight move, `stepDrones` runs and its
    shots are launched, and their hits go to the damage resolver together with the player's,
    each its type's weapon's damage. Each type's shots are a `Flight` of their own, drawn by a
    `createShotView` of their own in its weapon's `shot` look (a type with no weapon has none);
    `createDroneView(scene, { definitions, crowd, glows })` draws each drone in its type's
    colours, and draws one again when its type changes. A drone that is all there is three
    copies of the game's shapes (`engine/crowd.ts`: its shell, its eye, its band, each one
    draw call for every drone of the game, and the shells one more into the sun's shadow
    map); one fading between the camera and her is drawn by three meshes of its own as it
    always was, and so is one past `DRONE_COPIES` (32). See
    [content.md](content.md)'s "What there are many of is drawn in copies".
  - Drones can't be hit and block nothing: enemies, bolts and the player's aim ignore them.
  - **Two of them lift her on a jump made in the air** (`DroneOwner.lifted`, from
    `risingOnAirJump`; `Drone.lifting`). It is a look: the jump is the physics', made on the
    press, and never waits for them (see Movement). It is an ability, `lift`: only drones of a
    type that has it (`canLift`) are picked, whatever lanes they are on; with none that can, nobody
    goes under her feet and she jumps the same. On that step the two lowest of them
    (`liftersOf`: the same two until it is over) leave their laps for under her feet, and are
    there within a tenth of a second: each is first carried along with her (`owner.velocity`),
    then closes at `DRONE.rush` (25 a second, against `follow`'s 8). When she stops rising they
    fly back to their laps, which went on turning meanwhile.
    - **Under her soles, either side of the middle, in line with their laps** (`underFoot` 0.25
      below, `footSpread` 0.28 out; `underFoot()`): not her left and her right foot. Each then
      darts straight in and leaves by its own side. Sent to a foot each, the two flew back
      through one another.
    - Never into the floor or a block she is over (`groundUnder`): they stay a drone's room
      above it, so a jump made just over the ground has them at her ankles.
    - **They hold fire while they lift** and face the way she does; the others go on as they
      were. One drone alone goes under the middle; with none she jumps the same.
    - Down, nobody is lifted (`liftersOf`).
    - **The limit**: with four (the fixtures' squad) or her two no two ever touch, lifting or
      flying back, and a test says so over many timings; nor do the pair with 2 (the game's), 3,
      8 or 12, nor any two of a mixed squad (2 + 2, 1 + 1) or a Medic and anyone in 6 + 6. The
      routes' order counts here: with the tilted lap first, two of four flying back from a lift
      could meet (in 24 of 8,256 jumps measured), and with the old order (the flat routes first),
      two of 6 + 6 (in 152); in today's order neither ever did. With more than four Sentinels
      (laps shared), one flying back can brush one on its lap for a frame. Only a look: drones
      block nothing.
  - **Seen, not heard**: a lifting drone burns a jet under it (`engine/drones.ts`: a cone,
    unlit and additive, fading to its point by vertex colours; never a light, which would
    recompile every material) and its eye and band flare. She **stands on them** while they
    lift (`liftedAir`, see The character's model). The second jump sounds as the first does:
    the lift has no sound of its own.
  - **Online**: no drones fly at `/play`, so nothing is intercepted there either: the game server
    runs movement only (`applyControls`
    and `stepPlayer`, every seat Alice with her first weapon: see
    [online-matches.md](../online-matches.md)). What is ready for them: a game's state goes
    through JSON and back unchanged (`sinceShot` is `null`, never `Infinity`), which the test "a
    game's state through JSON" in `lib/game.test.ts` holds. At the online roadmap's step 2 (several
    players in the rules, the server running `stepGame`), the server runs each seat's drones: her
    own predicted, the others drawn a little in the past.

# The game's and the studio's files

Moved word for word from [CLAUDE.md](../../CLAUDE.md), which keeps the rules most tasks need.

```
src/modules/game/
  content/      # what the game is made of, as JSON (see "Content" below): checked, never code
    characters/ #   a character a file, named for its id (player.json: Alice, the first, her id
                #   "player"; moltar.json: Moltar, the second, the soldier's body, picked at / and
                #   in the workbench's Arena): drop one in, a new character. Her id
                #   (what a loadout names her by), label, order (the first is played when none
                #   is picked), model folder, tuning defaults, hold, holds (a place of its own
                #   by a weapon's id: the launcher's shoulder), arsenal (every weapon she may
                #   carry), carries (a pick's caps: 2 weapons, and 2 drones, her drones'
                #   slots; and charges, how many she may have planted at once: 1), loadout (those she carries when none is picked, on keys 1 and 2 in
                #   order: Alice's the assault rifle and the rocket launcher, Moltar's the
                #   assault rifle and the grenade launcher, and the drones that fly with her:
                #   two Sentinels each, held to her caps as any pick) and specials (none yet)
    enemies/    #   a type of enemy a file (soldier.json, runner.json, rocketeer.json): drop one
                #   in, a new type
    weapons/    #   a weapon a file (compact-gun.json: her assault rifle, the soldiers' and
                #   the runners' too; iron-reaper.json, rocket-launcher.json, grenade-launcher.json,
                #   frag-grenade.json (thrown by hand: a `throw` and `shrapnel`),
                #   c4.json (planted by hand: a `plant`),
                #   laser.json, ptr41.json, drone-gun.json: what the Sentinel fires, held
                #   by no hands), named for its id: its look (and model, if it has
                #   one), its three points, its shots' look and what they do (a beam's look,
                #   for the laser), how it fires (`fire`); a launcher's rockets (`launcher`), a
                #   grenade launcher's grenades (`grenade`), a charged shot's charge (`charge`)
    drones/     #   a type of drone a file (sentinel.json, medic.json, interceptor.json), named
                #   for its id: label, order, role, its capabilities (movement, targeting,
                #   interceptors, abilities: each a { kind }), the weapon it carries (weapons: one id at most, of weapons/),
                #   tuning defaults (every setting, read or not), its colours (look)
    squad.json  #   what every drone flying with her shares: volleyGap (how many fly, and of
                #   which types, is each character's: carries.drones and her loadout's drones)
    camera.json #   the camera behind the player: where it sits and looks, over her shoulder,
                #   how fast the mouse turns it and how far it tilts, how it follows, when a
                #   drone in its way fades
    sounds.json #   each named sound's recording, volume and pitch variation; the loops' files
    look.json   #   the look of the picture: its tone curve, its exposure, how much the
                #   surroundings light and are reflected, the two lights' strengths. Only seen:
                #   no part of Content (infra/look.ts reads it), so of no content version, and
                #   not in the game server
    levels/     #   a level a file (yard.json: the game's; courtyard.json; arena.json: the
                #   workbench's), named for its id: floor, spawn, blocks, patrols, decor
    props/      #   a prop a file: its model in assets/props/ and how it fits a box (wall.json)
    surfaces/   #   a surface a file (none yet): its maps in assets/surfaces/, the metres a
                #   repeat covers, whether a block's colour tints it. No part of Content
                #   (infra/surfaces.ts reads it), as look.json is not
    dress/      #   what a level wears, a file a level, named for the level's id (none yet): a
                #   surface for its floor and one for each kind of its blocks. No part of
                #   Content either
  lib/          # pure game logic: no three.js, no DOM, no React — unit-tested
    content.ts  # the definitions' types (CharacterDefinition, EnemyDefinition, WeaponDefinition,
                #   Content…; Loadout,
                #   { character, weapons, drones }, and DefaultLoadout, her file's, without the
                #   character; CarryCaps: weapons and drones),
                #   rosterOf, defaultTuning,
                #   contentProblems (what the schema can't see: sounds exist, numbers fit the rules;
                #   its weapons' part is weaponRegistry.ts's weaponProblems)
    weaponRegistry.ts # the one door to the weapons (phase 11): findWeapon / weaponOf (one by id),
                #   weaponCategory (what one fires, from its parts: beam, rockets, grenades,
                #   planted, hitscan, shots; never stored), firesBeam, tunedWeapon (a weapon's
                #   configuration, TunedWeapon: its definition with the tuning over it, what the
                #   step, rosterOf and the editor's export all read), tunedWeapons (all of them by
                #   id, once a step) and tunedParts (one part of each that has it), weaponBlast (what
                #   of a weapon bursts: its rockets' or its grenades' blast), tunedDefinition
                #   (a weapon's file with the tuning written in: the editor's export), carriedBy (a
                #   character's weapon as it carries it), heldAt (where she holds a weapon),
                #   carriedOf (the weapons of a loadout, on her keys), laserOf and
                #   launcherOf (the first that fires a beam, rockets), droneWeaponOf (a type of
                #   drone's), carriersOf (who carries one: the characters, then the types of
                #   enemy, then the types of drone), weaponProblems (every check of the
                #   weapons and who carries them) and weaponModelProblems (a model not in
                #   assets/weapons/)
    level.ts    # what a level is to the rules (Level, Block and its BlockKind, EnemySpawn), and
                #   COVER: the sizes of a wall, a pillar and a barricade
    levelChecks.ts # validateLevel(level): the rules every level is held to, as LevelProblems
                #   (check, message, and the blocks, patrols and places it is about)
    propFit.ts  # propPlacements: where a prop's model goes in a box (stretch, contain, tile)
    weaponModel.ts # weaponFrame: how to lay a weapon's model (butt at 0, barrel along +z, its
                #   thinner end the muzzle, on the axis); handPlaces: where the hands go on it
    photoBox.ts # a box that wears a photo: straighten (the face seen at an angle, made
                #   straight), reliefOf and normalMap (height from its shading), the faces laid
                #   out on one texture, boxMesh; photoBox does it all (scripts/make-wall.mts)
    photoTile.ts # a square that repeats, from a photo: middleSquare, meetEdges (its far
                #   edges laid over its near ones), evenLight, tileNormals (a normal map that
                #   wraps); photoTile does it all (scripts/make-surface.mts)
    surface.ts  # SurfaceDefinition and LevelDress (what the floor and the plain blocks are
                #   drawn with; no part of Content), Dressing, dressOf, dressProblems (its
                #   check), blocksWorn (a level's blocks by what they wear), mapPlace (where a
                #   corner is on a surface's maps, by the metre)
    clock.ts    # tick(): the fixed step as a pure function of frame time, time scale and
                #   single steps (stepOnce); STEP, MAX_FRAME_TIME, TIME_SCALE; beatScale: the
                #   beat of slow motion after a kill, on real time
    game.ts     # the step (see "The step"): stepGame(state, { input, dt, setup, ports }) →
                #   { state, events, cameraYaw }, GamePorts and GameStep: a game as the match
                #   of one it is, stepped, and what it caused heard for her
    matchFrame.ts # what a frame of a match is drawn from, as plain data: MatchFrame (each
                #   seat as the game she plays, SeatFrame, or null for a seat nobody is in, once
                #   what the seats share, whose page it is, FrameTimes); matchFrameOf, frameOfGame (a game of one)
    match.ts    # a match's step: stepMatch(match, { inputs, dt, setup, ports }) → { match,
                #   events, cameraYaws }, StepMatchParams and MatchStep. The order of its
                #   eleven parts and nothing else: what it steps, reads and causes, and each
                #   part's rules, are in step/. Several seats, each with a world of her own
                #   (MatchPorts), her inputs none, one or two a step
    noLaserPort.ts # NO_LASER_PORT: a LaserPort that cuts nothing, for a match no engine draws
    step/       # what the step is made of, a file each, and its parts (parts/):
                #   state.ts (GameState, the whole game as plain data, and createGameState;
                #   HerShots, the shots of each gun she carries, by its id; Charging,
                #   DroneShots, GameBefore; ownerOf and droneOwnerOf, her as her drones see
                #   her; retuneGame, her health and the enemies' under new tuning;
                #   respawnEnemies; resquadGame, her squad changed in a game going on: the
                #   arena's switch),
                #   matchState.ts (MatchState: each seat's own, SeatState, and what they
                #   share, SharedState, with SeatBefore and SharedBefore; FiredBySeat, each
                #   seat's rockets, grenades and charges; matchOfGame and gameOfMatch, a game
                #   as the match of one it is and back; createMatchState, one as it starts),
                #   matchSetup.ts (MatchSetup: SharedSetup and each seat's SeatSetup;
                #   seatSetupOf, a seat's GameSetup, made once; matchSetupOf, the match a
                #   game of a setup is, its seat playing that setup itself;
                #   createMatchSetup, one of several players, with no enemies),
                #   setup.ts (GameSetup, what a game is played on, the character played
                #   included, and gameSetup; retuneSetup; squadOf, her loadout's drones in
                #   lane order, by their types' order; resquadSetup; gunsOf, the guns she
                #   carries, by id; squadPlanOf, her drones' lanes, and each type of drone as
                #   the rules take it: droneKindsOf, in droneKinds.ts),
                #   input.ts (GameInput, what she asks of a step, and AimRay),
                #   events.ts (GameEvent: what a step causes outside itself, an interface a
                #   kind, as she hears it),
                #   matchEvents.ts (MatchEvent: the same, as a match's step makes it, with
                #   whose each is and where: MadeSound, MadeFile, SeatEvent, WorldEvent),
                #   hearing.ts (hearMatch: a match's events heard for one listener, after
                #   the step, which never imports it),
                #   cuttables.ts (what the laser cuts in a game: ENEMY_CUTTABLE,
                #   ROCKET_CUTTABLE, GAME_CUTTABLES, and the world they are cut in,
                #   GameCutWorld),
                #   tables.ts (what a game reads of its setup again and again, made once a
                #   setup and kept while that setup lives: keptForEach, kept.ts; see "The
                #   step". weaponTablesOf: every weapon as tuned, what each launcher fires,
                #   and the switches, magazines, heats and handlings of those that have one;
                #   tunedWeaponOf, tunedWeaponsOf, projectilesOf, what each launcher fires as
                #   tuned now; blasts, the blast of every weapon that has one, by its id, and blastOf,
                #   which reads it; switchesOf, her weapons' switches as tuned now;
                #   fighterTablesOf: each type of drone as the rules take it, and what each
                #   type of enemy fires, an EnemyFire, its bolts' speed, lifetime and
                #   damage; enemyFireOf),
                #   readouts.ts (what the engine and the HUD read off a game between steps,
                #   and no step asks: chargeOf, aimAreaOf; aimTurnOf, spreadOf and
                #   aimSpeedOf, what the weapon in her hand's handling and aim mean for the
                #   view, the crosshair and the mouse; scopeOf, the scope she may look
                #   through, none in a switch or while down; crosshairPoint, what the
                #   crosshair is on, for the view to keep under it; herMagazines,
                #   reloadingInHand, thrownAway (the grenade or the charge out of her hand,
                #   the next not in it yet), herPlanted (how many she has planted, of her cap), herHeats, launcherWait),
                #   parts/ (the parts of the step, each a pure function stepMatch calls in
                #   its order: scene.ts, what they share: StepScene, read by all and changed
                #   by none, and StepLog, the step's events and noises in the order they
                #   happened, each with whose it is and where: sounded, knocked; GunHit,
                #   FiredBackblast, rocketTargets,
                #   moversOf; weapon.ts, stepArming, part 1: the weapon picked and the
                #   switch to it, and stepHerWeapon, part 4: her weapons' lifecycle and the
                #   one in her hand fired; throw.ts, stepHerThrow, the grenade she throws by hand
                #   and its arc, called by part 4; planted.ts, moveHerCharges and
                #   setOffCharges, the charges planted and F, and stepHerPlanting, the one in
                #   her hand, all in part 4; her.ts, steer and stepHer, a player's own part (1,
                #   3 and 4), once for each of her inputs;
                #   aim.ts, where her shot goes: aimShot,
                #   sightedShot, rocketShot, coneNow; enemies.ts, stepFoes, part 2;
                #   drones.ts, stepSquad, part 5: her drones and what their interceptors
                #   stop; blasts.ts, stepBlasts, parts 6 and 7: the hits, the rockets and
                #   grenades, their bursts (explode: everything one burst does, whatever
                #   burst), the backblasts; laser.ts, stepLaser, part 9,
                #   and aimLaser; vitals.ts, stepBolts and stepSurvival, part 10: the bolts, her drones'
                #   repair, her health and respawn)
    inventory.ts # her weapons on their keys and the switch between them (phase 10): Carried
                #   (her loadout's weapons in key order: GameSetup.carried), WeaponKey,
                #   WEAPON_KEYS, onKey, inHand,
                #   carries; pick (a
                #   key pressed: armed at once), otherKey (the key Q takes up: the one she had
                #   before, phase 3 of the loadout), stepSwitch (what is in her hands going away,
                #   then the one picked coming up, in the step's seconds), switchPhaseOf
                #   (equipping, unequipping), settleSwitch (she went down); drawnSwitch and
                #   switchShare (what the view and the HUD draw of it, read never)
    slots.ts    # slots filled from a pool of items by id, knowing nothing of what they are
                #   (her weapons on her keys; a drone's bays later): SlotRules (min, max,
                #   distinct, ordered), slotProblems, and the edits a screen makes: putInSlot
                #   (one already in another slot changes places), removeFromSlot, swapSlots
                #   (the picker's; Q in a game moves no key)
    loadout.ts  # a loadout's rules (phase 2 of the loadout), for the screen and the server
                #   alike: findCharacter / characterOf (one by id), defaultCharacter (the first
                #   by order: who plays when none is picked), defaultLoadout (her file's,
                #   as hers), loadoutRulesOf (her caps as SlotRules: her weapons, and her drones'
                #   slots, the one place carries.drones is read), loadoutProblems (a loadout
                #   against her arsenal and caps, one beam at most, her drones filling her slots
                #   with types there are: LoadoutProblem, part, check, items, message;
                #   contentProblems checks her file's with it, as a pick), playedLoadout (a pick,
                #   or her character's own for one she may not play)
    physics.ts  # stepPlayer(state, { input, level, dt }) → next state; a jump, and one more in
                #   the air (risingOnAirJump); knock (a blast throws her)
    controls.ts # intent + camera + pointer → camera yaw, heading (to the pointer) and MoveInput
    orbit.ts    # third-person camera math: look, offset (no zoom: the distance is a setting)
    camera.ts   # the camera's settings (CameraSettings) and their rows (CAMERA_FIELDS), which
                #   the workbench's sliders and the content's schema are built from; orbitOf (the
                #   normal view), catchUp (how it follows), droneOpacity, cameraProblems
    keyboard.ts # keyboard state + pure transitions (keyDown, keyUp, readIntent;
                #   readWeaponKey: 1 to 4, the weapons of her loadout in order, once a press;
                #   readSwapKey: Q, her other weapon, the later of it and a key kept;
                #   readReloadKey: R; isRunning: Shift held, she runs)
    mouse.ts    # mouse aiming with a locked pointer: movement → turn and tilt (pointerMove, at
                #   the camera's mouseSpeed, between its tilts), the buttons; retuneMouse (new
                #   settings under a game), lookFrom (put it at a view); the left button is
                #   the trigger, the right the scope (held); tiltWithin (a tilt held between
                #   the camera's tilts); AimTuning (a weapon's aim speed) and aimingAt (the
                #   settings at that share of the mouse speed)
    cameraCollision.ts # keeps the camera in front of blocks and over the floor, and over her
                #   shoulder short of a block (clearShoulder); fades the character up close
    ray.ts      # ray vs box (slab test) and clear lines of sight, shared by camera collision,
                #   shooting, enemies and drones: the most called code of a step, its three
                #   axes spelled out (see "The step", "What a step costs")
    hitscan.ts  # the hitscan engine: castRay, the rules' one ray (the nearest of the blocks,
                #   the targets and the floor between near and far, and which target);
                #   HitscanTuning (range)
    shooting.ts # aim (aimPoint; weaponPoseFor and muzzleFor: her weapon pointed at a point,
                #   and its muzzle), projectiles in flight (stepFlight, flyShots, launch, sweepProjectile)
                #   and her gun firing (fireShot: handed a shot once her gun may fire, it
                #   fires it, flying or at once: fireHitscan, a Tracer kept to be drawn, in Shots);
                #   scanLine, the line a hitscan shot takes (its shot, and a charge's warning laser)
    tracerLook.ts # how a tracer is drawn (tracerStreak: the streak from the muzzle to the hit
                #   at an age; TRACER_LOOK)
    fire.ts     # how a weapon fires (FireTuning: mode, rate in shots a minute, burst): FIRE_MODES
                #   (single, automatic, burst, charge, continuous), pullTrigger (the firing
                #   engine: the trigger and the shots asked, as a mode reads them → whether it
                #   wants to fire, what stays asked), intervalOf (the seconds a rate leaves
                #   between two shots), fireSettingsOf
    magazine.ts # a weapon's magazine, the weapon's behaviour apart from what it fires
                #   (MagazineTuning: rounds, reload, and a file's reserve of spare rounds;
                #   Magazine: rounds, loading, spare): magazineOf (as tuned now), canRefill,
                #   loadMagazine (a reload going on, from the spare rounds if any), reloadShare,
                #   magazineSettingsOf (what the editor changes)
    heat.ts     # a beam's heat (HeatTuning: beam, cool; Heat: level, overheated): warm (a step
                #   on or off: up to overheated, down to cold), isOverheated
    throwLook.ts # how a throw by hand is seen (THROW_LOOK, drawing only): stepThrowPose (which
                #   moment of her throw's clip shows, wound up or swinging, and how much of it)
    heatLook.ts # how a heat is seen (HEAT_LOOK, drawing only): heatGlow (the muzzle glowing as
                #   it heats), smokeDue (a burst as it overheats, then as many puffs a second as
                #   it is hot), heatPuff (a puff growing, rising its own way, curling, fading)
    weaponState.ts # her weapons as they are now, a record each by id (WeaponState: cooldown,
                #   pending, magazine, heat, handling; GameState.weapons; setWeapon), and their
                #   lifecycle
                #   (WeaponPhase, read off a record and a WeaponContext by weaponPhase):
                #   update (every cooldown by countDown, every reload under way, every heat by
                #   the beam on through the last step), loaded, outOfRounds, canFire / fire, ask,
                #   canReload / reload, unequip, unequipAll (she went down), refill (she came
                #   back: full, cold and settled), recoil (a shot's kick, in the rules); a pick
                #   is inventory.ts's
    inFlight.ts # what a launcher fires, in flight, whatever moves it (the projectile engine's
                #   core): ProjectileInFlight (id, weapon, by, position, velocity: Rocket and
                #   Grenade extend it), InFlight (a kind's list and its next id), launchProjectile
                #   (made with an id), withoutProjectile (cut), Fate (flies on, bursts, gone) and
                #   endFlight (each ends once: its bursts, and the ids that ended)
    projectiles.ts # the projectile engine: what each launcher fires, as tuned
                #   (rocketDefinition, grenadeDefinition, projectileDefinitions →
                #   ProjectileDefinitions), and stepProjectiles (the rockets and the
                #   grenades sent into the physics engine's world, one step of it, then what
                #   each touched read: every burst for the step, and a dud's hits)
    rockets.ts  # a launcher's rockets (LauncherTuning, LAUNCHER_SETTINGS; RocketDefinition,
                #   made from it as tuned; RocketBallistics): fireRocket, rodOf, motorBurning,
                #   rocketImpulse (motor and drag), finsHold, sendRockets and settleRockets (the
                #   body motion: into the world, then burst at the nose, a dud before its fuze
                #   arms, or at their range; DudHit), motorBurns (a cut rocket's
                #   halves: duds, the motor's burning on a moment)
    rocketSight.ts # a sight that allows for the drop: predictFlight (a rocket flown as the
                #   world flies it), sightedTarget (the aim raised until it comes down on the
                #   point), flightTime and averageSpeed (how the rocketeers lead)
    backblast.ts # a launcher's backblast (BackblastTuning): backblastOf (its cone behind the
                #   tube), inBackblast, backblastHurts, backblastWounds (a blast on whoever is in
                #   it, never the shooter); the backblasts drawn (addBackblast, ageBackblasts)
    backblastLook.ts # how a backblast looks, from its id and age (backblastLook: a flash and
                #   puffs of fire, smoke and dust along its cone; BACKBLAST_LOOK)
    explosions.ts # what a blast does, whatever burst (see Explosions): BlastTuning, Burst,
                #   BlastFalloff (linear, quadratic), blastShare (all of it within the inner
                #   radius, then along the curve), blastShapeOf (what of it the editor tunes, for
                #   a file that shapes its blast), exposureOf (how much of someone it sees),
                #   blastWounds (hurt and thrown), blastShoves (an impulse over each thing's
                #   mass), blastSafe; the explosions drawn (addExplosion, ageExplosions)
    damage.ts   # the damage resolver (see Weapons): Damage (to whom, how many points, what
                #   kind, from where), resolveDamage (on the enemies and her, summed a call,
                #   taken off once), damageEnemies (the enemies' part, the laser's cut too)
    charge.ts   # a shot charged (ChargeTuning: duration, aim area, and its warning laser's
                #   look): stepCharge (a press begins it, held it fills, full it fires by itself
                #   once, let go of it is called off), chargeFilled; lockOn (the enemy in sight
                #   within its aim area round the crosshair its laser and shot go to; LOCK_HOLD);
                #   CHARGE_SETTINGS (what the editor tunes: chargeSettingsOf)
    salvo.ts    # a grenade launcher's salvo (SalvoTuning): stepSalvo (idle, charging, firing),
                #   rangeAt (how far it has charged), targetAhead (the circle's middle),
                #   impactPoints (a point in it for each grenade); Targeting, what is drawn of it
                #   and of a throw (a radius of 0: the arc alone), or of a plant (spot: its
                #   surface, and whether she may plant there)
    throw.ts    # a grenade thrown by hand (ThrowTuning: loft, cook): stepThrow (held, thrown,
                #   called off, or burst in her hand), lofted, throwVelocity, throwFrom (her
                #   hand, on her side of a wall), landingOf (the arc to its first touch),
                #   cookedShare; THROW_SETTINGS (what the editor tunes: throwSettingsOf)
    planted.ts  # charges planted by hand (PlantTuning): plantSpot (where one would go, and whether
                #   she reaches and sees it), stepPlanting (held, let go of, called off),
                #   PlantedCharge and what it is on, plantPhase (placing, attached, armed),
                #   movePlanted (each follows what it is on) and burstPlanted (each bursts once),
                #   leftPlanted (an enemy down takes those on it along), plantedBy (what counts
                #   against a cap), plantedBetween (for a frame); PLANT_SETTINGS
    shrapnel.ts # what a burst throws out besides its blast (ShrapnelTuning: count, damage,
                #   range): sphereRays (even over a sphere, turned by a roll), castShrapnel
                #   (each a castRay to the first thing it meets), shrapnelTracers (drawn)
    grenades.ts # a grenade launcher's grenades (GrenadeTuning; GrenadeDefinition, made from
                #   it as tuned): lobVelocity and lobShot (the arc that lands one on a point),
                #   arcAhead (that arc, to draw), flightAhead (any flight up to the first thing
                #   the ball touches), launchGrenade, flyGrenades (the body motion:
                #   into the physics engine's world, stepped there, burst as their detonation
                #   says, taken out once), burstsOn, grenadeMembership; GRENADE_SETTINGS (what
                #   of them the editor tunes: grenadeSettingsOf)
    explosionLook.ts # how a blast looks, from its id and age (blastLook: flash, flames,
                #   sparks, smoke, shockwave, light; BLAST_LOOK), groundBelow, facingAt (which
                #   way it opens: away from the floor or a wall it went off against)
    trail.ts    # a smoke trail, a grenade's (TRAIL) or a rocket's motor's (ROCKET_TRAIL,
                #   TrailStyle): dropsAlong (a puff every so far), trails (a grenade only flying
                #   fast), trailPuff (a puff as it ages, and as its grenade goes)
    shake.ts    # the camera shaken by a blast, on real time: feltAt, jolt, settle, shakeTurn
    scope.ts    # looking through a weapon's scope, only seen (ScopeTuning: zoom, time; SCOPE):
                #   scopeShare (how far up, on real time), raisedAt and lensAt (the camera's
                #   move and the lens shown, as it comes up), zoomAt, zoomedFieldOfView,
                #   lensFieldOfView, scopedAimSpeed (the mouse slowed by the zoom), sightPlace
                #   (the camera from her shoulder to her eye), sightPivot, turnToward and
                #   moveProgress (what the crosshair is on kept under it through the move)
    look.ts     # the look of the picture, only seen (Look: curve, exposure, environment, sky,
                #   sun, bounce (the share kept of a grid of light probes' light), and the high
                #   tier's six: bloom, bloomRadius, bloomThreshold, occlusion, contrast,
                #   saturation; TONE_CURVES; LOOK_FIELDS, the editor's sliders; LOOK_BEFORE,
                #   the picture as it was before it had a curve; sameLook; LookDefinition,
                #   its file)
    quality.ts  # how much of the picture is drawn, a tier (QUALITY_TIERS: low, medium, high;
                #   Quality: its render scale, shadows and how they are drawn (SunShadows),
                #   the lights thrown at once (a LightBudget), its grid of light probes
                #   (probes: a ProbeGrid, or null for none), classicOnly and passes,
                #   QualityPasses; QUALITIES, each tier as shipped; SHADOWS_AS_EVER and
                #   LIGHTS_AS_EVER, what a game always had; lightingOf, what a renderer draws
                #   of them, and isLightingAsAsked): defaultQualityTier (low on
                #   a finger's device, medium elsewhere), parseQualityTier, pixelRatioOf (the
                #   device's ratio by the scale, capped at MAX_PIXEL_RATIO), RENDER_SCALE and
                #   parseRenderScale (an admin's), qualityOf (a tier at another scale),
                #   isShippedQuality
    lightPool.ts # which sources of light get one of the pool's lights each frame (LightKind:
                #   beam, flame, blast; LightBudget; LightSource): pickLights (of each kind the
                #   newest up to its share, then those that show least from the eye left out),
                #   shownFrom
    sunFit.ts   # the box the sun's shadows are drawn from, fitted to a level (SunBox, fitSun:
                #   turned so a side of the floor runs along the map, the smallest that holds
                #   the level's slab; sunTexel: what a pixel of the map covers)
    probes.ts   # a grid of light probes over a level, what lights the shade with what the
                #   level reflects (ProbeGrid: spacing and rise, a tier's; ProbeCounts;
                #   ProbeLayout; probeLayout: the box over the whole floor up to
                #   PROBE_HEADROOM over the tallest block, cut into the cells nearest the
                #   spacing; probeCount; probeBytes, what its light takes on the card;
                #   ProbesDrawn, what Game.probes says; BAKED_FROM and bakedAlike, whether a
                #   grid baked with one look holds the light of another, here and not in
                #   look.ts, which is on the first page)
    sky.ts      # the surroundings as light (SkyColours: horizon, zenith, ground): skyLight
                #   (the light from one height), skyPixels (a picture of it all round, which
                #   the engine makes its environment from)
    handling.ts # how her weapons handle (HandlingTuning; Handling: up, right, bloom, kept in a
                #   weapon's record): climb (a shot's kick, rolled), recover (back once it stops
                #   firing), coneOf and movingShare (the spread now), turnAim (the aim ray turned
                #   by the recoil), spreadShot (a shot rolled within the cone), aimTurnAt (the
                #   view's turn between two steps), spreadPixels (the cone on screen)
    recoil.ts   # a weapon's recoil, only seen (RecoilTuning): kickOf (the weapon back and its
                #   muzzle up, on game time), viewKickOf (the view up, on real time), kickedPose
    weapon.ts   # the weapon each character holds: where (HoldPlace; Hold, with the weapon's
                #   muzzle: weaponHold), how it is aimed and carried (aimWeapon, holdWeapon), and
                #   its muzzle (muzzleOf), where every shot leaves; HOLD_FIELDS, BULK_FIELDS and
                #   POINT_FIELDS (WEAPON_FIELDS), the rows the workbench's sliders and the
                #   definitions' schemas are built from; POINT_MARKS, the points' colours;
                #   reloadPose (a reload as it is drawn: the weapon let down, the hand back);
                #   stowPose (a switch as it is drawn: down at her side, WEAPON.stowed)
    arm.ts      # an arm as two bones: where the elbow goes for a hand to be somewhere (bendArm)
    laser.ts    # the laser: its beam, its stroke and the cuts waiting their turn (LaserWeapon), the beam
                #   (castBeam, sweepBeams), the cut a stroke of the beam across a solid makes
                #   (traceStroke), and which of the faces it makes the cut goes through
                #   (facesCut); ShownBeam, the beam to draw
    cuttables.ts # what the laser cuts, as a table of kinds (Cuttable: its things, being cut,
                #   a graze; the pieces always one, PIECE_KIND), the port (LaserPort), and the
                #   cutting whatever is cut: solidsOf, sweepLaser (in each thing's frame, a cut
                #   a step, the rest queued), makeCut
    bodies.ts   # the physics engine as the step sees it (see The physics engine): BodiesPort
                #   (push: an impulse; addRod and orient: a rocket), BallSpec, RodSpec, Mover
                #   (who a body can hit, placed each step), BodyState, Touch;
                #   PHYSICS (gravity, timestep, the edge); LAYERS and interactionGroups;
                #   levelSolids (the level as cuboids, LevelSolid: the level or the edge)
    fragments.ts # rigid bodies for the pieces of what was cut: stepFragments (in parts while a
                #   piece is fast; the step's knocks, Knock), bodiesAfterCut, addFragments
                #   (crumbs burn, lasting ones count against the limit and the triangles held,
                #   PIECE_BUDGET: the triangles and the cuts a step the rules allow);
                #   a piece's thrust;
                #   heftOf and shoveFragments (a blast pushes them, by their weight); how
                #   easily one turns, from its mesh (Inertia, invInertiaOf)
    vec3.ts     # vector and quaternion helpers on plain { x, y, z } data
    enemies.ts  # enemy types (EnemyKind, Roster, rollType), moods, perception, fighting, searching,
                #   hearing, being hurt (wounded, felled: the damage resolver's), throws
                #   (throwEnemies, offItsFeet: a blast's), respawning: stepEnemies
    tactics.ts  # the thinking behind a fight, as geometry: leadAim (aim ahead of a mover),
                #   pickSpot (where to shoot from), isHidden and pickShelter (where to get out
                #   of sight), pickBound and wayInShadow (the hidden place on the way somewhere,
                #   and how to come at it unseen), searchPoints (where to look for someone)
    navigation.ts # walkable grid + A* + path smoothing, for enemies finding their way
    drones.ts   # the player's drones: routes round the player, followers' spots over her
                #   (FOLLOW_SPOTS, FOLLOW), targeting, taking turns to fire, and two under her
                #   feet while she rises on a jump made in the air; each of a type, as the rules
                #   take it a DroneKind (DroneKinds, droneKindOf); the capabilities, each kind a
                #   pure function picked by an exhaustive switch (courseOf: orbit, follow;
                #   markOf: nearest, none; canLift: lift; canRepair, repairsOwner, squadRepair:
                #   repair), and the settings each reads (DRONE_SETTINGS_READ, settingsReadBy);
                #   what it fires its weapon (DroneWeapon, weaponOfKind; droneShotLifetime);
                #   stepDrones in passes (tasks, movement, targeting, firing at its weapon's
                #   rate); the squad's lanes a SquadPlan, DRONE_ROLES; a type's interceptors
                #   (DroneInterceptor: bullets, projectiles) and a drone's ammo (AmmoUse,
                #   DroneAmmo, FULL_AMMO), capabilityKinds
    intercept.ts # what her drones stop of what is fired at her: threatsOf (the enemies' bolts,
                #   rockets and grenades in flight), supplyOf, ammoLeft, rechargeAmmo,
                #   stepInterceptors (one a step an interceptor, the nearest her first, never
                #   twice), withoutStopped and bodiesStopped (what is stopped is gone),
                #   Interceptions (each stop kept INTERCEPT.shown to be drawn), outOfAmmo,
                #   squadAmmo (the HUD's count)
    droneKinds.ts # droneKindsOf: each type of drone as the rules take it (its capabilities,
                #   its settings as tuned, its weapon as tuned), for the step (which keeps
                #   what it makes: fighterTablesOf, step/tables.ts) and for the loadout
                #   screen's cards: a module of its own, so the screen does not bring the
                #   step into a player's first page
    seats.ts    # who plays a match, by seat: playerId (a player's id as a target and a
                #   shooter, -1 - seat: -1 for single-player's), isPlayer (any seat's, not an
                #   enemy's)
    vitals.ts   # the player's health, out of her character's (maxHealth): freshVitals, damage,
                #   regen and respawning (stepVitals), repair (what her drones give back, never
                #   past it, sinceHit left alone), retuneVitals (her health under a new max);
                #   VITALS: what is the same for everyone
    hud.ts      # initialHud (full at her character's health); folds health reports into what
                #   the HUD shows (and counts hits for the flash), retuneHealth (no hit);
                #   weaponHud (which weapon is in her hand, how far her launcher has reloaded,
                #   her magazines: magazineHud, her laser's heat: heatHud, how far a switch
                #   has gone), sameWeaponHud, SquadAmmo (what her drones' interceptors have left,
                #   by kind: NO_SQUAD_AMMO, sameSquadAmmo), and
                #   weaponSlots (a loadout's weapons on their keys: what each fires, a salvo,
                #   a charge of its own;
                #   the weapon bar's and the controls hint's)
    sound.ts    # hear(): how loud and on which side a sound is for the player; per-sound volumes;
                #   hum(): the laser's loop, louder and higher as the beam swings; sizzle(): its
                #   other loop, where it lands; clankLoudness, paceClatter: the pieces' knocks
    enemySounds.ts # the enemies' sounds the editor gives (on animations, now and then) and
                #   stepEnemySounds(): which of them play this step, and where
    hash.ts     # chance(): a number in [0, 1) from a few integers, for pure "random" rolls
    stableJson.ts # a definition as its file's text: keys in the file's order, numbers tidied,
                #   laid out as oxfmt lays it out (so a saved file passes `pnpm fmt:check`)
    fixtures.ts # TEST_TUNING: the numbers rule tests play with, frozen (see Testing)
    testLaserPort.ts # createBoxLaserPort({ boxes }): a LaserPort of boxes (an enemy's hit box,
                #   another kind's from boxes), for tests of the step and of the cuttables (no
                #   meshes, no WebGL), which records what it was asked (calls, added)
    budgets.ts  # BUDGETS: what the game's files may cost; overBudget() names what goes over;
                #   PIECE_DRAW_CALLS: the draw calls 40 pieces of cuts may take a frame
    videoMemory.ts # what a file costs on the graphics card, worked out from what was read
                #   of it: mapBytes (a map with its mipmaps), meshBytes, modelVideoBytes;
                #   pictureBytes and drawnIntoBytes (a picture's and a target's, for the count
                #   in the page); Held (what a game holds: maps, targets, meshes)
    gameModels.ts # gameModels: the files one game draws with (its character, its level's
                #   enemies, props and surfaces, her weapons), gameCosts and gameOverBudget:
                #   the heaviest game against BUDGETS.game
    assetChecks.ts # checkModel: what makes a model one the game can use (errors, warnings,
                #   notes), over what was read from its file (ModelInspection); CUTTING: how
                #   the laser takes each kind, so what an open mesh is (an error, a warning)
    quantization.ts # how a quantized skinned mesh is put back (Quantization, in its extras)
    stats.ts    # frame times for the admin's readout: recordFrame, frameTimes, GameStats (the
                #   loop's three parts, FrameParts, and the GPU's own time);
                #   meterLaser (the laser's port, its rays and cuts timed), RayCost; a frame as
                #   a benchmark is told of it (MeasuredFrame: which frame and step, what it
                #   drew, FrameCounts, its copies among them, the GPU's answers, GpuTime, and
                #   each view's time where they are timed, ViewTimes); shotsInFlight
    renderer.ts # which of three.js's renderers draws a game: RENDERERS (classic, webgpu,
                #   webgl2), DEFAULT_RENDERER, parseRenderer (the default for anything that is
                #   no choice), DrawnBy (the renderer and the API it draws through), ASKED_FOR,
                #   fellBack (what draws is not what was picked)
    kept.ts     # keptFor(make): make's last answer, given back while it is asked for the very
                #   same thing; for what a view works out from the setup, asked every frame.
                #   keptForEach(make): an answer for every key asked for, kept while the key
                #   lives (a WeakMap); for what the step works out from each game's setup
    tuning.ts   # what the editor can change (Tuning, DEFAULT_TUNING) and its slider table
    run.ts      # a game as the API keeps it (see Runs): tallyAfter (enemies down, deaths as she
                #   falls), PlayedGame, runResult, startsTooLate, clockTime
    contentVersion.ts # contentVersion(content, level): the hash a run's bests are kept by
    character.ts # the main character's tuning (health, speed, height, strides, turn, the beat
                #   of slow motion), characterTuningOf (the played one's, as tuned now: the step
                #   and the HUD read it); gaitOf(): walk, run, back up, stand or jump, and how
                #   fast to play it; the jump's timing;
                #   liftedAir(): how far through the jump she is shown while drones lift her;
                #   easeToward, and blendToward: a blend's weight, there once it is within
                #   SETTLED of it
    online/     # a match online, the rules the site and the game server share (`server/`):
                #   protocol.ts (every message, read with zod: readClientMessage,
                #   readServerMessage, encodeMessage, CLOSE_CODES), room.ts (a room's seats
                #   and its step, the whole match's: takeSeat, dropSeat, returnToSeat,
                #   leaveSeat, queueSeatInput, stepRoom, rosterOf, welcomeOf; TICK_RATE),
                #   roomSetup.ts (what its match is played on, for the server and the page:
                #   roomSetupOf, matchSetupOf), lookBack.ts (where the others were at the
                #   moment an input saw: remembered, stoodAt, heldSeen, lookBack), slide.ts
                #   (where a player is between two ticks, to draw and to judge by),
                #   playerInput.ts (an input as the step reads it, for the server and the
                #   page: gameInputOf, stillInput, withPresses, AIM_REACH), soundness.ts (isSound,
                #   allFinite), inputQueue.ts (a seat's inputs: its cushion, the drain,
                #   catching up after a stall), spawns.ts (where players are put: placesOf,
                #   isSeen, pickPlace),
                #   roomCodes.ts (freshRoomCode, isServerCharacter), versions.ts (the rules and
                #   content hashes a hello carries: rulesFiles, rulesHash, contentHash,
                #   isServerEntry), interpolation.ts (the site's alone: CLIENT_ONLY)
    onlineClient/ # the site's side of a match, outside online/ so the rules hash never covers
                #   it: inputs.ts (inputFor: the keys and angles a step sends, each angle
                #   wrapped to within a turn, sentAngle; NOTHING_PRESSED), session.ts (the
                #   connection's rules: afterClose, from a close and what came before it to a
                #   retry or an Ending; RECONNECT, retryDelay, ticketEnding, offersOf),
                #   roster.ts (rosterNews: who joined, dropped, came back or left; seatLabels),
                #   roomLink.ts (typedRoomCode, roomLink), meter.ts (metered, rateAt: a
                #   second's count and bytes, for the readout), herPart.ts (her
                #   whole part of the server's step, run here for one input: stepHers, sentHers,
                #   predictionSetupOf), prediction.ts (her own character, stepped so at once by
                #   each input and set right by each state: predictInput, takeState, fadeGap,
                #   drawnPlayer; PREDICTION; corrections by kind, the small ones drawn away
                #   slowly), shotsLeft.ts (the shots an input made leave, and how many a state
                #   set right: shotsLeft, shotsSetRight), playedAhead.ts (what her prediction
                #   played already, so the server's word of it is not played again: playAhead,
                #   tellPlayed), remoteFrame.ts (a frame of the server's match, from its states,
                #   the seats' loadouts and her predicted part: startRemoteMatch, remoteFrameOf),
                #   report.ts (what the page tells the server
                #   for its log: startReport, frameDrawn, inputSent, visibilityChanged,
                #   corrected, pongHeard, stateRead, socketOpened, reportOf; REPORT_EVERY,
                #   REPORT_FLOOR), lag.ts (a
                #   slow link, Node-safe: LAG_PROFILES, the weather of its rough patches,
                #   oneWay, releaseTime, stallEnd, seededRandom; the tests' and
                #   scripts/play-lag.mts's)
  engine/       # three.js + DOM, no React
    createGame.ts  # single-player's way in: a match of one in the engine below, stepped on the
                   #   page; what only it has put round it (the events played, the HUD told, the
                   #   scope, the sound, the lights, what frames cost) and the Game handle
    matchEngine.ts # createMatchEngine: what every match is played in, whoever steps it: the
                   #   stage, the keys and the mouse, the camera behind her, the copies, and the
                   #   loop (steps → frame → views synced → drawn), run over a MatchSource (pace,
                   #   passed, step, frame, draw)
    localSource.ts # createLocalSource: a match stepped on the page (single-player, the
                   #   workbench): the GameState and its GameSetup, a step (input → stepGame →
                   #   what it caused told), the physics engine fetched, pause, slow motion and
                   #   the setters that change a game going on; no WebGL, so tests run it
    remoteSource.ts # createRemoteSource: a match the server steps (online): her input sent each
                   #   step (onInput) and her whole part predicted from it (prediction.ts), drawn
                   #   and heard at once; the rest from the states through the interpolation
                   #   buffer (remoteFrame.ts), each event played once as its moment is drawn
                   #   (playedAhead.ts drops those of hers played already); what the server says
                   #   (welcome, state, roster), what the page is told (onFrame, onCorrection,
                   #   onMark),
                   #   PredictionStats; no WebGL, so tests run it against the server's own room
    nameTags.ts    # createNameTags: a name as text over each of the others' heads in
                   #   sight, online
    lightPool.ts   # createLightPool: the lights a game throws (a beam's, a flame's, a
                   #   blast's), as many PointLights as the tier has, made with the game and
                   #   dark until used; the views offer sources, light gives them out by
                   #   pickLights (lib/lightPool.ts) once a frame; lights, dispose
    probes.ts      # createProbes: three.js's LightProbeGridWebGL in the level's group from
                   #   the first frame, dark until baked; bake (at a share of the level's
                   #   light, each time asked, into the same target, then what the addon drew
                   #   into and with let go of), baked, targets (its 3D target, for the
                   #   census), dispose; litForBake (the scene as the probes see it: the level
                   #   alone, the lights thrown beside it dark, its own light, the
                   #   surroundings, the sky's colour and the fog's at the share); holdsProbes
                   #   (floats drawn into and read smoothly, and no more probes than the
                   #   largest picture is tall)
    copies.ts      # createCopies: one shape drawn many times in one draw (an InstancedMesh
                   #   of a fixed capacity, a place and a colour a copy, an opacity too where
                   #   they fade): add (what a view draws this frame; false once full), show
                   #   (once a frame: the fading ones sorted farthest first), count, dispose.
                   #   Nothing is held from one frame to the next, and it is never culled as a
                   #   whole
    crowd.ts       # createCrowd: the game's copies, one set a shape whoever draws with it,
                   #   made with the game beside the pool of lights and shared by every
                   #   player's views (copies: by name, made by the first to ask); show,
                   #   count (the copies the last frame drew), all, dispose; CROWD_NAME
    testCopies.ts  # drawnCopies: what a set of copies drew, read back from its buffers (a
                   #   copy's place, size, colour and opacity), for the views' tests
    viewMeter.ts   # createViewMeter: each view's time in a frame told apart by its name,
                   #   every player's views of a kind together (begin, end, take), for a
                   #   benchmark told to time them (CreateGameParams.timeViews): no other game
                   #   has one
    matchViews.ts  # createMatchViews: every view of a match, made in the scene, synced in the
                   #   order it is drawn and released together, each under the name of its
                   #   kind (what a meter times it by): each seat's own (seatViews.ts), and once
                   #   the rockets, grenades, charges and blasts the seats share, told apart by
                   #   seat and id; what she aims for the player whose page it is; each seat's
                   #   in a holder (SEAT), hidden while nobody is in it, and made again for a
                   #   player with another character or other weapons; MoreViews,
                   #   what a game with more than players in it draws between them
    seatViews.ts   # a seat's own views, from her game: createBodyViews (her, her guns' shots),
                   #   createSquadViews (her drones, their shots, her laser's beam), beamFrom,
                   #   createMuzzleViews (her weapon's heat, its warning laser)
    gameViews.ts   # createGameViews: a single-player game's: a match of one's, with the
                   #   enemies, their bolts and the pieces of what her laser cut; the player's,
                   #   the enemies', the rockets', the pieces' and the beam's by name (what the
                   #   loop and the laser ask more of than a frame)
    playerView.ts  # createPlayerView: a player's character placed between the last two steps, the
                   #   weapon she switches to taken up as the switch is drawn (drawnSwitch), the
                   #   camera placed behind her if it is her page, a hit's flash and her collapse;
                   #   root, muzzle, fire, wielding
    drawnCamera.ts # createDrawnCamera: the camera a frame is drawn from, the game's turned by
                   #   what is only seen: a blast's shake (jolt), her shot's kick (kick) and her
                   #   weapon's turn of her aim between two steps (aimed); turn
    hudReports.ts  # createHudReports: what the HUD is told of her weapons, her spread, her
                   #   charge, her aim area, her drones' interceptors and whether she looks
                   #   through a scope, read off the state a frame and said when it changes
                   #   (HudEvents: onWeapon, onSpread, onCharge, onAimArea, onInterceptors,
                   #   onScoped)
    scopeControl.ts # createScopeControl: her scope raised and put down a frame at a time: the
                   #   camera brought to her eye, what the crosshair was on kept under it, the
                   #   mouse slowed by the zoom; raise, aimSpeed, fieldOfView, through, drawn
    scope.ts       # createScopeView: a scope drawn while she looks through it (draw): the
                   #   scene again into a round lens at its zoom (a render target, the shadows
                   #   reused), then the eyepiece and the weapon's rear over the frame; under a
                   #   tone curve the lens is drawn as the canvas is (lensTarget: a target
                   #   marked as a display) and its picture decoded where it is shown; the
                   #   lens's shader is nodes (lensColour), and the scope's programs are made
                   #   with the game's first frame; dispose
    laserPort.ts   # createLaserPort: the laser's work on the meshes on screen (LaserPort): each
                   #   kind of thing it cuts a solid of the view that draws it, its rays met
                   #   with the meshes (createBeamMeet), a cut sliceSolid's, bursting the beam
    frameStats.ts  # createFrameStats: what frames cost, for the admin's readout and for a
                   #   benchmark: the last second of frames, the loop's three parts in each
                   #   (the rules, the views, the renderer) and the GPU's own time, the laser's
                   #   rays and cuts timed (metered), what the renderer counts (the draws into
                   #   the shadow map apart), the light and shadow it is drawn with, the
                   #   scene's particles and lights (sceneCounts) and the copies the game's
                   #   shared shapes drew, reported every STATS.every, and every frame as it
                   #   was measured (GameEvents.onFrame), its views one by one where a meter
                   #   times them; made only when asked for
    gpuTimer.ts    # createGpuTimer: the GPU's own time for a frame, where the browser has a
                   #   timer for it (EXT_disjoint_timer_query_webgl2): begin, end, take (the
                   #   answers come late, each naming its frame: a frame late at 60 a second,
                   #   a hundred and more with the display's cap off); null with none
    shadowDepth.ts # shadowDepthFor: a depth material of their own for shadow casters of one
                   #   kind (a model's skinned meshes, a prop's copies, the grenades' shells),
                   #   so the shadow pass looks no program up again between kinds
    createOnlineGame.ts # a match online: the match engine on the server's match
                   #   (remoteSource.ts), a match's views, the sound, the scope and the HUD's
                   #   reports, and name tags over the others (nameTags.ts); the OnlineGame
                   #   handle (welcome, state, roster, setLabels, setActive, play, bufferDepth, predictionStats, dispose)
    stage.ts       # createStage: what draws (a Drawer, made by the MakeDrawer it is given:
                   #   today's unless given, and whatever is given on a tier that is
                   #   classicOnly; the shadows and their map (lightingOf), the pixel ratio
                   #   and the passes its Quality says) and its canvas, the
                   #   scene with its sky, fog and the level (createWorld), drawn with the look
                   #   it is given (createPicture; setLook: another); the grid of light probes
                   #   where the game asks for one and its tier has one (createProbes), baked
                   #   once the level and its props are in, at the look's bounce, and again
                   #   REBAKE_AFTER a setLook that changed what it was baked from (bakedAlike);
                   #   lighting (what it is drawn with),
                   #   probes; loop (a frame at a time,
                   #   once the renderer can draw), drawnBy, onFailure (it did not start, or
                   #   lost its device); fit (the canvas and a
                   #   camera's aspect to the container, as it resizes); width and height (the
                   #   view's, as last measured: a frame reads no layout); dispose
    drawer.ts      # what draws a game, and what one of three.js's renderers does another way
                   #   than the other: Drawer (loop, drawnBy, surroundings, draw: a frame,
                   #   lensTarget, drawAgain, setLook, passes: the pipeline's by name or null,
                   #   compile, ahead, counts: with the draws into the shadow map apart,
                   #   countShadowDraws; gpuTimer, dispose), GameRenderer
                   #   (what both renderers have by the same names), MakeDrawer, and
                   #   classicDrawer: today's WebGLRenderer with its handler for node
                   #   materials (drawNodes), and with the pipeline where its tier has passes
                   #   and the browser can hold light (classicDrawerOf)
    pipeline.ts    # createPipeline: the high tier's frame on today's renderer, three.js's
                   #   EffectComposer: the world as light into a multisampled half-float
                   #   target, ambient occlusion where a tier has it (GTAOPass), the bloom
                   #   (UnrealBloomPass), then one pass of the game's own, nodes, which grades
                   #   and puts the light through the look's curve onto the canvas with the
                   #   world's depth, and the interface drawn over it (draw); the scope's
                   #   square as light (lensSquare, drawLens, develop); setLook, running (its
                   #   passes by name), dispose; its programs made at load; holdsLight
                   #   (whether a browser can draw into half floats)
    layers.ts      # what is interface, not world: INTERFACE_LAYER, seesInterface (a camera
                   #   that draws it), asInterface (objects put on it, their children too),
                   #   expectInterface (what joined a scene since last asked: FreshInterface)
    glow.ts        # how much brighter what glows is drawn where its light is spread: GLOW (a
                   #   beam, a drone's eye, a suit's lights), glowOf (1 with no bloom)
    suitLights.ts  # a suit's lights: lightSuit (the mask a model's file names as its emissive
                   #   map taken off the material, so the flashes keep the whole body, and lit
                   #   through the paint as a light map where a bloom is), isLit (a body drawn
                   #   with programs of its own for it), lightsOut (a cut body's pieces)
    nodeDrawer.ts  # nodeDrawer(backend): three.js's WebGPURenderer, on WebGPU or on its own
                   #   WebGL 2, as a Drawer; the only file that imports it, in a chunk of its
                   #   own (infra/loadDrawer.ts). It starts after it is made (init), tells of a
                   #   start that failed and of a device lost, times the GPU by three.js's
                   #   passes on WebGPU (createPassTimer), and gives what comes into a scene
                   #   hidden a stand-in (ahead)
    standIn.ts     # stand-ins, for the new renderer: holdLooks (a copy of a mesh drawn once,
                   #   out of sight, which holds what its materials are drawn with), isStandIn;
                   #   keepLooks (the same for a mesh in no scene, kept until let go of: what
                   #   today's renderer needs for a body with programs of its own)
    rendererKind.ts # drawsLight: which of the two renderers is drawing, as a hook or a build of
                   #   nodes is handed it (it imports nothing)
    look.ts        # the picture's look in three.js: SKY (the colours of the sky and the ground,
                   #   the background's and the fog's among them), createLights (the light from
                   #   the whole sky and the sun, which the game's world and the studio's
                   #   previews share), createPicture (set: a Look on a renderer, a scene and
                   #   those lights: the tone curve and exposure, the environment, made in code
                   #   from SKY once it is first asked for, and the lights' strengths; dispose);
                   #   the soft curve's shader, written into three.js's custom curve, and its
                   #   two numbers (SOFT), which the curve written as nodes reads too
    nodes.ts       # what is drawn as nodes (TSL) by either renderer: drawNodes (three.js's
                   #   handler on today's renderer, with the soft curve among its curves, a mesh
                   #   placed as a classic material places it, and a material of a mesh drawn
                   #   with several built as its only one), drawn (a colour put out as the
                   #   renderer being built for puts one out: on today's the curve, the colour
                   #   space, then the fog, mixed or only thinned; on the new one light,
                   #   fogged), displayOf (the curve and the colour space of what a renderer
                   #   is drawing into), softToneMapping (the soft curve as nodes)
    testNodes.ts   # for tests: what a node material reads, found by walking its nodes (walk,
                   #   nodesOf, held: a value by its name, reads, attributesRead, refersTo)
    fade.ts        # a body that fades, drawn as a solid until it does: letFade (a mesh's
                   #   materials: see-through for its first frame, so a fade's programs are made
                   #   as it comes in, then solid), showOpacity (a material at an opacity: solid
                   #   and in the opaque pass at 1, see-through below), holdFades (on the new
                   #   renderer: two stand-ins a mesh, one solid and one see-through, and its
                   #   shadow drawn as solid), keepFades (on today's: the same two for a
                   #   model whose programs are its own, a suit's lights lit, kept from its
                   #   load to the game's end)
    textures.ts    # sharpenTextures: anisotropic filtering (ANISOTROPY) on every texture of a
                   #   loaded model
    sharedMaps.ts  # shareMaps: a file's maps on the card once a game, however many copies of
                   #   it are parsed (a later copy's textures pointed at the first's pictures,
                   #   by the file's bytes)
    census.ts      # census: what a game holds on the card, counted from three.js's objects
                   #   (Game.held): pictures, meshes, what is drawn into (every layer of a 3D
                   #   target, as a grid of light probes' light); createTargetsKept (the
                   #   targets a drawer hands out), targetsOf (a pass's own)
    followCamera.ts # createFollowCamera: the camera behind a character, over her shoulder and
                   #   in front of blocks, turned by the mouse (place, aimRay, distance, lens,
                   #   setLens; setSight: moved to her eye as a scope comes up); what every
                   #   match is seen through
    frame.ts       # GameFrame (what a seat's views draw from: her part of the match's frame,
                   #   lib/matchFrame.ts, and the camera) and FrameView (sync, dispose);
                   #   MakeOverlay and OverlayParams: what a game lends something drawn over it
                   #   from outside (the studio's physics debug view and its benchmark's
                   #   other players, Game.setOverlay)
    world.ts       # createWorld: draws a level's floor and blocks, the plain blocks as one
                   #   mesh (blocksMesh: every box at its place, a colour a corner), a block
                   #   with a prop as its
                   #   model once loaded (its box until then), decor, and the scene's two
                   #   lights (lights: createLights, look.ts), the sun's shadow map as the tier
                   #   asks (castShadows: the box a game always had, or fitSun's); ready,
                   #   dispose (the shadow map too)
    props.ts       # propShape (a prop's model, its meshes merged), createPropMeshes
                   #   (one InstancedMesh a part for every box sharing it), loadPropShape
    surfaces.ts    # loadSurface (a surface's maps as three.js's own material, set to repeat),
                   #   dressedBlocks (the blocks of one surface in one mesh, each corner placed
                   #   on the maps by where it is in the world), dressedFloor, disposeSurface
    character.ts   # createCharacterView: the player's model (a .glb) and its walk/idle, or the
                   #   capsule stand-in, weapon in hand (wield: another one; every carried
                   #   weapon's model fetched as she is made); fitModel sizes and
                   #   places a loaded model; createAnimator plays its clips (on the player, or
                   #   on each enemy's cloneBody), a clip blended out mixed no more
                   #   (blendToward); setCharacterOpacity: a character faded (fade.ts), a
                   #   solid one drawn with what is solid
    weapon.ts      # createWeapon: a weapon drawn from boxes and a barrel (a WeaponDesign) as
                   #   one mesh, its parts hidden for the laser, or from its model (a
                   #   PropShape); createWeaponShapes: the weapons' models a
                   #   view draws, each loaded once; createMuzzleFlash
    throwClip.ts   # createThrowClip: a throw's clip laid over a body the mixer has posed, above
                   #   the hips, and below them as much as asked
    hold.ts        # createArmament: a character's weapon and its arms on it (findArms, the bones
                   #   bent each frame after the clips), its muzzle and its three points drawn,
                   #   its kick (fire(recoil)), its reload and a switch drawn; closeHands: the
                   #   fingers, closed at load
    pose.ts        # createPosedMesh: a skinned mesh as a plain one, in the pose it is drawn in
    dequantize.ts  # dequantize: a loaded model's mesh back in 32-bit metres, as before shrinking
    controls.ts    # what a game reads its player from (Controls: her keys and her mouse):
                   #   createControls, a person's, on the game's element; MakeControls, what
                   #   CreateGameParams.controls takes (a script's: the workbench's benchmark)
    input.ts       # createKeyboardInput: DOM key events → lib/keyboard
    mouseLook.ts   # createMouseLook: DOM pointer events → lib/mouse (look + trigger); a click
                   #   locks the pointer to the game (Pointer Lock), Escape lets go; setAimSpeed
                   #   (the weapon in her hand's share of the mouse speed); scoping (the right
                   #   button held)
    shots.ts       # createShotView: draws projectiles (a bar each) and impacts (a ball that
                   #   grows and fades), each a copy of the game's shapes: barsOf (every shot
                   #   and tracer of the game, one draw), flashesOf (every impact, one draw);
                   #   BAR_COPIES, IMPACT_COPIES
    tracers.ts     # createTracerView: her hitscan shots' tracers, a streak each from the muzzle
                   #   to the hit (lib/tracerLook.ts), a copy each of the game's bars; a burst's
                   #   shrapnel too
    rockets.ts     # createRocketView: rockets (closed solids, the laser cuts them: solid) turned
                   #   as the world turns them; while the motor burns, a flame, a light (one
                   #   of the game's pool) and its smoke (ROCKET_TRAIL), which lingers
    backblasts.ts  # createBackblastView: the backblasts behind the tubes, as backblastLook
                   #   says, in two layers of particles
    explosions.ts  # createExplosionView: a grenade's blast as blastLook says, in three layers
                   #   of particles and lights of the game's pool, a rocket's as a grenade's
    grenades.ts    # createGrenadeView: grenades where the physics engine's world has them,
                   #   between its last two steps, a light blinking quicker as the fuse runs out,
                   #   and their smoke trails; a launcher's grenades are copies of three
                   #   instanced meshes, four draw calls however many fly
    targeting.ts   # createTargetingView: the salvo's circle, flat on the floor and on the tops of
                   #   the blocks it reaches, and the arc to it, as dots; a throw's arc alone
    planted.ts     # createPlantedView: the charges planted, copies of a slab and a lamp that
                   #   blinks until it is armed; createPlantSpotView: where one would go, a ring
                   #   on the surface, green or red
    particles.ts   # createParticles: a layer of particles in one draw call (an instanced quad,
                   #   shaped in its shader), facing the camera or lying flat, added or mixed;
                   #   through the picture's tone curve when it has one, where what is added
                   #   is screened instead (SCREENED_GLOW: how much more of it is laid on); its
                   #   shader is nodes, one a kind of layer (shaderOf)
    beamMeet.ts    # createBeamMeet: where a ray meets the actual meshes (firstHit); contactOf,
                   #   the contact in the solid's frame
    laserBeam.ts   # createLaserBeam: the beam drawn (beamStyleOf: as its weapon's shot says),
                   #   its light where it lands one of the game's pool, and a cut's burst
                   #   (burst: sparks and a bright line along its edge)
    heatView.ts    # createHeatView: her weapon's heat at its muzzle (lib/heatLook.ts), the glow
                   #   and the smoke, two draw calls; only the weapon in her hand, not while down
    chargeLaser.ts # createChargeLaserView: a charging weapon's warning laser (GameState.charging),
                   #   from her muzzle as drawn to the step's end: core, glow, a pixel line, a
                   #   spot; brighter as it fills; made once, hidden while nothing charges
    meshRay.ts     # firstHit: where a ray first meets a mesh, as THREE.Raycaster says, in a plain
                   #   loop over its arrays
    geometrySlicer.ts # sliceGeometry: one BufferGeometry and a plane → two closed geometries,
                   #   and the faces it closed them with
    lumps.ts       # what a cut leaves, lump by lump: lumpsOf (triangles that hang together,
                   #   one again across a face not cut, measured to their second moments),
                   #   piecesOf (lumps that touch), gather
    physicsWorld.ts # loadPhysics (Rapier, loaded and started once a page), createPhysicsWorld:
                   #   a world a game on its level, the BodiesPort the step moves bodies by
                   #   (balls, rods with a hook that ignores their shooter, and the people they
                   #   can hit as kinematic boxes: place); its
                   #   colliders as Rapier draws them (debugLines) and its steps heard (watch)
    fragments.ts   # sliceSolid: cut what is on screen into its pieces, one mesh each (and the
                   #   outline of the faces cut, for the burst); createFragmentView draws them,
                   #   and makes their programs before the first cut (expect)
    scars.ts       # where a cut marked a piece: SCAR, a vertex's distance to a cut, the cut's
                   #   time and its face (addScar; markSplit spreads it over the surface)
    cutLook.ts     # createCutLook: one material for every cut face, one variant of each
                   #   surface with the rim, as node materials (a surface's kind as nodes with
                   #   its every map and number, the rim's nodes shared by surfaces of a kind);
                   #   CUT_LOOK, PLAIN_CUT, CutMarks
    meshChecks.ts  # what a mesh is, measured: openingOf, areaOf, lumpsOf, openEdgesOf,
                   #   zeroAreaTriangles, triangleCount (for the bench and the slicer's tests)
    testShapes.ts  # the slicer's test shapes: TEST_SOLIDS, legs (an arch), stemWithCap (F2),
                   #   sphereWithGap (F3), prismOn a STAR or a FOLD (F4), tee (a T, R2)
    cutBench.ts    # the cut bench (`pnpm bench:cuts`): runCutBench, runShapeChecks, crossCuts,
                   #   cutAgainAndAgain, loadBenchBody, and their lines; seeded (randomPlane).
                   #   The engine's measuring tool: the slicer's tests use it too
    cutBenchPage.ts # benchInPage: the bench on the soldier from the page's store (the Cuts tab)
    enemies.ts     # createEnemyView: enemies (their type's model, or robots), mood light,
                   #   wind-up flare, health bars
    drones.ts      # createDroneView: drones in their type's colours, with an eye and a band lit
                   #   by what they are doing (repairing her: repairsOwner, the rules' own),
                   #   each of the three a copy of the game's shapes while the drone is all
                   #   there (three draws for every drone of the game; DRONE_COPIES), its own
                   #   three meshes while it fades between the camera and her, a
                   #   beam from one repairing her to her chest, a jet under one that lifts
                   #   her, a zap from one to what it stopped (GameState.interceptions), and
                   #   dark lights on one out of ammo (outOfAmmo)
    sound.ts       # createSoundPlayer: loads the recordings, plays cues (by name, or any file
                   #   of the folder with playFile) and keeps loops going with Web Audio
  assets/
    sounds/        # the recordings (.wav, .mp3), with a README saying where each came from, and
                   #   the laser's sounds, the pieces' clank and a weapon's reload, made by
                   #   scripts/make-laser-sounds.mts
    characters/    # a folder a model (player/: Alice; moltar/: the soldier, the rocketeer and
                   #   Moltar; enemy-type-2/: the runner), from
                   #   Meshy.ai: model.glb (the rigged mesh, with or without clips) and
                   #   animations/<part>.glb (a clip a file, named for what it plays); README:
                   #   how to export
    props/         # a prop's model a file (<id>.glb), from `pnpm asset:add --kind prop`: wall.glb,
                   #   made from a photo (scripts/make-wall.mts); README
    surfaces/      # a surface's maps a file (<id>.glb), from `pnpm asset:add --kind surface`
                   #   (none yet); README: what a picture must be to tile
    weapons/       # a weapon's model a file (<id>.glb), from `pnpm asset:add --kind weapon`,
                   #   laid along its barrel: iron-reaper.glb, from Meshy.ai; README
    portraits/     # a character's portrait a file (<id>.webp, 512 × 768, his whole body, made by
                   #   the workbench's Portrait button): his card and showcase on the loadout
                   #   screen; not content, and not in the manifest: player.webp (Alice),
                   #   moltar.webp
    manifest.json  # every character, prop and weapon file: kind, bytes, triangles, texture, clips,
                   #   source, licence (written by `pnpm characters` and `pnpm asset:add`, never
                   #   by hand)
  infra/
    content.ts     # CONTENT: every file in content/, parsed (characters, enemies, props and
                   #   levels by a glob); DEFAULT_TUNING; CHARACTER_FILES and ENEMY_FILES (each
                   #   id's file name); GAME_LEVEL ('yard'), ARENA_LEVEL ('arena')
    loadEngine.ts  # loadEngine (the engine's import(), the one way to it of GameView and the
                   #   workbench's Arena and Camera tabs) and
                   #   preloadEngine (the same once the browser is idle, while a page that
                   #   opens a game shows something else first: the loadout screen)
    loadDrawer.ts  # loadDrawer(choice): what makes the renderer picked, or nothing for
                   #   today's; the one import() of three.js's new renderer, never run on a
                   #   tier that is classicOnly
    quality.storage.ts # the player's tier in this browser (QUALITY_STORAGE_KEY):
                   #   deviceQualityTier (the default here), readQualityTier (parsed, the
                   #   default when missing or invalid), storedQuality (the tier as shipped,
                   #   which a game made with none is drawn on), saveQualityTier,
                   #   subscribeQualityTier
    builtChunks.ts # the built site's chunks, read to see who is sent the new renderer:
                   #   newRendererProblems (the page asks for it, it comes with the engine),
                   #   newRendererChunks; no imports, scripts/check-build.mts runs it
    content.schema.ts # zod schemas for each definition, built from the slider table; readContent
    characterModels.ts # characterModel(name), enemyModelsOf(definitions): find each character's
                   #   model.glb and its animations/ by its folder (a glob, so none is fine)
    propModels.ts  # propModelsOf(props): each prop's assets/props/<model>.glb (a glob, so none
                   #   is fine); weaponModelsOf(weapons), each weapon's assets/weapons/<model>.glb;
                   #   modelFileSize, a character's, a prop's or a weapon's size from the manifest
    weaponModel.ts # layWeapon: a weapon's .glb laid in a weapon's frame (lib/weaponModel.ts),
                   #   before it is shrunk: Node only, for `pnpm asset:add --kind weapon`
    photoBox.ts    # readRaster (a photo, with sharp), photoBoxModel (lib/photoBox.ts's box as a
                   #   .glb): Node only, for scripts/make-wall.mts
    photoTile.ts   # photoTileModel (lib/photoTile.ts's square as a .glb, its maps set to
                   #   repeat): Node only, for scripts/make-surface.mts
    surfaces.ts    # DRESSING: every surface and every level's dress, read from content/surfaces/
                   #   and content/dress/; surfaceModelsOf, each surface's
                   #   assets/surfaces/<model>.glb
    surfaces.schema.ts # surfaceDefinitionSchema, levelDressSchema, readDressing
    levels.test.ts # every level file passes validateLevel; the yard as it was as code, and its
                   #   fights replayed with and without props
    soundFiles.ts  # SOUND_FILES: every recording in assets/sounds/ by file name (a glob)
    portraits.ts   # PORTRAITS: every assets/portraits/<id>.webp by its id (a glob, so none is
                   #   fine), which Home hands to the loadout screen's cards
    tuning.schema.ts # zod schema for a Tuning, for the content's characters and types of enemy;
                   #   parseSavedTuning
    look.schema.ts # zod schema for a Look and for its file (lookSchema, built from
                   #   LOOK_FIELDS as the tuning's is from its table; lookDefinitionSchema;
                   #   readLook); look.ts: LOOK_DEFINITION, content/look.json parsed, and
                   #   DEFAULT_LOOK, the look that ships
    runs.generated.ts # the API's runs module's types (pnpm api:types; never edited); runs.api.ts
                   #   (its client), runs.types.ts (Run, PersonalBest, FinishedRunAnswer,
                   #   BoardPlace, Leaderboard, LeaderboardEntry)
    runsRepository.ts # a player's runs: startRun, finishRun, finishRunOnClose (keepalive);
                   #   readLeaderboard (a level's board, as the player sees it)
    play.generated.ts # the API's play module's types (pnpm api:types; never edited); play.api.ts
                   #   (its client), play.types.ts (PlayTicket)
    playTickets.ts # requestPlayTicket: a ticket to join a room by its code or make one on a
                   #   level, and the game server to take it to
    playConnection.ts # createPlayConnection: a match's socket, from the ticket to its end: hello,
                   #   pings, every close code's rule (session.ts), reconnecting, leave on
                   #   pagehide; send gives back each input as the server reads it; NetStats
                   #   for the readout; the report every 5 s and at each change of visibility
                   #   (noteFrame, noteCorrection). Its browser parts (the socket, the
                   #   ticket, the clock, the page and its visibility) come in as
                   #   PlayConnectionDeps
    playVersions.ts # PLAY_VERSIONS: the rules and content hashes Vite writes into the bundle
    assetFacts.ts  # readAssetFacts: what each file in assets/ costs, read from disk (Node only:
                   #   the budgets' test and `pnpm assets`, never the bundle); inspectModel (what
                   #   is in a .glb, for the checks); the manifest (refreshManifest,
                   #   manifestProblems)
    assetShrink.ts # shrinkModel: prune, weld, quantize, WebP textures, a suit's lights made
                   #   a grey mask of LIGHTS.side px at most (Node only)
    assetIntake.ts # intakeDefinitions: what `pnpm asset:add` writes into content/ (pure)
    assetManifest.ts # MANIFEST: assets/manifest.json, parsed (assetManifest.schema.ts: its zod
                   #   schema, on its own so a script can import the types)
    assetStore.ts  # createAssetStore: each file fetched once, held while used, with progress
    testModel.ts   # testModel, testProp (with a map of lights when asked: TEST_LIGHT),
                   #   testWeapon (a rifle of boxes lying as Meshy's do; shippedTestWeapon, laid
                   #   and shrunk): small .glb files made by hand, for the asset tests
  hooks/        # React Query: gameKeys; useGameRuns + useRunOwner (each game's run: see Runs);
                #   useLeaderboard (the board, as the signed-in player sees it); useEmptying
                #   (whether a charge's mark went down: it eases only then); useQualityTier
                #   (the stored tier and its setter, for the Preferences page and the editor)
  components/   # React: GameView mounts the engine (and has places for the studio's tools:
                #   GameTools; plays the loadout it is given, her own by default, its HUD with
                #   it; draws with the look it is given, the project's by default; Change loadout on its exit screen and in its menu when the page gives
                #   onChangeLoadout); PlayerHud (HealthBar: her health out of her character's,
                #   Scoreboard, DamageFlash, and under them what it is given: InterceptorAmmo,
                #   what her drones' interceptors have left, a row a kind), WeaponBar (her
                #   weapons, the reload, a switch), Crosshair (its ticks open to the spread, dim
                #   during a switch, a red dot through a scope), AimAreaRing (a circle round it, as wide as the aim area
                #   of the weapon in her hand, its border filled as its charge is, dim during a
                #   switch), ChargeIndicator (a pie by it, filled as the charge is, for a
                #   weapon with a charge and no aim area) and MouseHint are HUD;
                #   ControlsList is the keys of the loadout played and what each does (Q, a
                #   salvo, a charge, a scope, the laser), shown by HelpMenu (the Help panel over a paused
                #   game: Resume, Back to menu) and by ControlsHint (the Arena's, on the game,
                #   with Click to play);
                #   GameToolbar is Help and the menu's button (after any tools); PauseMenu is the
                #   menu over a paused game (Resume, Help, Restart, Change loadout when given,
                #   Exit game); LoadingBar shows the models coming; LeaderboardPage is
                #   /leaderboard; online (see docs/online-matches.md): OnlinePage is /play,
                #   Lobby makes or joins a room, OnlineMatch runs one (OnlineMenu, NetReadout);
                #   GameMenu is PauseMenu's, HelpMenu's and OnlineMenu's card over the game (its
                #   title and description, what it shows, Resume first and focused, then their
                #   buttons)

src/modules/studio/             # the admin's tools, never in a player's page (see "The studio")
  lib/          # pure: contentDiff.ts (tunedContent: the definitions with the editor's tuning in
                #   them, each weapon as tunedDefinition writes it; contentChanges: those that differ
                #   from the project's; lookChanges: the look's file, when the editor's look
                #   is not the project's; dressChanges: each level's dress that differs),
                #   tuningDraft.ts
                #   (who wins between the editor's draft here and the admin's account's:
                #   settleDraft, DraftMark: synced, unsent, closing; markAnswered), editorWidth.ts
                #   (the editor sidebar's width limits: EDITOR_WIDTH, clampEditorWidth);
                #   the workbench's: assets.ts (assetRows: each manifest file and its checks; firstDownload;
                #   weaponModels, the weapon models there are),
                #   fit.ts (fitFields, fitValuesOf, fitDefinition: a definition to and from the
                #   Fit tab's form, its subject a character or a type of enemy by id; shownBy:
                #   which weapon a change is seen on), characterLabel.ts (a character as the
                #   studio names her: no name while there is one, her label from two, as
                #   Alice and Moltar are), arena.ts (arenaContent: a roster of one on a level;
                #   arenaLoadout(content, character, drones): the picked character's whole
                #   arsenal, on keys 1 to 4, and the drones it is given; arenaSquad: a type a
                #   slot of hers, her own loadout's), levelEditor.ts (the
                #   Level tab's edits: moveBlock, resizeBlock,
                #   addBlock, addPatrol…, snapped to SNAP; floorPointOf), dressEditor.ts (what
                #   a level wears, picked: WEARERS, wornBy, wear), glbPicture.ts (a .glb's
                #   colour map as its own bytes, for a swatch, with no three.js), camera.ts (the Camera
                #   tab: CAMERA_GROUPS, withCamera, shownView: where a change is seen from);
                #   portrait.ts (a portrait's framing, from his height: portraitView,
                #   PORTRAIT_SIDE); bench.ts (the combat benchmark: benchPlan, its five
                #   stages in steps; the scenes, benchLoadout; the canvases and lengths its
                #   tab offers; a run summed up: spreadOf, benchSummary, BENCH_BUDGET,
                #   drawnFingerprint; BenchResult, the file a run is saved as), benchBot.ts
                #   (who plays it: botStep, a pure function of the game's state; routeRound,
                #   her way round a level; botInput and botAim, a step's input with no
                #   camera, for the other players), benchSeats.ts (the eight players' places,
                #   benchSeats; guestSetup, a game of her own for each of the others);
                #   physicsDebug.ts (the physics debug view as segments: trackPaths,
                #   markContacts, grenadesAt, blastSegments, plantedSegments,
                #   debugSegments;
                #   DEBUG_INKS, COLLIDER_INKS); rendererText.ts (RENDERER_KEYS: each
                #   renderer's name and what it is, the pickers' options); qualityText.ts
                #   (QUALITY_KEYS: each tier's name and what it is, the same)
  infra/        # tuning.storage.ts (loadTuning / saveTuning / clearTuning: the editor's draft in
                #   localStorage, and its mark: loadDraftMark, keepSettled, see Saved tuning);
                #   workbench.generated.ts (the API's workbench module's types: pnpm api:types,
                #   never edited), workbench.api.ts (its client); tuningDraftRepository.ts
                #   (the admin's draft on their
                #   account: getTuningDraft, sendTuningDraft, PUT or DELETE for none,
                #   sendTuningDraftOnClose with keepalive); contentRoute.ts (CONTENT_ROUTE,
                #   /__content, dev only, what is sent to it; PORTRAIT_ROUTE under it;
                #   filesWithRoute); contentWrite.ts
                #   (contentWrites: what Save writes, and where; pure, the dev server's handler);
                #   portraitWrite.ts (portraitWrite: whether a portrait may be written, and
                #   where; pure, the dev server's handler); contentSave.ts (the editor's
                #   Export, exportChanges, and Save to project, saveChanges; the Portrait
                #   button's savePortrait; CHARACTER_FILES and ENEMY_FILES, in the game's content.ts, say
                #   which file each character and type of enemy is in); editorWidth.storage.ts (loadEditorWidth / saveEditorWidth:
                #   how wide the admin left it); look.storage.ts (loadLook / saveLook /
                #   clearLook: the editor's look in this browser, see Saved tuning);
                #   renderer.storage.ts (loadRenderer / saveRenderer: the renderer the admin is
                #   trying, in this browser); renderScale.storage.ts (loadRenderScale /
                #   saveRenderScale: the render scale the admin set over the tier's, in this
                #   browser, or none); the workbench's: fit.schema.ts (fitSchemaFor),
                #   arena.schema.ts (arenaSchema, the seed, the squad: a type a slot),
                #   bench.schema.ts (benchSchema: the Benchmark tab's form, its tier and
                #   render scale with it),
                #   level.schema.ts (the Level tab's
                #   forms: LEVEL_FIELDS, blockFormSchema, newLevelSchemaFor)
  engine/       # modelPreview.ts: createModelPreview (the model on its own, turning, for the
                #   editor), createFitPreview (the character as the game draws it, weapon in hand,
                #   moving and aiming at a target to drag, for the workbench's Fit tab, and
                #   his portrait, drawn by it), both lit and drawn as the game is (the
                #   game's lights and its look: this browser's draft of it, or the project's);
                #   physicsDebug.ts: createPhysicsDebug (a MakeOverlay: the debug view's lines);
                #   the benchmark's: benchControls.ts (createBenchControls: the bot at a game's
                #   controls, one answer a step), benchGuests.ts (createBenchGuests, a
                #   MakeOverlay: the seven other players of its eight-player scene, each a
                #   game of her own, drawn by the game's views with the game's own copies,
                #   throwing light from the game's pool only when told), benchRun.ts
                #   (startBenchRun: a
                #   run on the real game: waits until all is drawn, plays the plan a frame a
                #   step, records every frame, saves the canvas at the marks), benchTrace.ts
                #   (createMadeTrace: the programs and shaders, or pipelines and shader
                #   modules, the page made, counted where the browser is asked for them)
  hooks/        # React Query: studioKeys; useTuningDraftOwner (the admin whose account keeps the
                #   draft); useStartingTuning (read and settled as their game opens);
                #   useSaveTuningDraft (one send at a time); useTuningDraftSaver (debounced, and
                #   sent as the page closes); usePhysicsDebug (the debug view, loaded when on);
                #   usePortraitShot (the Fit tab's portrait: checked, then saved or downloaded);
                #   useStudioTranslation (the studio's own text, added as it loads; studioT,
                #   the same outside a component)
  locales/      # en.json, es.json, ru.json: the studio's own text (namespace `studio`), in its
                #   chunks only
  components/   # AdminGame (the admin's game as `/` shows it: their draft read, then
                #   EditableGame), EditableGame (GameView with the tools in their places, or
                #   the page's setup, the loadout screen, given the editor's tuning),
                #   EditorButton (in the game's toolbar); EditorSidebar + TuningPanel
                #   (+ ResizeHandle, its draggable edge, EnemySoundsPanel, EditorSection: a
                #   section's header and its reset, LookSection: the picture's look, with the
                #   switch that draws the game as it was, RendererSection: which of
                #   three.js's renderers draws the game, on which tier and at what render
                #   scale) are the editor,
                #   ModelPreview shows the model in it; ContentActions are its Export and Save to
                #   project, DraftStatus says how saving the draft on the admin's account goes;
                #   StatsReadout is what frames cost; PhysicsDebugButton (in the game's toolbar)
                #   and PhysicsDebugLegend (its colours); SettingSlider is one number from its row
                #   (the editor's and the workbench's); the workbench: WorkbenchPage (who may
                #   open it), Workbench (tabs, its own definitions, one store), AssetsTab,
                #   FitTab + FitPreview, CameraTab, LevelTab + LevelMap + LevelDress (the
                #   surface its floor and each kind of its blocks wear), ArenaTab, CutsTab,
                #   BenchTab (the combat benchmark: its settings, its game, its result)
```

The editor's Save to project has one piece outside `src/`: `config/vite/contentSave.ts`, a Vite
plugin for the dev server only (see Editor). The workbench's Portrait button saves through it too.

The new renderer's chunk has one too: `config/vite/threeNodeSources.ts`, a Vite plugin for the
site's client build only, which reads `three/webgpu` and `three/tsl` from three.js's source so
that `WebGPURenderer` can be split from the node materials every player's game is drawn with
(see [content.md](content.md)'s "Which renderer draws is a choice").

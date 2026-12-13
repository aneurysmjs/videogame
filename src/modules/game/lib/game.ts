import {
  type Armoury,
  type CarriedWeapon,
  carriedBy,
  type Content,
  type LevelDefinition,
  levelEnemies,
  levelOf,
  rosterOf,
  weaponOf,
} from '@/modules/game/lib/content';
import { applyControls, type ControlIntent, headingToward } from '@/modules/game/lib/controls';
import {
  type Cuttable,
  type CuttableSolid,
  type CutWorld,
  type CutWorldBefore,
  type LaserPort,
  solidsOf,
  sweepLaser,
} from '@/modules/game/lib/cuttables';
import {
  createDrones,
  DRONE,
  type Drone,
  type DroneOwner,
  droneShotLifetime,
  resizeDrones,
  stepDrones,
} from '@/modules/game/lib/drones';
import {
  boltLifetime,
  createEnemies,
  createEnemyWorld,
  ENEMY,
  type Enemy,
  type EnemyMode,
  enemyTargets,
  type EnemyType,
  type EnemyWorld,
  hitEnemies,
  newlyDown,
  type Noise,
  retuneEnemies,
  sliceEnemies,
  stepEnemies,
  type Target,
} from '@/modules/game/lib/enemies';
import { type EnemySoundTrack, stepEnemySounds } from '@/modules/game/lib/enemySounds';
import {
  type CutPiece,
  type Fragments,
  NO_FRAGMENTS,
  stepFragments,
} from '@/modules/game/lib/fragments';
import {
  beamEnd,
  beamSwing,
  castBeam,
  LASER_OFF,
  type LaserControl,
  type LaserWeapon,
  type ShownBeam,
  switchLaser,
} from '@/modules/game/lib/laser';
import type { Level, Vec3 } from '@/modules/game/lib/level';
import {
  createPlayerState,
  jumped,
  playerBox,
  type PlayerState,
  risingOnAirJump,
  stepPlayer,
} from '@/modules/game/lib/physics';
import {
  aimPoint,
  EMPTY_FLIGHT,
  type Flight,
  INITIAL_SHOOTING,
  launch,
  muzzleFor,
  type Shot,
  type ShootingState,
  stepFlight,
  stepShooting,
  type Trigger,
} from '@/modules/game/lib/shooting';
import {
  type Heard,
  hear,
  hearFrom,
  type HearParams,
  hum,
  type Listener,
  type LoopName,
  type LoopTone,
  type SoundCue,
} from '@/modules/game/lib/sound';
import type { Tuning } from '@/modules/game/lib/tuning';
import { UNTURNED, ZERO } from '@/modules/game/lib/vec3';
import { damage, FRESH_VITALS, isAlive, stepVitals, type Vitals } from '@/modules/game/lib/vitals';
import type { Hold, WeaponTuning } from '@/modules/game/lib/weapon';

/**
 * The game's step as one pure function: the state of a whole game, what a step reads, and what it
 * causes outside itself (events, which the engine plays).
 */

/** What a game is played on, and with: the step reads it and never changes it. */
export interface GameSetup {
  level: LevelDefinition;
  content: Content;
  /** Her weapon, as she carries it: where she holds it, its muzzle, its shots. */
  hers: CarriedWeapon;
  /** The enemies' world: the level, its walkable grid, the roster the tuning makes, the seed. */
  world: EnemyWorld;
  tuning: Tuning;
  /** How much the enemies do (`EnemyMode`). */
  mode: EnemyMode;
  /** Enemies' bolts land on the player and take nothing off. */
  untouchable: boolean;
}

export interface GameSetupParams {
  content: Content;
  /** The level's id, one of `content.levels`. */
  level: string;
  tuning: Tuning;
  /** What the enemies' types and their sounds' timing are rolled from. */
  seed: number;
  mode?: EnemyMode;
  untouchable?: boolean;
}

/** The types `level` spawns, and the weapons they carry: what its roster is built from. */
function armouryOf(content: Content, level: LevelDefinition): Armoury {
  return { enemies: levelEnemies(content.enemies, level), weapons: content.weapons };
}

/** The setup for a game of `content` on the level `level`, tuned as `tuning` says. */
export function gameSetup({
  content,
  level: id,
  tuning,
  seed,
  mode = 'fighting',
  untouchable = false,
}: GameSetupParams): GameSetup {
  const level = levelOf(content, id);

  return {
    level,
    content,
    hers: carriedBy(content.player, content.weapons),
    world: createEnemyWorld(level, rosterOf(armouryOf(content, level), tuning), seed),
    tuning,
    mode,
    untouchable,
  };
}

/** The setup with new tuning, and the roster it makes. */
export function retuneSetup(setup: GameSetup, tuning: Tuning): GameSetup {
  return {
    ...setup,
    tuning,
    world: { ...setup.world, roster: rosterOf(armouryOf(setup.content, setup.level), tuning) },
  };
}

/** What the last step began from, kept to draw between it and the step's end. */
export interface GameBefore {
  /** The player's feet. */
  player: Vec3;
  enemies: Enemy[];
  drones: Drone[];
  fragments: Fragments;
}

/** A whole game, as plain data: what the step changes. */
export interface GameState {
  player: PlayerState;
  /** Where the character points: at what the crosshair is on (`applyControls`). */
  heading: number;
  vitals: Vitals;
  /** Her weapon: its shots in flight and its cooldown. */
  shooting: ShootingState;
  /** What her weapon was fired at in the last step (a shot or the beam), or `null`. */
  aim: Vec3 | null;
  laser: LaserWeapon;
  /** The beam as the last step left it, for drawing: `null` while the laser is off. */
  beam: ShownBeam | null;
  enemies: Enemy[];
  /** Each type's bolts in flight, by type: every type in the content, spawning or not. */
  bolts: Record<EnemyType, Flight>;
  /** Where each enemy is in its sounds (`lib/enemySounds.ts`). */
  enemySounds: EnemySoundTrack[];
  drones: Drone[];
  droneShots: Flight;
  /** The pieces of what the laser has cut up. */
  fragments: Fragments;
  /** What the last step made that enemies can hear: the next one tells them. */
  noises: Noise[];
  /** How many enemies have gone down since the game started. */
  enemiesDown: number;
  /** As the last step began (and, after a respawn, as it ended): drawing goes from there. */
  before: GameBefore;
}

/** A game as it starts: everyone at their spawn, nothing in flight. */
export function createGameState({ level, content, world, tuning }: GameSetup): GameState {
  const player = createPlayerState(level.spawn);
  const enemies = createEnemies(world);
  const drones = createDrones(player.position, player.facing, tuning.drones);

  return {
    player,
    heading: player.facing,
    vitals: FRESH_VITALS,
    shooting: INITIAL_SHOOTING,
    aim: null,
    laser: LASER_OFF,
    beam: null,
    enemies,
    bolts: Object.fromEntries(content.enemies.map(({ id }) => [id, EMPTY_FLIGHT])),
    enemySounds: [],
    drones,
    droneShots: EMPTY_FLIGHT,
    fragments: NO_FRAGMENTS,
    noises: [],
    enemiesDown: 0,
    before: { player: { ...player.position }, enemies, drones, fragments: NO_FRAGMENTS },
  };
}

/** Who the drones fly round: the player, and whether she is up. */
export function droneOwnerOf({ player, vitals }: GameState): DroneOwner {
  return ownerOf(player, vitals);
}

export interface RetuneGameParams {
  from: Tuning;
  to: Tuning;
}

/**
 * The game going on under new tuning: enemies up keep how hurt they are against their type's new
 * health (`retuneEnemies`), and the drones are as many as it says.
 */
export function retuneGame(state: GameState, { from, to }: RetuneGameParams): GameState {
  return {
    ...state,
    enemies: retuneEnemies(state.enemies, from.enemies, to.enemies),
    drones: resizeDrones(state.drones, to.drones.count, droneOwnerOf(state)),
    before: {
      ...state.before,
      enemies: retuneEnemies(state.before.enemies, from.enemies, to.enemies),
    },
  };
}

/**
 * Every enemy back now at the start of its patrol, as the game started them. A respawn is not a
 * step: nobody started walking, so nothing is heard of it.
 */
export function respawnEnemies(state: GameState, world: EnemyWorld): GameState {
  const enemies = createEnemies(world);

  return { ...state, enemies, enemySounds: [], before: { ...state.before, enemies } };
}

/**
 * The ray from the camera through the crosshair: what the player aims at lies along it, past
 * `near` (where the camera is from her, so nothing between them is aimed at).
 */
export interface AimRay {
  origin: Vec3;
  /** A unit vector. */
  direction: Vec3;
  near: number;
}

/** What the player asks of one step. */
export interface GameInput {
  /** The keys: move, turn and jump (`readIntent`). */
  intent: ControlIntent;
  /** The camera's yaw, as the mouse has left it. */
  cameraYaw: number;
  /** The left button: her weapon. */
  trigger: Trigger;
  /** The laser's key and its button. */
  laser: LaserControl;
  aim: AimRay;
}

/** The enemies and pieces as the step began: where each was. */
export interface GameCutBefore extends CutWorldBefore {
  enemies: readonly Enemy[];
}

/** What the laser cuts in the game: the enemies and the pieces, now and as the step began. */
export interface GameCutWorld extends CutWorld {
  enemies: Enemy[];
  before: GameCutBefore;
}

/**
 * The enemies as a kind of thing the laser cuts: those up, each where the step has it and where
 * it was as the step began (one that has just come back did not walk there), turning as it is
 * drawn. Any cut downs it at once (`sliceEnemies`), whatever it took off.
 */
export const ENEMY_CUTTABLE: Cuttable<GameCutWorld> = {
  kind: 'enemy',
  things({ enemies, before }, dt) {
    return enemies
      .filter((enemy) => enemy.downFor === null)
      .map((enemy) => {
        const was = before.enemies.find((candidate) => candidate.id === enemy.id);
        const from = was && was.downFor === null ? was.position : enemy.position;
        const velocity: Vec3 = {
          x: (enemy.position.x - from.x) / dt,
          y: (enemy.position.y - from.y) / dt,
          z: (enemy.position.z - from.z) / dt,
        };

        return {
          id: enemy.id,
          now: { position: enemy.position, orientation: UNTURNED },
          was: { position: from, orientation: UNTURNED },
          motion: { velocity, spin: ZERO, cuts: [] },
          reach: ENEMY.height,
        };
      });
  },
  cut: (world, id) => ({ ...world, enemies: sliceEnemies(world.enemies, [id]).enemies }),
};

/** Everything the laser cuts in the game, besides the pieces (always cut). */
const GAME_CUTTABLES: readonly Cuttable<GameCutWorld>[] = [ENEMY_CUTTABLE];

/** What the step asks of the engine while it runs. */
export interface GamePorts<S, P extends CutPiece> {
  laser: LaserPort<S, P>;
}

/** A step: the game after it, what it caused, and the camera's yaw (the keys turn it too). */
export interface GameStep {
  state: GameState;
  events: GameEvent[];
  cameraYaw: number;
}

/** The player's id as a target for enemy bolts. */
const PLAYER_TARGET = 0;

/** What a weapon's shots do now: the tuning's, or the weapon's own without. */
function weaponTuningOf({ tuning, content }: GameSetup, id: string): WeaponTuning {
  return tuning.weapons[id] ?? weaponOf(content.weapons, id).tuning;
}

/** What the weapon a type of enemy carries does now. */
function boltOf(setup: GameSetup, type: EnemyType): WeaponTuning {
  return weaponTuningOf(setup, setup.content.enemies.find(({ id }) => id === type)?.weapon ?? '');
}

/**
 * The drones' owner: the player, as she stands and fares. Rising on a jump made in the air, she
 * is lifted: two of them are under her feet.
 */
function ownerOf(player: PlayerState, vitals: Vitals): DroneOwner {
  return {
    position: player.position,
    facing: player.facing,
    alive: isAlive(vitals),
    velocity: player.velocity,
    lifted: risingOnAirJump(player),
  };
}

/** How far apart two points are, as three.js measures it (the aim was measured so). */
function distanceBetween(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;

  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export interface AimShotParams {
  aim: AimRay;
  level: Level;
  /** Where the player stands now, and how she holds her weapon. */
  feet: Vec3;
  hold: Hold;
  targets: readonly Target[];
}

/**
 * The shot the crosshair asks for: the aim ray finds what it points at beyond the character, and the
 * shot flies from her muzzle to that point.
 */
function aimShot({ aim, level, feet, hold, targets }: AimShotParams): Shot {
  const target = aimPoint({
    origin: aim.origin,
    direction: aim.direction,
    level,
    minDistance: aim.near,
    targets,
  });

  return { origin: muzzleFor(feet, target, hold), target };
}

export interface AimLaserParams<S, P extends CutPiece> extends Omit<AimShotParams, 'targets'> {
  port: LaserPort<S, P>;
  solids: readonly CuttableSolid<S>[];
}

/**
 * The laser's aim: like a shot's, but at the very surface the crosshair is on (the meshes, not
 * their boxes), so the beam lands where the player points and the cut starts there.
 */
function aimLaser<S, P extends CutPiece>({
  aim,
  level,
  feet,
  hold,
  port,
  solids,
}: AimLaserParams<S, P>): Shot {
  const beyond = aimPoint({
    origin: aim.origin,
    direction: aim.direction,
    level,
    minDistance: aim.near,
  });
  const surface = port.meet({
    origin: aim.origin,
    direction: aim.direction,
    near: aim.near,
    far: distanceBetween(aim.origin, beyond),
    solids,
  });
  const target = surface?.point ?? beyond;

  return { origin: muzzleFor(feet, target, hold), target };
}

export interface StepGameParams<S, P extends CutPiece> {
  input: GameInput;
  /** Seconds: the fixed step (`STEP`). */
  dt: number;
  setup: GameSetup;
  ports: GamePorts<S, P>;
}

/**
 * One fixed step of the whole game, in this order (each part reads what the ones before it did):
 *
 * 1. the controls: the camera's yaw, her heading (to what the crosshair is on) and her move;
 * 2. the enemies (`stepEnemies`), hearing the last step's noises; their bolts are launched;
 * 3. the player (`stepPlayer`), against the blocks and the enemies where they now stand;
 * 4. her weapon (`stepShooting`);
 * 5. the drones: their shots in flight, then `stepDrones`, round her as part 3 left her (on a
 *    jump made in the air, two go under her feet in the step she makes it);
 * 6. hits (`hitEnemies`), the player's and the drones';
 * 7. the pieces of what was cut (`stepFragments`);
 * 8. the laser: switched, cast, swept, traced, and each cut made at once, so the rest of the
 *    step's beam meets the pieces;
 * 9. the enemies' bolts, her health (`stepVitals`), and her respawn;
 * 10. the enemies' own sounds (`stepEnemySounds`), now that who moved, fought and fell is settled.
 *
 * Returns the game after it, what it caused outside itself (sounds, muzzle flashes, the score,
 * health, a respawn) in the order it happened, and the camera's yaw. The laser's work on meshes
 * goes through `ports.laser`; everything else is plain data.
 */
export function stepGame<S, P extends CutPiece>(
  state: GameState,
  { input, dt, setup, ports }: StepGameParams<S, P>,
): GameStep {
  const { level, content, hers, world, tuning, mode, untouchable } = setup;
  const { laser: port } = ports;
  let { player, heading, vitals, shooting, laser, enemies, bolts, drones, droneShots, fragments } =
    state;
  let { enemiesDown } = state;
  let before: GameBefore = { player: player.position, enemies, drones, fragments };
  /** What this step causes outside itself, in order. */
  const happened: GameEvent[] = [];
  const heard = (cue: SoundCue | null) => {
    if (cue) {
      happened.push({ kind: 'sound', cue });
    }
  };

  // 1. ←/→ turn the camera like the mouse does, and she turns to what the crosshair is on (an
  // enemy where it stood, else a block or the floor), walking or standing. While down, you can
  // still look around, but not move or turn.
  const alive = isAlive(vitals);
  const { intent, aim: pointer } = input;
  const pointedAt = alive
    ? aimPoint({
        origin: pointer.origin,
        direction: pointer.direction,
        level,
        minDistance: pointer.near,
        targets: enemyTargets(enemies),
      })
    : null;
  const controlled = applyControls(
    alive ? intent : { forward: 0, strafe: 0, turn: intent.turn, jump: false },
    {
      aim: { cameraYaw: input.cameraYaw, heading },
      pointing: pointedAt && headingToward(player.position, pointedAt),
      dt,
    },
  );
  heading = controlled.heading;
  // Sounds are heard from where the player stands, left and right as the camera sees them.
  const listener: Listener = { position: player.position, yaw: controlled.cameraYaw };
  const ears: HearParams = { listener, sounds: content.sounds.named };

  // 2. Enemies move first and never into the player, so the player can treat them as solid.
  const thought = stepEnemies(enemies, {
    world,
    player: {
      position: player.position,
      alive,
      velocity: player.velocity,
      // The beam as the last step left it: the laser is cast further down this one.
      beam: laser.beam && { from: laser.beam.origin, to: beamEnd(laser.beam) },
    },
    dt,
    noises: state.noises,
    mode,
  });
  const noises: Noise[] = [];
  enemies = thought.enemies;
  for (const bolt of thought.shots) {
    bolts = {
      ...bolts,
      [bolt.type]: launch(bolts[bolt.type], bolt, boltOf(setup, bolt.type).speed).state,
    };
    heard(hear('enemyShot', bolt.origin, ears));
    happened.push({ kind: 'enemyFired', id: bolt.by });
  }

  // 3. The player, against the blocks and the enemies where they now stand.
  const targets = enemyTargets(enemies);
  const standing = player;
  player = stepPlayer(player, {
    input: controlled.move,
    level: { halfExtent: level.halfExtent, blocks: [...level.blocks, ...targets] },
    dt,
    speed: tuning.character.speed,
  });
  if (jumped(standing, player)) {
    heard(hear('jump', null, ears));
  }

  // 4. Her weapon.
  const trigger = alive ? input.trigger : { held: false, pressed: false };
  const wantsToFire = trigger.held || trigger.pressed || shooting.pending;
  const aimed = wantsToFire
    ? aimShot({ aim: input.aim, level, feet: player.position, hold: hers.hold, targets })
    : null;
  const shot = stepShooting(shooting, {
    trigger,
    shot: aimed,
    level,
    dt,
    weapon: weaponTuningOf(setup, hers.weapon.id),
    targets,
  });
  shooting = shot.state;
  // The weapon is on whatever the trigger is held on, between shots too.
  let aim = aimed?.target ?? null;
  if (shot.fired) {
    heard(hear('playerShot', null, ears));
    noises.push({ kind: 'gunfire', at: player.position });
    happened.push({ kind: 'playerFired' });
  }

  // 5. The drones keep up with the player and shoot whatever comes close. Their shots already
  // in flight move first, like the player's.
  const droneFlight = stepFlight(droneShots, {
    level,
    dt,
    targets,
    lifetime: droneShotLifetime(tuning.drones),
  });
  droneShots = droneFlight.state;
  const squad = stepDrones(drones, {
    owner: ownerOf(player, vitals),
    targets,
    level,
    dt,
    tuning: tuning.drones,
  });
  drones = squad.drones;
  for (const droneShot of squad.shots) {
    droneShots = launch(droneShots, droneShot, DRONE.shotSpeed).state;
    heard(hear('droneShot', droneShot.origin, ears));
  }

  // 6. What the player's and the drones' shots hit.
  const hit = hitEnemies(enemies, [...shot.hits, ...droneFlight.hits], player.position);
  for (const enemy of newlyDown(enemies, hit.enemies)) {
    heard(hear('enemyDown', enemy.position, ears));
    noises.push({ kind: 'cry', at: enemy.position });
  }
  enemies = hit.enemies;
  if (hit.downed > 0) {
    enemiesDown += hit.downed;
    happened.push({ kind: 'enemiesDown', total: enemiesDown });
  }

  // 7. The pieces of what has been cut up fall, tumble and settle.
  fragments = stepFragments(fragments, level, dt);

  // 8. The laser: on or off, where its beam goes, and what the beam cuts through this step.
  const switched = switchLaser(laser, input.laser, alive);
  const scene: GameCutWorld = { enemies, fragments, before };
  const solids =
    switched.firing || laser.stroke ? solidsOf(scene, { kinds: GAME_CUTTABLES, port, dt }) : [];
  const lasered = switched.firing
    ? aimLaser({ aim: input.aim, level, feet: player.position, hold: hers.hold, port, solids })
    : null;
  const beam = lasered && castBeam(lasered, level);
  if (lasered && beam) {
    aim = lasered.target;
  }
  // The beam is followed across what it meets, through the places in between where it swung or
  // what it meets moved, and each cut is made at once; one that is off (or points nowhere) lets
  // go of whatever it was cutting into.
  const swept = sweepLaser(scene, {
    port,
    kinds: GAME_CUTTABLES,
    solids,
    beam,
    from: laser.beam,
    stroke: laser.stroke,
    level,
    back: hers.hold.length,
    dt,
  });
  fragments = swept.world.fragments;
  for (const made of swept.cuts) {
    heard(hear('laserCut', made.at, ears));
  }

  // The laser is heard coming on and going off, and hums in between: higher and louder the
  // faster its beam swings.
  if (beam && !laser.beam) {
    heard(hear('laserOn', null, ears));
  } else if (!beam && laser.beam) {
    heard(hear('laserOff', null, ears));
  }
  happened.push({
    kind: 'loop',
    name: 'laserHum',
    tone: beam && hum(beamSwing(laser.beam, beam, dt)),
  });

  laser = { ...switched.weapon, beam, stroke: swept.stroke };
  const shownBeam: ShownBeam | null = beam && {
    origin: beam.origin,
    end: beamEnd(beam, swept.landed ?? beam.length),
    striking: swept.landed !== null || beam.blocked,
  };

  // An enemy cut is down at once (`ENEMY_CUTTABLE`): it cries out like one shot down.
  const cutDown = newlyDown(enemies, swept.world.enemies);
  for (const enemy of cutDown) {
    heard(hear('enemyDown', enemy.position, ears));
    noises.push({ kind: 'cry', at: enemy.position });
  }
  enemies = swept.world.enemies;
  if (cutDown.length > 0) {
    enemiesDown += cutDown.length;
    happened.push({ kind: 'enemiesDown', total: enemiesDown });
  }

  // 9. Enemy bolts fly, and hurt the player when they land.
  let struck = vitals;
  for (const { id: type } of content.enemies) {
    const flown = stepFlight(bolts[type], {
      level,
      dt,
      targets: alive ? [{ id: PLAYER_TARGET, ...playerBox(player.position) }] : [],
      lifetime: boltLifetime(boltOf(setup, type)),
    });
    bolts = { ...bolts, [type]: flown.state };
    // Untouchable, a bolt still lands on the player, and hurts nothing.
    struck = damage(struck, untouchable ? 0 : flown.hits.length, boltOf(setup, type).damage);
  }
  const ticked = stepVitals(struck, dt);
  vitals = ticked.vitals;
  if (alive && !isAlive(vitals)) {
    heard(hear('playerDown', null, ears));
  }

  if (ticked.respawned) {
    player = createPlayerState(level.spawn);
    heading = player.facing;
    // The drones come back with the player, rather than streak across the map to catch up.
    drones = createDrones(player.position, player.facing, tuning.drones);
    // Drawn where they are now, not swept there from where the step began.
    before = { ...before, player: player.position, drones };
    happened.push({ kind: 'respawned' });
  }

  // 10. The enemies' own sounds, now that this step has settled who moved, fought and fell.
  const sounded = stepEnemySounds(state.enemySounds, {
    before: before.enemies,
    after: enemies,
    tuning: tuning.enemies,
    sounds: tuning.enemySounds,
    seed: world.seed,
    dt,
  });
  for (const cue of sounded.cues) {
    const fileHeard = hearFrom(cue.volume, cue.at, listener);
    if (fileHeard) {
      happened.push({ kind: 'file', file: cue.file, heard: fileHeard });
    }
  }

  // Health is reported in whole points, when they change.
  const health = Math.ceil(vitals.health);
  if (health !== Math.ceil(state.vitals.health)) {
    happened.push({ kind: 'health', health });
  }

  return {
    state: {
      player,
      heading,
      vitals,
      shooting,
      aim,
      laser,
      beam: shownBeam,
      enemies,
      bolts,
      enemySounds: sounded.tracks,
      drones,
      droneShots,
      fragments,
      noises,
      enemiesDown,
      before,
    },
    events: happened,
    cameraYaw: controlled.cameraYaw,
  };
}

/** A named sound the step made, as the player hears it (`hear`). */
export interface SoundEvent {
  kind: 'sound';
  cue: SoundCue;
}

/** One of an enemy's own sounds: a recording, by its file name, as the player hears it. */
export interface FileSoundEvent {
  kind: 'file';
  file: string;
  heard: Heard;
}

/** A loop as it sounds this step, or `null` to stop it. Said every step, so nothing must stop it. */
export interface LoopEvent {
  kind: 'loop';
  name: LoopName;
  tone: LoopTone | null;
}

/** A shot left the player's weapon: its muzzle flashes. */
export interface PlayerFiredEvent {
  kind: 'playerFired';
}

/** Enemy `id` fired a bolt: its muzzle flashes. */
export interface EnemyFiredEvent {
  kind: 'enemyFired';
  id: number;
}

/** Enemies went down: `total` is how many have since the game started (the score). */
export interface EnemiesDownEvent {
  kind: 'enemiesDown';
  total: number;
}

/** The player's health changed, in whole points (0 = down). */
export interface HealthEvent {
  kind: 'health';
  health: number;
}

/** The player came back at the spawn: the camera cuts to her rather than gliding there. */
export interface RespawnedEvent {
  kind: 'respawned';
}

/** What a step caused outside itself, in the order it happened. */
export type GameEvent =
  | SoundEvent
  | FileSoundEvent
  | LoopEvent
  | PlayerFiredEvent
  | EnemyFiredEvent
  | EnemiesDownEvent
  | HealthEvent
  | RespawnedEvent;

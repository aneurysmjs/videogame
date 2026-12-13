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
  addFragments,
  bodiesAfterCut,
  burnFragment,
  type CutPiece,
  type CutSolid,
  fadeOf,
  lasting,
  type Fragment,
  type FragmentSpec,
  type Fragments,
  FRAGMENTS,
  NO_FRAGMENTS,
  removeFragment,
  stepFragments,
} from '@/modules/game/lib/fragments';
import {
  type Beam,
  type BeamContact,
  beamEnd,
  beamSwing,
  castBeam,
  type Cut,
  type CutTarget,
  LASER_OFF,
  type LaserControl,
  type LaserWeapon,
  type ShownBeam,
  sweepBeams,
  switchLaser,
  traceStroke,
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
import { add, type Quat, rotate, ZERO } from '@/modules/game/lib/vec3';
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

/**
 * Something the laser can cut: which it is to the game, and the solid the engine has on screen
 * (`S`), which the step only hands back to the engine.
 */
export interface SolidOf<S> {
  target: CutTarget;
  solid: S;
}

/** Where a ray first meets a solid's surface, in the world. */
export interface SolidHit<S> extends SolidOf<S> {
  distance: number;
  point: Vec3;
}

/** A ray to meet solids with: from `origin` along unit `direction`, from `near` to `far`. */
export interface SolidRay<S> {
  origin: Vec3;
  direction: Vec3;
  near: number;
  far: number;
  solids: readonly SolidOf<S>[];
}

/**
 * A solid cut up: where its frame was and how it was turned, and the pieces in that frame (`P`:
 * what the physics needs of each, `CutPiece`, and whatever the engine draws it with).
 */
export interface Sliced<P extends CutPiece> {
  position: Vec3;
  orientation: Quat;
  /**
   * Every lump the cut left: in front of the plane, on both sides, then behind it. Two at least,
   * and the crumbs among them (`CutPiece.crumb`), which burn away.
   */
  pieces: P[];
}

/**
 * The laser's work on meshes, which only the engine can do: what there is to cut, where a ray
 * meets it (the meshes, not their boxes), the cut itself, and drawing the pieces it leaves.
 * Everything else about the laser is the step's.
 */
export interface LaserPort<S, P extends CutPiece> {
  /** An enemy as something to cut, put where the step has it; `null` if it is not drawn yet. */
  enemySolid(enemy: Enemy): S | null;
  /** A piece as something to cut again, put where its body is; `null` if there is none. */
  pieceSolid(body: Fragment): S | null;
  /** Where `ray` first meets the surface of one of its solids, or `null`. */
  meet(ray: SolidRay<S>): SolidHit<S> | null;
  /** `hit` as the weapon follows it: in the solid's own frame (`BeamContact`). */
  contact(hit: SolidHit<S>, direction: Vec3): BeamContact;
  /**
   * `solid` cut along `cut`'s plane, as far as the beam went (`facesCut`), or `null` when that is
   * a graze. The solid is left as it was.
   */
  slice(solid: S, cut: Cut): Sliced<P> | null;
  /** Start drawing piece `id` as its body `at` is. What it is drawn with is the engine's from here on. */
  addPiece(id: number, piece: P, at: FragmentSpec): void;
}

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

/** Everything the laser can cut, each put where it is as of this step. */
function cuttable<S, P extends CutPiece>(
  port: LaserPort<S, P>,
  enemies: readonly Enemy[],
  fragments: Fragments,
): SolidOf<S>[] {
  const solids: SolidOf<S>[] = [];

  for (const enemy of enemies) {
    const solid = enemy.downFor === null ? port.enemySolid(enemy) : null;

    if (solid) {
      solids.push({ target: { kind: 'enemy', id: enemy.id }, solid });
    }
  }

  for (const body of fragments.bodies) {
    // A piece on its way out is no longer in the way.
    const solid = fadeOf(body) === 1 ? port.pieceSolid(body) : null;

    if (solid) {
      solids.push({ target: { kind: 'fragment', id: body.id }, solid });
    }
  }

  return solids;
}

export interface AimLaserParams<S, P extends CutPiece> extends Omit<AimShotParams, 'targets'> {
  port: LaserPort<S, P>;
  solids: readonly SolidOf<S>[];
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

export interface MeetBeamParams<S, P extends CutPiece> {
  port: LaserPort<S, P>;
  beam: Beam;
  solids: readonly SolidOf<S>[];
  /** How far behind the muzzle the ray starts: the weapon's length, inside the character. */
  back: number;
}

/**
 * Where a beam first meets something to cut. The ray starts behind the muzzle, inside the
 * character, so an enemy standing right against the muzzle is met from outside, not from
 * within. The distance given back is from the beam's own origin.
 */
function meetBeam<S, P extends CutPiece>({
  port,
  beam,
  solids,
  back,
}: MeetBeamParams<S, P>): SolidHit<S> | null {
  const hit = port.meet({
    origin: beamEnd(beam, -back),
    direction: beam.direction,
    near: 0,
    far: beam.length + back,
    solids,
  });

  return hit && { ...hit, distance: Math.max(0, hit.distance - back) };
}

/** What the laser can be cutting, as the step has it so far. */
export interface CutScene {
  enemies: readonly Enemy[];
  /** The enemies as the step began, to tell how far one walked in it. */
  before: readonly Enemy[];
  fragments: Fragments;
}

/** How fast the solid being cut is going, and the cuts it already carries. */
function motionOf(
  target: CutTarget,
  { enemies, before, fragments }: CutScene,
  dt: number,
): Pick<CutSolid, 'velocity' | 'spin' | 'cuts'> | null {
  if (target.kind === 'fragment') {
    const body = fragments.bodies.find((candidate) => candidate.id === target.id);

    return body ? { velocity: body.velocity, spin: body.spin, cuts: body.shape.cuts } : null;
  }

  const enemy = enemies.find((candidate) => candidate.id === target.id);
  const was = before.find((candidate) => candidate.id === target.id);

  if (!enemy) {
    return null;
  }

  // What it walked this step. One that has just come back did not walk there.
  const from = was && was.downFor === null ? was.position : enemy.position;
  const velocity: Vec3 = {
    x: (enemy.position.x - from.x) / dt,
    y: (enemy.position.y - from.y) / dt,
    z: (enemy.position.z - from.z) / dt,
  };
  return { velocity, spin: ZERO, cuts: [] };
}

/** A cut made: where, and the id of the enemy it cut down, if it was one. */
export interface CutMade {
  at: Vec3;
  enemy: number | null;
}

export interface MakeCutParams<S, P extends CutPiece> {
  port: LaserPort<S, P>;
  cut: Cut;
  /** What the beam can meet so far this step. */
  solids: readonly SolidOf<S>[];
  scene: CutScene;
  dt: number;
}

/** The pieces after a cut, what the rest of the step's beam can meet, and the cut, if made. */
export interface CutResult<S> {
  fragments: Fragments;
  solids: readonly SolidOf<S>[];
  made: CutMade | null;
}

/**
 * Make a cut: slice the solid's meshes along the plane, and put a body under each piece. The
 * solids come back up to date, so the rest of the step's beams meet the pieces, not what they
 * were cut from. `made` says where the cut was made and the id of the enemy cut down, if it was
 * one; `null` when nothing was cut.
 */
function makeCut<S, P extends CutPiece>({
  port,
  cut,
  solids,
  scene,
  dt,
}: MakeCutParams<S, P>): CutResult<S> {
  let { fragments } = scene;
  const index = solids.findIndex(
    ({ target }) => target.kind === cut.target.kind && target.id === cut.target.id,
  );
  const motion = motionOf(cut.target, scene, dt);

  if (index === -1 || !motion) {
    return { fragments, solids, made: null };
  }

  const others = solids.filter((_, each) => each !== index);
  const sliced = port.slice(solids[index].solid, cut);

  if (!sliced) {
    // Nothing to cut off. Scrap this small burns away, or it would shield what is behind it.
    const scrap =
      cut.target.kind === 'fragment' && fragments.bodies.find((body) => body.id === cut.target.id);

    if (scrap && scrap.shape.volume < FRAGMENTS.scrapVolume) {
      return { fragments: burnFragment(fragments, scrap.id), solids: others, made: null };
    }

    return { fragments, solids, made: null };
  }

  const specs = bodiesAfterCut(
    { position: sliced.position, orientation: sliced.orientation, ...motion },
    cut,
    sliced.pieces,
  );

  if (cut.target.kind === 'fragment') {
    fragments = removeFragment(fragments, cut.target.id);
  }

  const added = addFragments(fragments, specs);
  fragments = added.state;

  added.ids.forEach((id, piece) => {
    port.addPiece(id, sliced.pieces[piece], specs[piece]);
    const body = fragments.bodies.find((candidate) => candidate.id === id);
    // A piece already going (a crumb, or one past the limit) is cut no more.
    const solid = body && lasting(body) && port.pieceSolid(body);

    if (solid) {
      others.push({ target: { kind: 'fragment', id }, solid });
    }
  });

  return {
    fragments,
    solids: others,
    made: {
      at: add(sliced.position, rotate(sliced.orientation, cut.point)),
      enemy: cut.target.kind === 'enemy' ? cut.target.id : null,
    },
  };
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
  let solids: readonly SolidOf<S>[] =
    switched.firing || laser.stroke ? cuttable(port, enemies, fragments) : [];
  const lasered = switched.firing
    ? aimLaser({ aim: input.aim, level, feet: player.position, hold: hers.hold, port, solids })
    : null;
  const beam = lasered && castBeam(lasered, level);
  if (lasered && beam) {
    aim = lasered.target;
  }
  // A beam that swung is followed through the places in between; one that is off (or points
  // nowhere) lets go of whatever it was cutting into.
  const passes: (Beam | null)[] = beam ? sweepBeams({ from: laser.beam, to: beam, level }) : [null];
  const cutDown: number[] = [];
  let stroke = laser.stroke;
  let landed: SolidHit<S> | null = null;

  for (const pass of passes) {
    landed = pass && meetBeam({ port, beam: pass, solids, back: hers.hold.length });
    const traced = traceStroke(
      stroke,
      pass && landed && port.contact(landed, pass.direction),
      dt / passes.length,
    );
    stroke = traced.stroke;

    if (traced.cut) {
      const cutting = makeCut({
        port,
        cut: traced.cut,
        solids,
        scene: { enemies, before: before.enemies, fragments },
        dt,
      });
      fragments = cutting.fragments;
      solids = cutting.solids;
      const { made } = cutting;

      if (made) {
        heard(hear('laserCut', made.at, ears));
        if (made.enemy !== null) {
          cutDown.push(made.enemy);
        }
      }
    }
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

  laser = { ...switched.weapon, beam, stroke };
  const shownBeam: ShownBeam | null = beam && {
    origin: beam.origin,
    end: beamEnd(beam, landed?.distance),
    striking: landed !== null || beam.blocked,
  };

  const cutUp = sliceEnemies(enemies, cutDown);
  for (const enemy of newlyDown(enemies, cutUp.enemies)) {
    heard(hear('enemyDown', enemy.position, ears));
    noises.push({ kind: 'cry', at: enemy.position });
  }
  enemies = cutUp.enemies;
  if (cutUp.downed > 0) {
    enemiesDown += cutUp.downed;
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

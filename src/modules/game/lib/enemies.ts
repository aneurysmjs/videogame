import { backblastHurts, backblastOf, inBackblast } from '@/modules/game/lib/backblast';
import { blastSafe } from '@/modules/game/lib/explosions';
import { type FireTuning, intervalOf } from '@/modules/game/lib/fire';
import { spreadShot } from '@/modules/game/lib/handling';
import { chance } from '@/modules/game/lib/hash';
import type { Box, EnemySpawn, Level, Vec3 } from '@/modules/game/lib/level';
import {
  loadMagazine,
  type Magazine,
  magazineOf,
  type MagazineSettings,
} from '@/modules/game/lib/magazine';
import { createNavGrid, findPath, lineWalkable, type NavGrid } from '@/modules/game/lib/navigation';
import { overlaps, PLAYER_SIZE, playerBox } from '@/modules/game/lib/physics';
import { clearLine } from '@/modules/game/lib/ray';
import type { RocketBallistics } from '@/modules/game/lib/rockets';
import { averageSpeed } from '@/modules/game/lib/rocketSight';
import type { Shot } from '@/modules/game/lib/shooting';
import {
  type Ally,
  type Battlefield,
  distanceToLine,
  isHidden,
  leadAim,
  pickBound,
  pickShelter,
  pickSpot,
  searchPoints,
  spotHolds,
  wayInShadow,
} from '@/modules/game/lib/tactics';
import { length, sub, ZERO } from '@/modules/game/lib/vec3';
import { aimWeapon, type Hold, muzzleOf, type WeaponTuning } from '@/modules/game/lib/weapon';

/**
 * Enemies as plain data plus pure functions. No three.js: the engine steps them at the fixed
 * physics rate and draws what they hold.
 *
 * Each enemy is in one of three moods:
 * - **patrol**: walks its loop of points, stopping at each to look round. It notices the player
 *   only in front of it (a cone of view), within sight range, with nothing in between, or very
 *   close by. It hears shots fired nearby and a friend going down, and comes to look.
 * - **chase**: it knows where the player is. It picks a place to shoot from (`pickSpot`: a clear
 *   line of fire, at fighting distance, apart from the others and out of their way), goes there,
 *   and moves on after each burst, when it is hit, and when the place stops being any good. To a
 *   place far off it goes by the hidden places on its way (`pickBound`), out of sight where it
 *   can be. It fires after a visible wind-up: a burst of its weapon's rounds (`EnemyTuning.burst`,
 *   one after another at the weapon's rate), each at where the player will be when it gets there,
 *   give or take its spread, out of its weapon's magazine, which it reloads once it is empty.
 *   Between bursts it gets out of the player's sight if there is a wall to step behind
 *   (`pickShelter`), and comes back out to shoot. For a moment after losing sight it still knows
 *   where the player went, so it comes round a corner the right way.
 * - **search**: it lost the player (or was shot, or heard something). It checks where the player
 *   was last known to be, then where they were heading and the hiding places round about, looking
 *   left and right at each; after a while it gives up and patrols.
 *
 * They work together: whoever sees the player keeps those nearby informed, searchers split up
 * the places to check, nobody fires with a friend in the way, and they take turns to shoot (only
 * one winds up or fires at a time, with a short gap after each burst), so a crowd is a threat
 * without being a firing squad.
 */

export type EnemyMood = 'patrol' | 'chase' | 'search';

/**
 * A type of enemy, by its id. The types are content, not code: each is a definition in
 * `content/enemies/` (its look, its model, its numbers), and the rules know them only through the
 * roster they are given (`EnemyWorld.roster`). They all fight by the same rules. Which one an
 * enemy is gets rolled each time it (re)spawns (`rollType`).
 */
export type EnemyType = string;

/**
 * What the rules need of a type of enemy: its id, its tuning, where it holds its weapon (so where
 * its bolts leave from) and what that weapon's bolts do (how fast they fly, to aim ahead by).
 * Nothing of its look.
 */
export interface EnemyKind {
  id: EnemyType;
  tuning: EnemyTuning;
  hold: Hold;
  weapon: WeaponTuning;
  /**
   * How its weapon fires: the rounds of a burst leave at its `rate`, and its bursts come no
   * faster (its mode is a player's only).
   */
  fire: FireTuning;
  /**
   * Its weapon's magazine: the rounds it fires before it reloads, and the seconds that takes (it
   * reloads from nothing, as often as it must: a reserve is a player's). `null`: its weapon has
   * none, and it fires without one.
   */
  magazine: MagazineSettings | null;
  /**
   * Its weapon's rockets, when it is a launcher: then it fires from no further than their `range`
   * and no nearer than where they arm, never where an ally would be in the blast, and leads by how
   * long they take to get there (`lib/rocketSight.ts`). `null`: a gun.
   */
  rocket: RocketBallistics | null;
}

/** The types of enemy in a game, in order: the order types are rolled in, and the editor's. */
export type Roster = readonly EnemyKind[];

export interface Enemy {
  /** Its index in the level's `enemies`: stable for the whole game, across respawns. */
  id: number;
  /** What kind of enemy it is this time round: rolled at every (re)spawn. */
  type: EnemyType;
  /** How many times it has come back: with the game's seed and its id, what its type is rolled from. */
  lives: number;
  /** Feet, like the player's position. */
  position: Vec3;
  /**
   * How a blast threw it, in metres a second over the floor (its `y` is 0): it slides that way,
   * braking at `ENEMY.throwBrake`, and does nothing of its own until it stops (`offItsFeet`).
   * Up or down: a blast that fells it throws the body.
   */
  thrown: Vec3;
  /** Which way it looks, as a yaw (0 = +z), like the player's `facing`. */
  facing: number;
  /** Points of health it has left: it goes down at none (`lib/damage.ts`). */
  health: number;
  mood: EnemyMood;
  /** The patrol point it is walking to. */
  waypoint: number;
  /** Seconds left to stand at the patrol point it just reached. */
  wait: number;
  /** Where the player was last known to be (seen, shot from or heard), chasing or searching. */
  lastSeen: Vec3 | null;
  /** How the player was moving then (their velocity), or `null` if nobody saw: where to look next. */
  lastMove: Vec3 | null;
  /**
   * Seconds since it last knew where the player is, while it is chasing: it saw them, or an ally
   * near by that does told it.
   */
  lost: number;
  /** Seconds left before a search gives up. */
  memory: number;
  /** The way to where it is going: the next point first. */
  path: readonly Vec3[];
  /** Where `path` leads, and seconds until it is worked out again. */
  pathGoal: Vec3 | null;
  repath: number;
  /**
   * Fighting: the place it means to shoot from (`null` until it has picked one, or when nowhere
   * has a line of fire), seconds until it thinks about that again, seconds it has stood there,
   * and whether its next place must be somewhere else (it just fired, or was hit).
   */
  spot: Vec3 | null;
  rethink: number;
  held: number;
  shift: boolean;
  /**
   * Fighting: the place out of the player's sight it is making for or standing at, or `null`.
   * It waits there until it can shoot again; while the place it will shoot from is still far
   * off, it is the hidden place on its way there, chosen again each time it thinks.
   */
  shelter: Vec3 | null;
  /**
   * Searching: the places still to check, the one it is going to first (`null` until it has
   * worked them out), how many it has checked, seconds it has been looking round at this one,
   * and the way it was facing when it got there.
   */
  places: readonly Vec3[] | null;
  checked: number;
  looking: number;
  gaze: number;
  /** Seconds until it may start winding up its next shot. */
  cooldown: number;
  /** Seconds into winding up a shot, or `null` when not winding up. */
  windup: number | null;
  /** The burst it is firing (`Burst`), from its first round to its last. `null`: none. */
  burst: Burst | null;
  /**
   * Its weapon's magazine as it is now: the rounds left in it, and its reload. `null` while it is
   * full (as it (re)spawns, and once a reload ends), and for a weapon that has none.
   */
  magazine: Magazine | null;
  /** Seconds it has been able to shoot again and has not: whoever has waited longest is next. */
  waited: number;
  /** Bursts it has fired since it last spotted the player: its first ones fall short (`zeroIn`). */
  aimed: number;
  /** Seconds left of the flash that shows it was hit. */
  hurt: number;
  /** Seconds since it went down, or `null` while it is up. */
  downFor: number | null;
  /**
   * A laser cut it down: its pieces lie where it stood (`lib/fragments.ts`), so there is no body
   * left to draw until it comes back.
   */
  sliced: boolean;
  /** Seconds since it (re)appeared, so the engine can pop it in. */
  age: number;
}

/** A burst an enemy is firing: what is left of it once its first round has gone. */
export interface Burst {
  /** Rounds still to fire. */
  left: number;
  /** Seconds until the next. */
  wait: number;
}

/** An enemy that can be hit, as a box with its id, for the shooting to sweep against. */
export interface Target extends Box {
  id: number;
}

/** What enemies know of the player each step. */
export interface PlayerView {
  /** Feet. */
  position: Vec3;
  /** Whether the player is up. Enemies forget a player who is down. */
  alive: boolean;
  /** How the player is moving, for aiming ahead of them. Standing still when left out. */
  velocity?: Vec3;
  /**
   * The player's laser while its beam is on, or the warning laser of a weapon she charges (her
   * PTR41: `GameState.charging`), from the muzzle to where it ends. A beam cuts whatever it sweeps
   * across, and a warning laser says where a shot is about to go, so those fighting get out of the
   * way of either.
   */
  beam?: { from: Vec3; to: Vec3 } | null;
}

/**
 * Something enemies can hear: `gunfire` is the player shooting (it says where the player is),
 * a `cry` is one of them going down (it only says where something happened).
 */
export interface Noise {
  kind: 'gunfire' | 'cry';
  at: Vec3;
}

/**
 * A round an enemy fires, one of its burst: a bolt, or a launcher's rocket. With it, the kind of
 * enemy that fired it (its speed and damage are its weapon's, the damage by its type's share) and
 * which one it was (its weapon is the one that flashes).
 */
export interface EnemyShot extends Shot {
  type: EnemyType;
  by: number;
}

/**
 * Where enemies live: the level (blocks, patrols), the walkable grid for finding their way, and
 * the types of enemy (`roster`), each with its tuning. Swap `roster` for a retuned one and the
 * next step goes by it. `seed` is where the types they spawn as are rolled from: one game always
 * rolls the same, and another seed gives another line-up.
 */
export interface EnemyWorld {
  level: Level;
  grid: NavGrid;
  roster: Roster;
  seed: number;
}

/** What one enemy goes by: the world, with its own type's tuning. */
interface OwnWorld {
  level: Level;
  grid: NavGrid;
  tuning: EnemyTuning;
}

/** Each type's tuning, by its id: what the editor changes (`Tuning.enemies`). */
export type EnemyTunings = Record<EnemyType, EnemyTuning>;

/** What the editor can change about a type of enemy while the game runs. */
export interface EnemyTuning {
  /**
   * How often this type spawns, against the other types' shares: with 1 and 1, half of them; 0,
   * never. With every type at 0, they all spawn as the first type.
   */
  share: number;
  /**
   * Points of health one has as it (re)spawns: what it takes to bring it down. Each shot takes its
   * weapon's damage off it, a blast its own (`lib/damage.ts`).
   */
  health: number;
  /** Seconds down before it comes back at the start of its patrol. */
  respawnDelay: number;
  patrolSpeed: number;
  /** Running to fight. Under the player's 6, so you can always get away. */
  chaseSpeed: number;
  strafeSpeed: number;
  /** How far it can see. */
  sightRange: number;
  /** Seconds between one enemy's bursts, plus a little per enemy so they don't fire in step. */
  fireInterval: number;
  /** Seconds of wind-up (its eye flares) before its burst begins: the warning. */
  windup: number;
  /** After one of this type fires, seconds before any other may start winding up: they take turns. */
  volleyGap: number;
  /**
   * How far ahead of a moving player it aims: 1 puts the bolt where a player who keeps going
   * will be, 0 where they are now (anyone moving is then missed).
   */
  aimLead: number;
  /**
   * Rounds it fires each time it shoots, one after another at its weapon's rate: a burst. 1: a
   * single shot. Fewer when its magazine has fewer left. A launcher fires one rocket, whatever
   * this says.
   */
  burst: number;
  /**
   * Degrees: each of its shots goes within this far of where it aims (half the angle of a cone
   * round its aim, evenly over it). 0: dead on. A rocket never spreads.
   */
  spread: number;
  /**
   * The share of its weapon's damage each of its shots takes off the player: 1 is all of it. Its
   * rockets take all of theirs, whatever this says.
   */
  damageShare: number;
  /**
   * How their model is drawn and walks (`engine/enemies.ts`), as the character's is (see
   * `CharacterTuning`): its height (only the look: what can be hit stays `ENEMY`'s box), the
   * speed from which it runs, the ground one loop of the walk and of the run covers, and degrees
   * it is turned about its feet.
   */
  height: number;
  runFrom: number;
  stride: number;
  runStride: number;
  turn: number;
}

export const ENEMY = {
  width: 0.9,
  height: 1.5,
  /** Seconds it stands at each patrol point, and how far it turns to look either way (radians). */
  pause: 1.6,
  glance: 0.9,
  hurtFlash: 0.15,
  downDuration: 0.6,
  /**
   * Badly hurt: this much health left or less (about one shot's worth), it fights from further
   * off, unless it never had more.
   */
  badlyHurt: 25,

  /** How wide it can see: half the cone, in radians (about 57° either side). */
  fieldOfView: 1,
  /** Closer than this, it notices the player whichever way it faces. */
  hearingRange: 4,
  /**
   * Seconds after losing sight of the player that it still knows where they are: long enough to
   * come round a corner the right way. A player who moves further than `intuitionStep` in one
   * step is not followed (they came back at the spawn).
   */
  intuition: 2,
  intuitionStep: 1.5,
  /** Seconds a search lasts at most. */
  memory: 12,
  /** An enemy that sees the player tells those this close to it, and a friend's fall is heard from as far. */
  alertRange: 12,
  /** It hears the player's shots from this far. */
  earshot: 14,
  /** News of the player this close to what it already knows changes nothing. */
  stale: 3,

  /** It fights from between these distances, and likes this one best (hurt, the far end). */
  nearRange: 6,
  farRange: 12,
  idealRange: 10.5,
  /** Seconds between thinking about where to stand (plus a little per enemy). */
  rethink: 0.4,
  /** Seconds it stands in one place before moving on anyway (plus a little per enemy). */
  hold: 2.2,
  /** This close to where it is going, it is there. */
  arrive: 0.3,
  /** It runs to a place further off than this; to a nearer one it sidesteps, facing the player. */
  runBeyond: 4,
  /**
   * While it cannot shoot, or it is not its turn, it gets out of the player's sight when there
   * is somewhere to (`pickShelter`). It comes back out with `peek` seconds left before it can
   * shoot again, once it is next in line (no less than `reaction`, or it would duck away from a
   * player it has only just spotted). It never stays out of sight for longer than `hideFor`
   * without news of the player (an ally that sees them tells it): it would lose track. To a
   * hiding place further off than `dashBeyond` it turns and runs; to a nearer one it sidesteps.
   */
  peek: 0.8,
  hideFor: 1.2,
  dashBeyond: 1.5,
  /**
   * It is closing in while the place it will shoot from is further off than this (more than
   * the sidestep it takes after a bolt): it goes there by the hidden places on its way
   * (`pickBound`), out of the player's sight where it can be.
   */
  advanceBeyond: 6,
  /** A hit puts off its next shot by at least this long: time it spends getting out of the way. */
  flinch: 1.2,
  /**
   * The player's laser beam (or a charging weapon's warning laser) passing this close makes it do
   * the same, and give up a shot it was winding up: it goes behind something if it can, and
   * straight away from the beam if not.
   */
  beamRoom: 2.5,
  /**
   * Thrown by a blast, it slows down this much each second (m/s²) over the floor: off its feet,
   * as the player is, and brought down. From the middle of a blast (9 m/s, the launcher's
   * `knockback`) it slides about 1.6 m, for about a third of a second.
   */
  throwBrake: 25,
  /**
   * Searching: places it checks after the last known one, how close counts as having got to
   * one, seconds it looks round there and how far it turns either way (radians), and how fast
   * it goes from one to the next, as a share of its chase speed.
   */
  searchPlaces: 3,
  searchArrive: 1,
  /** Two searchers' places this close are the same place: only one of them goes. */
  samePlace: 2,
  lookTime: 1.4,
  lookSweep: 1.1,
  searchPace: 0.7,
  /** It only shoots this close. */
  attackRange: 20,
  /** Seconds between spotting the player and its first wind-up: time to react. */
  reaction: 0.8,
  /**
   * It zeroes in: the share of its aim ahead (`EnemyTuning.aimLead`) that its first bolts at a
   * player it has just spotted get, the first, then the second. From the third it is all of it.
   * So a moving player has a few seconds, and breaking out of sight buys them again.
   */
  zeroIn: [0.5, 0.8],
  /** How far a bolt that misses flies before it is gone: across most of the map. */
  boltReach: 54,
  /** Its eye, above its feet. Its weapon is held about as high (`EnemyKind.hold`). */
  eyeHeight: 1.2,
  /** Seconds between working out its path again while chasing or searching. */
  repathInterval: 0.5,
  /** It keeps at least this far from other enemies. */
  spacing: 1.8,
} as const;

/** Seconds a bolt flies before it is gone: as far as `boltReach`, however fast its weapon fires. */
export function boltLifetime(weapon: WeaponTuning): number {
  return ENEMY.boltReach / weapon.speed;
}

/**
 * Where enemies in `level` live: the walkable grid, with a little room to spare round their
 * bodies, the types of enemy (`roster`, at least one if the level has enemies), and the seed their
 * types are rolled from.
 */
export function createEnemyWorld(level: Level, roster: Roster, seed = 0): EnemyWorld {
  if (roster.length === 0 && level.enemies.length > 0) {
    throw new Error('Enemies need at least one type of enemy to spawn as: the roster is empty.');
  }

  return {
    level,
    grid: createNavGrid(level, { radius: ENEMY.width / 2 + 0.1, height: ENEMY.height }),
    roster,
    seed,
  };
}

/** The type of enemy `type` in `roster`. One that isn't there is a bug, and says so. */
export function kindOf(roster: Roster, type: EnemyType): EnemyKind {
  const kind = roster.find((each) => each.id === type);
  if (!kind) {
    throw new Error(
      `No type of enemy "${type}" in the roster (${roster.map((each) => each.id).join(', ')}).`,
    );
  }

  return kind;
}

/** Each type's share of the spawns, as a weight (`EnemyTuning.share`, never below 0). */
function sharesOf(roster: Roster): number[] {
  return roster.map((kind) => Math.max(0, kind.tuning.share));
}

export interface RollTypeParams {
  seed: number;
  id: number;
  lives: number;
}

/**
 * The type an enemy spawns as: drawn at random, weighted by each type's `share`, but from a
 * hash of the game's `seed`, its `id` and its `lives` rather than `Math.random`. So it differs
 * between enemies, between respawns and between games, and a test can still replay a game.
 */
export function rollType({ seed, id, lives }: RollTypeParams, roster: Roster): EnemyType {
  const shares = sharesOf(roster);
  const total = shares.reduce((sum, share) => sum + share, 0);

  if (total <= 0) {
    return roster[0].id;
  }

  const roll = chance([seed, id, lives]);
  let left = roll * total;

  for (const [index, kind] of roster.entries()) {
    left -= shares[index];
    if (left < 0) {
      return kind.id;
    }
  }

  // Rounding left a sliver past the last share: the last type that has one.
  return (roster.filter((_, index) => shares[index] > 0).at(-1) ?? roster[0]).id;
}

/** The box an enemy fills, standing with its feet at `position`. */
export function enemyBox(position: Vec3): Box {
  const half = ENEMY.width / 2;

  return {
    min: { x: position.x - half, y: position.y, z: position.z - half },
    max: { x: position.x + half, y: position.y + ENEMY.height, z: position.z + half },
  };
}

/** Whether it is up: not down, waiting to come back. */
export function isUp(enemy: Enemy): boolean {
  return enemy.downFor === null;
}

/**
 * Whether a blast has it off its feet: it slides where it was thrown, and does nothing of its own
 * (it neither walks nor turns, nor winds up a shot) until it has stopped.
 */
export function offItsFeet(enemy: Enemy): boolean {
  return enemy.thrown.x !== 0 || enemy.thrown.z !== 0;
}

function flatDistance(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

function yawToward(from: Vec3, to: Vec3, fallback: number): number {
  const dx = to.x - from.x;
  const dz = to.z - from.z;

  return Math.hypot(dx, dz) > 1e-6 ? Math.atan2(dx, dz) : fallback;
}

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

interface SpawnEnemyParams {
  id: number;
  lives: number;
}

/**
 * Enemy `id` (back for the `lives`th time) at the start of its patrol, as the type it rolls, at
 * that type's full health, facing the next point.
 */
function spawnEnemy(world: EnemyWorld, { id, lives }: SpawnEnemyParams): Enemy {
  const spawn: EnemySpawn = world.level.enemies[id];
  const start = spawn.patrol[0];
  const next = spawn.patrol[1 % spawn.patrol.length];
  const type = rollType({ seed: world.seed, id, lives }, world.roster);

  return {
    id,
    type,
    lives,
    position: { ...start },
    thrown: ZERO,
    facing: yawToward(start, next, 0),
    health: kindOf(world.roster, type).tuning.health,
    mood: 'patrol',
    waypoint: 1 % spawn.patrol.length,
    wait: 0,
    lastSeen: null,
    lastMove: null,
    lost: 0,
    memory: 0,
    path: [],
    pathGoal: null,
    repath: 0,
    spot: null,
    rethink: 0,
    held: 0,
    shift: false,
    shelter: null,
    places: null,
    checked: 0,
    looking: 0,
    gaze: 0,
    cooldown: 0,
    windup: null,
    burst: null,
    magazine: null,
    waited: 0,
    aimed: 0,
    hurt: 0,
    downFor: null,
    sliced: false,
    age: 0,
  };
}

/**
 * What share of the enemies spawn as each type, in percent, from every type's "How often": the
 * setting is a weight, this is what the weights come to. With every share at 0, they all spawn
 * as the first type (as `rollType` has it).
 */
export function spawnPercents(roster: Roster): Record<EnemyType, number> {
  const shares = sharesOf(roster);
  const total = shares.reduce((sum, share) => sum + share, 0);

  return Object.fromEntries(
    roster.map((kind, index) => [
      kind.id,
      total > 0 ? Math.round((shares[index] / total) * 100) : index === 0 ? 100 : 0,
    ]),
  );
}

/**
 * The types that can come up in a roll (`rollType`): those with a share, or the first when none
 * has one. What the game loads models for before any of them is drawn.
 */
export function spawningTypes(roster: Roster): EnemyType[] {
  const shares = sharesOf(roster);
  const some = roster.filter((_, index) => shares[index] > 0);

  return (some.length > 0 ? some : roster.slice(0, 1)).map(({ id }) => id);
}

/** The world's enemies as the game starts: one at the start of each patrol, its type rolled. */
export function createEnemies(world: EnemyWorld): Enemy[] {
  return world.level.enemies.map((_, id) => spawnEnemy(world, { id, lives: 0 }));
}

/**
 * Bring enemies in line with new tuning (`before` → `after`). Changing the health a type has
 * changes the health of those of that type already up by the same amount, so a fresh enemy stays
 * fresh and a hurt one stays hurt, but never leaves one under a point or over its new health.
 * Everything else in the tuning is read afresh each step and needs nothing here; a new `share`
 * shows at the next respawns.
 */
export function retuneEnemies(
  enemies: Enemy[],
  before: EnemyTunings,
  after: EnemyTunings,
): Enemy[] {
  const changeOf = (type: EnemyType) =>
    before[type] && after[type] ? after[type].health - before[type].health : 0;

  if (Object.keys(after).every((type) => changeOf(type) === 0)) {
    return enemies;
  }

  return enemies.map((enemy) => {
    const change = changeOf(enemy.type);
    const most = after[enemy.type]?.health ?? enemy.health;

    return isUp(enemy) && change !== 0
      ? { ...enemy, health: Math.max(1, Math.min(most, enemy.health + change)) }
      : enemy;
  });
}

/** The enemies that are up, as boxes to shoot at and to bump into. */
export function enemyTargets(enemies: readonly Enemy[]): Target[] {
  return enemies.filter(isUp).map((enemy) => ({ id: enemy.id, ...enemyBox(enemy.position) }));
}

function eyeOf(position: Vec3): Vec3 {
  return { x: position.x, y: position.y + ENEMY.eyeHeight, z: position.z };
}

/** Where enemies aim on the player: the middle of the chest. */
export function chestOf(position: Vec3): Vec3 {
  return { x: position.x, y: position.y + PLAYER_SIZE.height * 0.6, z: position.z };
}

export interface SeesPlayerParams {
  player: PlayerView;
  level: Level;
  sightRange: number;
}

/**
 * Whether the enemy notices the player now. Within sight range and in plain view, it sees the
 * player if it is already alert, or if the player is in front of it; it hears a player who is
 * very close, whichever way it faces.
 */
export function seesPlayer(enemy: Enemy, { player, level, sightRange }: SeesPlayerParams): boolean {
  if (!player.alive) {
    return false;
  }

  const eye = eyeOf(enemy.position);
  const chest = chestOf(player.position);
  const distance = Math.hypot(chest.x - eye.x, chest.y - eye.y, chest.z - eye.z);

  if (distance > sightRange) {
    return false;
  }

  const inFront =
    Math.abs(wrapAngle(yawToward(eye, chest, enemy.facing) - enemy.facing)) <= ENEMY.fieldOfView;
  const noticed = enemy.mood !== 'patrol' || inFront || distance <= ENEMY.hearingRange;

  return noticed && clearLine(eye, chest, level.blocks);
}

interface SteerParams {
  goal: Vec3;
  grid: NavGrid;
  dt: number;
}

/** The path an enemy follows after `steer`, and the point to make for now (`null`: no way there). */
interface Route extends Pick<Enemy, 'path' | 'pathGoal' | 'repath'> {
  toward: Vec3 | null;
}

/**
 * The direction to walk to reach `goal`: straight there when the way is clear, otherwise along a
 * path round the blocks, worked out again every `repathInterval` or when the goal moves.
 */
function steer(enemy: Enemy, { goal, grid, dt }: SteerParams): Route {
  if (lineWalkable(grid, enemy.position, goal)) {
    return { path: [], pathGoal: null, repath: 0, toward: goal };
  }

  let path = enemy.path;
  let pathGoal = enemy.pathGoal;
  let repath = Math.max(0, enemy.repath - dt);
  const goalMoved = !pathGoal || flatDistance(pathGoal, goal) > 1;

  if (path.length === 0 || repath === 0 || goalMoved) {
    path = findPath(grid, enemy.position, goal) ?? [];
    pathGoal = goal;
    repath = ENEMY.repathInterval;
  }

  // Drop the points already reached.
  while (path.length > 1 && flatDistance(enemy.position, path[0]) < 0.3) {
    path = path.slice(1);
  }

  return { path, pathGoal, repath, toward: path[0] ?? null };
}

/** A direction or a velocity over the floor. */
interface FloorVector {
  x: number;
  z: number;
}

function unit(dx: number, dz: number): FloorVector {
  const length = Math.hypot(dx, dz);

  return length < 1e-6 ? { x: 0, z: 0 } : { x: dx / length, z: dz / length };
}

interface MoveBodyParams {
  position: Vec3;
  velocity: FloorVector;
  dt: number;
  level: Level;
  others: readonly Box[];
}

/** Where a body ended up, and whether something stopped it on the way. */
interface MovedBody {
  position: Vec3;
  blocked: boolean;
}

/**
 * Move by `velocity · dt`, one axis at a time, stopping on an axis that would run into a block,
 * leave the map, or come closer into the player or another enemy. Moving *away* from someone it
 * already overlaps is always allowed, so nobody can get stuck inside anyone else.
 */
function moveBody({ position, velocity, dt, level, others }: MoveBodyParams): MovedBody {
  const half = ENEMY.width / 2;
  const limit = level.halfExtent - half;
  let current = position;
  let blocked = false;

  for (const axis of ['x', 'z'] as const) {
    const step = velocity[axis] * dt;

    if (step === 0) {
      continue;
    }

    const next = { ...current, [axis]: current[axis] + step };
    const box = enemyBox(next);
    const before = enemyBox(current);
    const hitsBlock = level.blocks.some((block) => overlaps(box, block));
    const outside = Math.abs(next[axis]) > limit;
    const crowds = others.some((other) => {
      if (!overlaps(box, other)) {
        return false;
      }
      const otherCenter = (other.min[axis] + other.max[axis]) / 2;
      const wasCenter = (before.min[axis] + before.max[axis]) / 2;
      return Math.abs(next[axis] - otherCenter) < Math.abs(wasCenter - otherCenter);
    });

    if (hitsBlock || outside || crowds) {
      blocked = true;
    } else {
      current = next;
    }
  }

  return { position: current, blocked };
}

interface SlideParams {
  dt: number;
  level: Level;
  /** What it may not slide into: the player and the others up, for one that is up; none, down. */
  others: readonly Box[];
}

/**
 * An enemy a blast threw, a step on: moved as it was thrown (by `moveBody`, so a block, the edge
 * and whoever it may not crowd stop it, each on its own axis), and slower by `ENEMY.throwBrake`,
 * down to standing.
 */
function slide(enemy: Enemy, { dt, level, others }: SlideParams): Enemy {
  if (!offItsFeet(enemy)) {
    return enemy;
  }

  const { thrown, position } = enemy;
  const moved = moveBody({ position, velocity: thrown, dt, level, others }).position;
  const speed = Math.hypot(thrown.x, thrown.z);
  const left = Math.max(0, speed - ENEMY.throwBrake * dt) / speed;

  return {
    ...enemy,
    position: moved,
    // Stopped on an axis, it is no longer thrown along it.
    thrown:
      left === 0
        ? ZERO
        : {
            x: moved.x === position.x ? 0 : thrown.x * left,
            y: 0,
            z: moved.z === position.z ? 0 : thrown.z * left,
          },
  };
}

/**
 * Seconds from the end of one of its bursts to its next wind-up: its type's, a little more for
 * some (by its id), and never under what its weapon's fire rate leaves between two shots.
 */
function fireIntervalOf(id: number, { tuning, fire }: EnemyKind): number {
  return Math.max(tuning.fireInterval + (id % 3) * 0.3, intervalOf(fire));
}

/** Whether an enemy is reloading: its magazine is empty, and filling. */
function isReloading({ magazine }: Enemy): boolean {
  return magazine !== null && magazine.loading !== null;
}

/**
 * Seconds enemy `id` rests once a burst of its is over (what its cooldown is set to): its pace
 * (`fireIntervalOf`), and no less than its weapon takes to reload when the burst emptied it.
 */
function restOf(id: number, kind: EnemyKind, reloading: boolean): number {
  return Math.max(fireIntervalOf(id, kind), reloading && kind.magazine ? kind.magazine.reload : 0);
}

/** Rounds an enemy of `kind` fires in a burst: its type's, one at least; a launcher's one rocket. */
function burstOf({ tuning, rocket }: EnemyKind): number {
  return rocket ? 1 : Math.max(1, Math.round(tuning.burst));
}

/**
 * Whether some other enemy is winding up or firing its burst, or fired a moment ago (by its own
 * type's gap): then it is not this one's turn.
 */
function someoneElseShooting(enemies: readonly Enemy[], index: number, roster: Roster): boolean {
  return enemies.some((other, i) => {
    const theirs = kindOf(roster, other.type);

    return (
      i !== index &&
      isUp(other) &&
      (other.windup !== null ||
        other.burst !== null ||
        other.cooldown > restOf(other.id, theirs, isReloading(other)) - theirs.tuning.volleyGap)
    );
  });
}

export interface ClearOfBlastParams {
  /** Where its rocket would burst. */
  at: Vec3;
  rocket: RocketBallistics | null;
  /** Itself, and every ally up. */
  own: readonly Box[];
}

/** Whether its shot leaves its own side out of harm: always, from a gun. */
function clearOfBlast({ at, rocket, own }: ClearOfBlastParams): boolean {
  return rocket === null || blastSafe({ at, launcher: rocket.launcher, friends: own });
}

export interface ClearBehindParams {
  /** Its shot: from its muzzle to what it aims at. */
  shot: Shot;
  rocket: RocketBallistics | null;
  hold: Hold;
  /** Every ally up, itself not among them. */
  friends: readonly Box[];
}

/**
 * Whether its rocket's backblast leaves its allies out (`lib/backblast.ts`): always, from a gun,
 * or from a launcher whose backblast hurts no one.
 */
function clearBehind({ shot, rocket, hold, friends }: ClearBehindParams): boolean {
  if (rocket === null || !backblastHurts(rocket.launcher)) {
    return true;
  }
  const cone = backblastOf({ shot, back: hold.length });

  return !cone || friends.every((box) => !inBackblast(box, { cone, tuning: rocket.launcher }));
}

/** Back to patrolling: forget the player. */
function calmDown(enemy: Enemy): Enemy {
  return {
    ...enemy,
    mood: 'patrol',
    lastSeen: null,
    lastMove: null,
    lost: 0,
    memory: 0,
    windup: null,
    burst: null,
    path: [],
    pathGoal: null,
    spot: null,
    held: 0,
    shift: false,
    shelter: null,
    places: null,
    checked: 0,
    looking: 0,
  };
}

/**
 * Make an enemy come looking for the player at `at` (going `move`, if anyone saw), unless it is
 * already fighting, or already looking close to there.
 */
function alert(enemy: Enemy, at: Vec3, move: Vec3 | null = null): Enemy {
  if (enemy.mood === 'chase') {
    return enemy;
  }
  if (
    enemy.mood === 'search' &&
    enemy.lastSeen &&
    flatDistance(enemy.lastSeen, at) <= ENEMY.stale
  ) {
    return enemy;
  }

  return {
    ...enemy,
    mood: 'search',
    lastSeen: { ...at },
    lastMove: move,
    memory: ENEMY.memory,
    wait: 0,
    places: null,
    checked: 0,
    looking: 0,
  };
}

/**
 * What an enemy makes of this step's noises. Shots nearby bring it looking for whoever fired; a
 * friend's fall brings one that was only patrolling. One that is fighting has better to go on.
 */
function listen(enemy: Enemy, noises: readonly Noise[]): Enemy {
  if (!isUp(enemy) || enemy.mood === 'chase') {
    return enemy;
  }

  let next = enemy;

  for (const noise of noises) {
    const reach = noise.kind === 'gunfire' ? ENEMY.earshot : ENEMY.alertRange;
    const matters = noise.kind === 'gunfire' || next.mood === 'patrol';

    if (matters && flatDistance(next.position, noise.at) <= reach) {
      next = alert(next, noise.at);
    }
  }

  return next;
}

/** Which way to go and which way to look, with what deciding that changed about the enemy. */
interface Move {
  enemy: Enemy;
  desired: FloorVector;
  facing: number;
}

const STILL = { x: 0, z: 0 } as const;

interface WalkToParams {
  goal: Vec3;
  speed: number;
  grid: NavGrid;
  dt: number;
}

/** A walk's next step: the enemy with its path, the velocity it wants, and the way it goes. */
interface Walk {
  enemy: Enemy;
  desired: FloorVector | null;
  heading: number;
}

/** Walk toward `goal` at `speed`, round whatever is in the way. `desired` is `null` with no way there. */
function walkTo(enemy: Enemy, { goal, speed, grid, dt }: WalkToParams): Walk {
  const route = steer(enemy, { goal, grid, dt });
  const next = { ...enemy, path: route.path, pathGoal: route.pathGoal, repath: route.repath };

  if (!route.toward) {
    return { enemy: next, desired: null, heading: enemy.facing };
  }

  const way = unit(route.toward.x - enemy.position.x, route.toward.z - enemy.position.z);

  return {
    enemy: next,
    desired: { x: way.x * speed, z: way.z * speed },
    heading: way.x === 0 && way.z === 0 ? enemy.facing : Math.atan2(way.x, way.z),
  };
}

/** The others that are fighting: where they are and where they mean to stand. */
function alliesOf(enemies: readonly Enemy[], index: number): Ally[] {
  return enemies
    .filter((other, i) => i !== index && isUp(other) && other.mood === 'chase')
    .map((other) => ({ position: other.position, spot: other.spot }));
}

/**
 * How many of the others are ahead of this one in line to shoot. They take turns, so most of a
 * group is waiting at any moment: the one that can shoot soonest is next, and of those that
 * already can, the one that has waited longest (so nobody is left behind its wall for good).
 */
function aheadInLine(enemies: readonly Enemy[], index: number): number {
  const enemy = enemies[index];

  return enemies.filter((other, i) => {
    if (i === index || !isUp(other) || other.mood !== 'chase') {
      return false;
    }
    if (other.cooldown !== enemy.cooldown) {
      return other.cooldown < enemy.cooldown;
    }

    return other.waited !== enemy.waited ? other.waited > enemy.waited : other.id < enemy.id;
  }).length;
}

/** Seconds an enemy stands in one place before it moves on: a little different for each. */
function holdOf(id: number): number {
  return ENEMY.hold + (id % 3) * 0.4;
}

interface FightParams {
  index: number;
  enemies: readonly Enemy[];
  world: OwnWorld;
  player: PlayerView;
  dt: number;
}

/**
 * Fighting: stand where it can shoot from, and keep that place good. Every `rethink` it looks
 * again: it stays while the place still has a line of fire at fighting distance, and picks
 * another when it does not, when it has to move (`shift`: it just fired, or was hit) and when it
 * has stood there long enough. It runs to a far place and sidesteps to a near one, facing the
 * player (as it does backing off from a player who came too close); winding up and firing its
 * burst, it stands still.
 *
 * It does not stand in the open if it need not. While it cannot shoot yet, and while others are
 * ahead of it in line to (`aheadInLine`), it steps behind a wall near by (`shelter`); it comes
 * out again when it is next and nearly can. So a group shows one or two of its number at a time.
 *
 * Nor does it cross the open if it need not. While its place is still far off (`advanceBeyond`),
 * each time it thinks it makes for the hidden place on its way there (`pickBound`), and comes at
 * it through the ground the same wall hides (`wayInShadow`). It winds up and shoots on the way
 * as it would anywhere. Close to its place, the rules above take over: it waits behind that
 * wall if it must, or steps out to shoot.
 */
function fight(before: Enemy, { index, enemies, world, player, dt }: FightParams): Move {
  const { level, grid, tuning } = world;
  const believed = before.lastSeen ?? player.position;
  const atPlayer = yawToward(before.position, believed, before.facing);
  const beam = player.beam ?? null;
  const scared =
    beam !== null && distanceToLine(before.position, beam.from, beam.to) < ENEMY.beamRoom;
  // A beam that cuts through anything is nothing to stand next to: the shot can wait.
  const enemy: Enemy = scared
    ? {
        ...before,
        windup: null,
        burst: null,
        rethink: before.cooldown > ENEMY.peek ? before.rethink : 0,
        cooldown: Math.max(before.cooldown, ENEMY.flinch),
      }
    : before;

  if (enemy.windup !== null || enemy.burst !== null) {
    // Planted while winding up and while its burst lasts: steady aim, and a fair chance to hit it
    // back.
    return { enemy, desired: STILL, facing: atPlayer };
  }

  const field: Battlefield = {
    target: believed,
    aim: chestOf(believed),
    grid,
    blocks: level.blocks,
    eyeHeight: ENEMY.eyeHeight,
    width: ENEMY.width,
    near: ENEMY.nearRange,
    far: ENEMY.farRange,
  };
  const there = (spot: Vec3 | null) =>
    spot !== null && flatDistance(enemy.position, spot) <= ENEMY.arrive;
  // Each enemy weighs its own set of places: the golden angle spreads them evenly.
  const phase = enemy.id * 2.4;
  // It keeps out of sight only as long as it keeps track of the player, and not from one who
  // has come close: from them it backs off.
  const covert =
    enemy.lost < ENEMY.hideFor && flatDistance(enemy.position, believed) >= ENEMY.nearRange;
  // Still a long way from `place`, where it will shoot from: it closes in by the hidden places
  // on its way.
  const closing = (place: Vec3 | null): place is Vec3 =>
    covert && place !== null && flatDistance(enemy.position, place) > ENEMY.advanceBeyond;
  // Nothing to do in the open on the way there, nor while it cannot shoot yet or it is not its
  // turn.
  const waits = enemy.cooldown > ENEMY.peek || aheadInLine(enemies, index) > 0;
  const hides = closing(enemy.spot) || (covert && waits);
  let { spot, shift, shelter } = enemy;
  let held = there(spot) ? enemy.held + dt : 0;
  let rethink = Math.max(0, enemy.rethink - dt);

  if (shelter && !hides) {
    // Time to come out: think at once about where to shoot from.
    shelter = null;
    rethink = 0;
  }

  if (rethink === 0) {
    // Closing in, a hiding place is a step on the way; in place, it is where it waits.
    const inPlace = !closing(spot);

    if (inPlace && hides && !(shelter && isHidden(shelter, field))) {
      shelter = pickShelter({
        from: enemy.position,
        field,
        allies: alliesOf(enemies, index),
        phase,
      });
    }

    const moveOn = shift || held >= holdOf(enemy.id);
    const stays = spot !== null && there(spot) && !moveOn && spotHolds(spot, field);

    if (shelter && inPlace) {
      // Out of sight is moved on enough: it comes back out the short way, where it was.
      shift = false;
    } else if (!stays) {
      const hurt = enemy.health <= ENEMY.badlyHurt && tuning.health > ENEMY.badlyHurt;
      const picked = pickSpot({
        from: enemy.position,
        field,
        allies: alliesOf(enemies, index),
        ideal: hurt ? ENEMY.farRange - 0.5 : ENEMY.idealRange,
        current: moveOn ? null : spot,
        avoid: moveOn ? enemy.position : null,
        phase,
      });

      if (!picked || !spot || flatDistance(picked, spot) > 1e-6) {
        held = 0;
      }
      spot = picked;
      shift = false;
    }

    if (closing(spot)) {
      // The hidden place on its way from where it is now, and as the player stands now: the
      // next one as it comes up on the last. With none on the way, the rest in one go.
      shelter = pickBound({
        from: enemy.position,
        goal: spot,
        field,
        allies: alliesOf(enemies, index),
      });
    }

    rethink = ENEMY.rethink + (enemy.id % 3) * 0.07;
  }

  let next: Enemy = { ...enemy, spot, shift, held, rethink, shelter };

  if (shelter) {
    const gap = flatDistance(next.position, shelter);

    if (gap <= ENEMY.arrive) {
      return { enemy: next, desired: STILL, facing: atPlayer };
    }

    const dash = gap > ENEMY.dashBeyond;
    const walk = walkTo(next, {
      // A step on the way is come at through its shadow: out of sight as soon as can be.
      goal: closing(spot) ? wayInShadow(next.position, shelter, field) : shelter,
      speed: dash ? tuning.chaseSpeed : tuning.strafeSpeed,
      grid,
      dt,
    });

    if (!walk.desired) {
      // No way there after all: think again at once.
      return {
        enemy: { ...walk.enemy, shelter: null, rethink: 0 },
        desired: STILL,
        facing: atPlayer,
      };
    }

    return { enemy: walk.enemy, desired: walk.desired, facing: dash ? walk.heading : atPlayer };
  }

  if (scared && beam) {
    // Nothing to get behind: straight away from the beam, whichever side of it it is on.
    const along = unit(beam.to.x - beam.from.x, beam.to.z - beam.from.z);
    const across = { x: -along.z, z: along.x };
    const side =
      (enemy.position.x - beam.from.x) * across.x + (enemy.position.z - beam.from.z) * across.z;
    const away = side < 0 || (side === 0 && enemy.id % 2 === 1) ? -1 : 1;

    return {
      enemy: next,
      desired: {
        x: across.x * away * tuning.chaseSpeed,
        z: across.z * away * tuning.chaseSpeed,
      },
      facing: atPlayer,
    };
  }

  if (spot === null) {
    // Nowhere near has a line of fire: close in on where the player is thought to be.
    if (flatDistance(next.position, believed) <= ENEMY.nearRange) {
      return { enemy: next, desired: STILL, facing: atPlayer };
    }

    const walk = walkTo(next, { goal: believed, speed: tuning.chaseSpeed, grid, dt });

    return { enemy: walk.enemy, desired: walk.desired ?? STILL, facing: walk.heading };
  }

  if (there(spot)) {
    return { enemy: next, desired: STILL, facing: atPlayer };
  }

  // With the player too close it backs off facing them, however far it has to go.
  const crowded = flatDistance(next.position, believed) < ENEMY.nearRange;
  const running = !crowded && flatDistance(next.position, spot) > ENEMY.runBeyond;
  const walk = walkTo(next, {
    goal: spot,
    speed: running ? tuning.chaseSpeed : tuning.strafeSpeed,
    grid,
    dt,
  });
  next = walk.enemy;

  if (!walk.desired) {
    // No way there: think again at once.
    return { enemy: { ...next, spot: null, rethink: 0 }, desired: STILL, facing: atPlayer };
  }

  return { enemy: next, desired: walk.desired, facing: running ? walk.heading : atPlayer };
}

/** What hunting and patrolling go by: the enemy's own world, and the step's length. */
interface OwnStepParams {
  world: OwnWorld;
  dt: number;
}

/**
 * Searching: go through the places to check, running to the first and looking left and right at
 * each: where the player was last known to be, then round the places they may have gone
 * (`searchPoints`). A group does not all go to the same ones: see `splitUp`. With nowhere left to
 * check it goes back to its patrol.
 */
function hunt(enemy: Enemy, { world, dt }: OwnStepParams): Move {
  const { level, grid, tuning } = world;
  let next = enemy;

  if (next.places === null && next.lastSeen) {
    const around = searchPoints({
      from: next.lastSeen,
      heading: next.lastMove,
      grid,
      blocks: level.blocks,
      eyeHeight: ENEMY.eyeHeight,
      count: ENEMY.searchPlaces,
    });

    next = {
      ...next,
      places: [next.lastSeen, ...around],
      checked: 0,
      looking: 0,
      gaze: next.facing,
    };
  }

  const goal = next.places?.[0];

  if (!goal) {
    return { enemy: calmDown(next), desired: STILL, facing: next.facing };
  }

  const checkedOff = (): Enemy => ({
    ...next,
    places: (next.places ?? []).slice(1),
    checked: next.checked + 1,
    looking: 0,
  });

  if (flatDistance(next.position, goal) > ENEMY.searchArrive) {
    const pace = next.checked === 0 ? 1 : ENEMY.searchPace;
    const walk = walkTo(next, { goal, speed: tuning.chaseSpeed * pace, grid, dt });
    next = walk.enemy;

    if (!walk.desired) {
      // No way there: on to the next place.
      return { enemy: checkedOff(), desired: STILL, facing: next.facing };
    }

    return { enemy: { ...next, gaze: walk.heading }, desired: walk.desired, facing: walk.heading };
  }

  // Got there and nobody's home: look one way, then the other.
  const looking = next.looking + dt;
  const facing = next.gaze + Math.sin((looking / ENEMY.lookTime) * Math.PI * 2) * ENEMY.lookSweep;

  return {
    enemy: looking >= ENEMY.lookTime ? checkedOff() : { ...next, looking },
    desired: STILL,
    facing,
  };
}

/**
 * Patrolling: walk the loop of points. At each it stops and looks round: first the way it will
 * go next, then to one side and the other, so its cone of view sweeps what is around it.
 */
function patrol(enemy: Enemy, { world, dt }: OwnStepParams): Move {
  const { level, grid, tuning } = world;
  const route = level.enemies[enemy.id].patrol;
  const goal = route[enemy.waypoint];

  if (enemy.wait > 0) {
    const wait = Math.max(0, enemy.wait - dt);
    const onward = yawToward(enemy.position, goal, enemy.facing);
    const through = 1 - wait / ENEMY.pause;

    return {
      enemy: { ...enemy, wait },
      desired: STILL,
      facing: onward + Math.sin(through * Math.PI * 2) * ENEMY.glance,
    };
  }

  if (flatDistance(enemy.position, goal) <= tuning.patrolSpeed * dt) {
    return {
      enemy: {
        ...enemy,
        position: { ...enemy.position, x: goal.x, z: goal.z },
        waypoint: (enemy.waypoint + 1) % route.length,
        wait: ENEMY.pause,
      },
      desired: STILL,
      facing: enemy.facing,
    };
  }

  const walk = walkTo(enemy, { goal, speed: tuning.patrolSpeed, grid, dt });

  return { enemy: walk.enemy, desired: walk.desired ?? STILL, facing: walk.heading };
}

interface NoticeParams {
  player: PlayerView;
  sees: boolean;
  dt: number;
}

/**
 * What the enemy knows of the player after this step. Seeing them, it is fighting and knows
 * exactly where they are and how they move. Having just lost sight of them while fighting, it
 * still knows for a moment (`intuition`); after that it goes looking.
 */
function notice(enemy: Enemy, { player, sees, dt }: NoticeParams): Enemy {
  if (!player.alive) {
    return enemy.mood === 'patrol' ? enemy : calmDown(enemy);
  }

  const move = player.velocity ? { ...player.velocity, y: 0 } : null;

  if (sees) {
    const spotted = enemy.mood !== 'chase';

    return {
      ...enemy,
      mood: 'chase',
      lastSeen: { ...player.position },
      lastMove: move,
      lost: 0,
      memory: ENEMY.memory,
      places: null,
      // Time to react before the first shot, and a fresh look at where to stand.
      ...(spotted
        ? {
            cooldown: Math.max(enemy.cooldown, ENEMY.reaction),
            aimed: 0,
            spot: null,
            rethink: 0,
            held: 0,
            shift: false,
            shelter: null,
          }
        : {}),
    };
  }

  if (enemy.mood !== 'chase') {
    return enemy;
  }

  const lost = enemy.lost + dt;

  if (lost > ENEMY.intuition) {
    return {
      ...enemy,
      mood: 'search',
      lost,
      windup: null,
      burst: null,
      spot: null,
      shelter: null,
      places: null,
    };
  }

  const follows =
    enemy.lastSeen !== null && flatDistance(enemy.lastSeen, player.position) <= ENEMY.intuitionStep;

  return follows
    ? { ...enemy, lost, lastSeen: { ...player.position }, lastMove: move }
    : { ...enemy, lost };
}

/**
 * Seconds: what a burst's wait, a step's length taken off it a step at a time, may be over the
 * whole number of steps it is.
 */
const ROUNDING = 1e-9;

interface MagazineAfterParams {
  /** Its weapon's magazine, or `null` for a weapon without one. */
  tuning: MagazineSettings | null;
  dt: number;
}

/**
 * An enemy's magazine a step on: a reload that has run its time fills it. `null` once it is full
 * again, as while it has spent nothing, and for a weapon with no magazine.
 */
function magazineAfter(
  kept: Magazine | null,
  { tuning, dt }: MagazineAfterParams,
): Magazine | null {
  if (!tuning || !kept) {
    return null;
  }

  const { magazine } = loadMagazine(magazineOf(kept, tuning), { tuning, dt });

  return magazine.loading === null && magazine.rounds >= tuning.rounds ? null : magazine;
}

interface ThinkParams {
  index: number;
  enemies: readonly Enemy[];
  world: EnemyWorld;
  player: PlayerView;
  dt: number;
}

/** An enemy after its step, the round it fired (if any), and whether it saw the player. */
interface Thought {
  enemy: Enemy;
  shot: EnemyShot | null;
  sees: boolean;
}

/** One step of an enemy that is up: notice, decide where to go, move, and maybe fire. */
function think(enemy: Enemy, { index, enemies, world, player, dt }: ThinkParams): Thought {
  const { level } = world;
  // It goes by its own type's tuning, and holds its weapon as its type does.
  const kind = kindOf(world.roster, enemy.type);
  const { tuning } = kind;
  const own: OwnWorld = { level, grid: world.grid, tuning };
  // Thrown by a blast, it still notices and makes up its mind, but slides and does nothing else.
  const thrown = offItsFeet(enemy);
  let next: Enemy = { ...enemy, hurt: Math.max(0, enemy.hurt - dt), age: enemy.age + dt };

  // Notice.
  const sees = seesPlayer(next, { player, level, sightRange: tuning.sightRange });
  next = notice(next, { player, sees, dt });
  // Able to shoot and not shooting: it waits its turn, and the longest wait goes first.
  const waiting =
    next.mood === 'chase' && next.cooldown === 0 && next.windup === null && next.burst === null;
  next = { ...next, waited: waiting ? next.waited + dt : 0 };

  if (next.mood === 'search') {
    const memory = next.memory - dt;
    next = memory <= 0 ? calmDown(next) : { ...next, memory };
  }

  // Decide which way to go, and how fast.
  const move =
    next.mood === 'chase'
      ? fight(next, { index, enemies, world: own, player, dt })
      : next.mood === 'search'
        ? hunt(next, { world: own, dt })
        : patrol(next, { world: own, dt });
  next = move.enemy;
  let desired: FloorVector = move.desired;

  // Keep some room from the others, so they spread out instead of queueing in a line.
  const friends: Box[] = [];
  for (const [i, other] of enemies.entries()) {
    if (i === index || !isUp(other)) {
      continue;
    }
    friends.push(enemyBox(other.position));
    const gap = flatDistance(next.position, other.position);
    if (
      gap < ENEMY.spacing &&
      gap > 1e-6 &&
      (desired.x !== 0 || desired.z !== 0 || next.mood === 'chase')
    ) {
      const push = ((ENEMY.spacing - gap) / ENEMY.spacing) * tuning.strafeSpeed;
      desired = {
        x: desired.x + ((next.position.x - other.position.x) / gap) * push,
        z: desired.z + ((next.position.z - other.position.z) / gap) * push,
      };
    }
  }

  const others = [playerBox(player.position), ...friends];
  if (thrown) {
    next = slide(next, { dt, level, others });
  } else {
    const moved = moveBody({ position: next.position, velocity: desired, dt, level, others });
    next = { ...next, position: moved.position, facing: wrapAngle(move.facing) };
  }

  // Fire: wind up while it can see the player in range, then fire its burst, a round at a time at
  // its weapon's rate. Off its feet, a wind-up is lost and a burst is over.
  let shot: EnemyShot | null = null;
  let cooldown = Math.max(0, next.cooldown - dt);
  let windup = thrown ? null : next.windup;
  let { burst } = next;
  // Its magazine a step on: a reload that has run its time fills it.
  let magazine = magazineAfter(next.magazine, { tuning: kind.magazine, dt });
  const eye = eyeOf(next.position);
  const chest = chestOf(player.position);
  // A launcher's rockets go no further than its range, and burst on nothing nearer than where
  // their fuzes arm.
  const apart = length(sub(chest, eye));
  const inRange =
    flatDistance(next.position, player.position) <= ENEMY.attackRange &&
    (kind.rocket === null ||
      (apart <= kind.rocket.launcher.range && apart >= kind.rocket.launcher.armDistance));
  // Its own side, itself included: what a rocket's blast must leave out.
  const side = [enemyBox(next.position), ...friends];
  // The muzzle of its weapon, held where its type holds it and pointed at the player: where the
  // bolt leaves from. Its eye seeing the player is not enough to shoot: the weapon, held on its
  // right, may still be behind the corner it is looking round.
  const { hold } = kind;
  const origin = muzzleOf(
    aimWeapon({ feet: next.position, facing: next.facing, target: chest, hold }),
    hold,
  );
  const lineOfFire = sees && clearLine(origin, chest, level.blocks);

  /**
   * One round from its muzzle as it is now, or `null` when it is a rocket with nowhere safe to
   * go. Aimed where the player will be when it gets there, unless a block is on the way to that
   * (a rocket gets there as fast as it goes on average that far: coasting, then pushed), and a
   * gun's then sent somewhere within its type's spread of that.
   */
  const aimRound = (): EnemyShot | null => {
    const { rocket } = kind;
    const ahead = leadAim({
      origin,
      target: chest,
      velocity: player.velocity ?? { x: 0, y: 0, z: 0 },
      speed: rocket ? averageSpeed(rocket, length(sub(chest, origin))) : kind.weapon.speed,
      lead: tuning.aimLead * (ENEMY.zeroIn[next.aimed] ?? 1),
    });
    const target = clearLine(origin, ahead, level.blocks) ? ahead : chest;
    // A rocket that would burst among its own, or whose backblast would catch one behind it, is
    // not sent: it waits for a better moment.
    const safe =
      clearOfBlast({ at: target, rocket, own: side }) &&
      clearBehind({ shot: { origin, target }, rocket, hold, friends });
    if (!safe) {
      return null;
    }
    // What a launcher aims at: its sight allows for the drop as it fires (`stepGame`). Where a
    // gun's round goes within its cone is rolled from who fires it and when: the same game, the
    // same place.
    const aimed = rocket
      ? { origin, target }
      : spreadShot(
          { origin, target },
          {
            cone: tuning.spread,
            roll: [world.seed, next.id, next.lives, Math.round(next.age * 1000)],
          },
        );

    return { ...aimed, type: next.type, by: next.id };
  };

  /** A round has left: one fewer in its magazine, when its weapon has one. */
  const spendRound = () => {
    if (kind.magazine) {
      const loaded = magazineOf(magazine, kind.magazine);
      magazine = { ...loaded, rounds: loaded.rounds - 1 };
    }
  };
  /** Whether its magazine has run dry: nothing more to fire until it has reloaded. */
  const isEmpty = () => kind.magazine !== null && magazine !== null && magazine.rounds <= 0;

  // Whether its burst ended in this step: its last round gone, its magazine empty, its line of
  // fire lost, or thrown off its feet.
  let over = false;

  if (burst !== null) {
    const wait = burst.wait - dt;

    if (thrown || !lineOfFire) {
      over = true;
    } else if (wait > ROUNDING) {
      burst = { ...burst, wait };
    } else {
      // The next round, at its weapon's rate: what it was late by comes off the wait for the one
      // after, so the rate holds over the burst.
      shot = aimRound();
      spendRound();
      burst = { left: burst.left - 1, wait: wait + intervalOf(kind.fire) };
      over = burst.left <= 0 || isEmpty();
    }
  } else if (windup !== null) {
    windup += dt;

    if (!lineOfFire) {
      windup = null;
    } else if (windup >= tuning.windup) {
      // Its burst begins: the first round leaves now, the rest at its weapon's rate.
      windup = null;
      shot = aimRound();

      if (shot) {
        spendRound();
        burst = { left: burstOf(kind) - 1, wait: intervalOf(kind.fire) };
        over = burst.left <= 0 || isEmpty();
      }
    }
  } else if (
    !thrown &&
    next.mood === 'chase' &&
    lineOfFire &&
    inRange &&
    cooldown === 0 &&
    // Reloading, it has nothing to fire.
    (magazine === null || magazine.loading === null) &&
    !someoneElseShooting(enemies, index, world.roster) &&
    // Never with a friend in the way, near where its rocket would burst, nor behind its tube.
    clearLine(eye, chest, friends) &&
    clearOfBlast({ at: chest, rocket: kind.rocket, own: side }) &&
    clearBehind({ shot: { origin, target: chest }, rocket: kind.rocket, hold, friends })
  ) {
    windup = 0;
  }

  if (over) {
    // An empty magazine is reloaded at once, and it rests for as long as that takes at least.
    burst = null;
    magazine = isEmpty() && magazine ? { ...magazine, loading: 0 } : magazine;
    cooldown = restOf(enemy.id, kind, isEmpty());
    // Shoot and move: the next place to stand is somewhere else.
    next = { ...next, aimed: next.aimed + 1, shift: true, rethink: 0 };
  }

  return { enemy: { ...next, cooldown, windup, burst, magazine }, shot, sees };
}

/** An enemy that is searching, with its places to check. */
interface Searcher extends Enemy {
  places: readonly Vec3[];
}

/**
 * Searchers split up the places to check. A place one of them is going to is taken off the
 * others' lists; where two are going to the same place, the nearer keeps it (the first of them,
 * if they are as near). So a group sweeps the area instead of following each other round it.
 */
function splitUp(enemies: Enemy[]): Enemy[] {
  const searching = enemies.filter(
    (enemy) => isUp(enemy) && enemy.mood === 'search' && (enemy.places?.length ?? 0) > 0,
  );

  if (searching.length < 2) {
    return enemies;
  }

  return enemies.map((enemy) => {
    if (!enemy.places || !searching.includes(enemy)) {
      return enemy;
    }

    const [goal, ...later] = enemy.places;
    const rivals = searching.filter((other): other is Searcher => other !== enemy);
    const theirs = (place: Vec3) =>
      rivals.filter((other) => flatDistance(other.places[0], place) <= ENEMY.samePlace);
    const mine = flatDistance(enemy.position, goal);
    const beaten = theirs(goal).some((other) => {
      const gap = flatDistance(other.position, goal);
      return gap < mine || (gap === mine && other.id < enemy.id);
    });
    const places = [...(beaten ? [] : [goal]), ...later.filter((p) => theirs(p).length === 0)];

    return places.length === enemy.places.length
      ? enemy
      : { ...enemy, places, looking: beaten ? 0 : enemy.looking };
  });
}

/**
 * How much enemies do. `fighting` is the game. The others are for watching them (the workbench's
 * arena): `patrolling`, they walk their rounds and notice nothing, neither the player nor a shot,
 * and one sent looking by a hit forgets it at once; `frozen`, those up stand where they are and do
 * nothing. Either way they still go down when shot or cut, and come back as they always do.
 */
export type EnemyMode = 'fighting' | 'patrolling' | 'frozen';

export const ENEMY_MODES: readonly EnemyMode[] = ['fighting', 'patrolling', 'frozen'];

export interface StepEnemiesParams {
  world: EnemyWorld;
  player: PlayerView;
  dt: number;
  noises?: readonly Noise[];
  /** How much they do: `fighting` (the game) unless said otherwise. */
  mode?: EnemyMode;
}

/** The enemies after a step, and the bolts they fired in it. */
export interface StepEnemiesResult {
  enemies: Enemy[];
  shots: EnemyShot[];
}

/** An enemy up, standing still for a step (`frozen`): only its flash fades, and nothing winds up. */
function standStill(enemy: Enemy, dt: number): Enemy {
  return {
    ...enemy,
    hurt: Math.max(0, enemy.hurt - dt),
    age: enemy.age + dt,
    windup: null,
    burst: null,
  };
}

/**
 * One fixed step for every enemy. Those up hear this step's `noises`, notice the player, move and
 * maybe fire; those down collapse and, after their type's `respawnDelay`, come back at the start of their
 * patrol (once the player isn't standing there). Enemies never walk into the player, so the
 * player can treat them as solid without being shoved. Returns the bolts fired this step.
 * `mode` makes them do less (`EnemyMode`): on patrol they hear nothing and see nobody, frozen
 * they stand.
 */
export function stepEnemies(
  enemies: readonly Enemy[],
  { world, player: actual, dt, noises: heard = [], mode = 'fighting' }: StepEnemiesParams,
): StepEnemiesResult {
  // Patrolling or frozen, the player is nobody to them: as if down, which they forget at once.
  const player: PlayerView = mode === 'fighting' ? actual : { ...actual, alive: false };
  const noises = mode === 'fighting' ? heard : [];
  const next: Enemy[] =
    noises.length > 0 ? enemies.map((enemy) => listen(enemy, noises)) : [...enemies];
  const shots: EnemyShot[] = [];
  const seers: Enemy[] = [];

  for (const [index, enemy] of next.entries()) {
    if (enemy.downFor !== null) {
      const spawn = world.level.enemies[enemy.id];
      const downFor = enemy.downFor + dt;
      const comesBack =
        downFor >= kindOf(world.roster, enemy.type).tuning.respawnDelay &&
        !overlaps(enemyBox(spawn.patrol[0]), playerBox(player.position));

      // A body thrown by the blast that felled it slides on, through anyone: it blocks nobody.
      next[index] = comesBack
        ? spawnEnemy(world, { id: enemy.id, lives: enemy.lives + 1 })
        : {
            ...slide(enemy, { dt, level: world.level, others: [] }),
            downFor,
            hurt: Math.max(0, enemy.hurt - dt),
          };
      continue;
    }

    if (mode === 'frozen') {
      // Frozen, it does nothing of its own; a blast still throws it.
      const others = next
        .filter((other, i) => i !== index && isUp(other))
        .map((other) => enemyBox(other.position));
      next[index] = standStill(
        slide(enemy, { dt, level: world.level, others: [playerBox(player.position), ...others] }),
        dt,
      );
      continue;
    }

    // Each enemy sees the others where they have already moved to this step.
    const result = think(enemy, { index, enemies: next, world, player, dt });
    next[index] = result.enemy;

    if (result.shot) {
      shots.push(result.shot);
    }
    if (result.sees) {
      seers.push(result.enemy);
    }
  }

  // Whoever sees the player keeps those nearby informed: they come, and know where to. One
  // that is fighting from out of sight goes on knowing where the player is.
  const move = player.velocity ? { ...player.velocity, y: 0 } : null;

  for (const seer of seers) {
    for (const [index, enemy] of next.entries()) {
      if (!isUp(enemy) || flatDistance(enemy.position, seer.position) > ENEMY.alertRange) {
        continue;
      }

      if (enemy.mood !== 'chase') {
        next[index] = alert(enemy, player.position, move);
      } else if (enemy.lost > 0) {
        next[index] = { ...enemy, lost: 0, lastSeen: { ...player.position }, lastMove: move };
      }
    }
  }

  return { enemies: splitUp(next), shots };
}

export interface WoundedParams {
  /** The health it has left: more than none. */
  health: number;
  /** Where what hurt it came from, or `null` for nowhere in particular. */
  from: Vec3 | null;
}

/**
 * Enemy `enemy`, up, after a wound that leaves it `health` (`lib/damage.ts` works out how much):
 * it flashes. Hit while fighting, it does not stand there to be hit again: it gets out of the way
 * (behind something, if it can), and its next shot waits for that; one winding up shoots first,
 * and one firing its burst finishes it.
 * One not fighting comes looking where the wound came `from`.
 */
export function wounded(enemy: Enemy, { health, from }: WoundedParams): Enemy {
  if (enemy.mood === 'chase') {
    return {
      ...enemy,
      health,
      hurt: ENEMY.hurtFlash,
      shift: true,
      rethink: 0,
      cooldown:
        enemy.windup === null && enemy.burst === null
          ? Math.max(enemy.cooldown, ENEMY.flinch)
          : enemy.cooldown,
    };
  }

  return { ...(from ? alert(enemy, from) : enemy), health, hurt: ENEMY.hurtFlash };
}

/**
 * Enemy `enemy`, up, brought down: no health left, its wind-up and its burst lost. A wound makes it flash; a
 * cut (the laser's) marks it `sliced`, so the engine draws its pieces rather than a body.
 */
export function felled(enemy: Enemy, cut: boolean): Enemy {
  return cut
    ? { ...enemy, health: 0, downFor: 0, windup: null, burst: null, sliced: true }
    : { ...enemy, health: 0, hurt: ENEMY.hurtFlash, downFor: 0, windup: null, burst: null };
}

/** A blast's push on an enemy: its id, and metres a second (only those over the floor count). */
export interface EnemyThrow {
  id: number;
  knock: Vec3;
}

/**
 * Throw enemies (by id) as a blast does: each push is added to how it was already thrown, over the
 * floor (they do not leave it), and it slides from the next step on (`stepEnemies`). Up or down:
 * one the blast felled is thrown with it.
 */
export function throwEnemies(enemies: Enemy[], throws: readonly EnemyThrow[]): Enemy[] {
  const pushed = throws.filter(({ knock }) => knock.x !== 0 || knock.z !== 0);

  if (pushed.length === 0) {
    return enemies;
  }

  return enemies.map((enemy) => {
    const mine = pushed.filter(({ id }) => id === enemy.id);

    return mine.length === 0
      ? enemy
      : {
          ...enemy,
          thrown: mine.reduce(
            (sum, { knock }) => ({ x: sum.x + knock.x, y: 0, z: sum.z + knock.z }),
            enemy.thrown,
          ),
        };
  });
}

/** The enemies that went down between `before` and `after`: the same enemies, a step apart. */
export function newlyDown(before: readonly Enemy[], after: readonly Enemy[]): Enemy[] {
  return after.filter((enemy, index) => enemy.downFor !== null && before[index]?.downFor === null);
}

import { STEP } from '@/modules/game/lib/clock';
import type { Box, Colliders, Vec3 } from '@/modules/game/lib/level';
import { MOVEMENT } from '@/modules/game/lib/physics';
import type { Quat } from '@/modules/game/lib/vec3';

/**
 * Bodies a physics engine moves (Rapier, `engine/physicsWorld.ts`), as the step sees them: what
 * it asks the engine for and what it is told back, all plain data. The engine's world is not
 * (it is memory inside WebAssembly, changed in place and freed by hand), so it reaches the step
 * only through a port (`BodiesPort`, in `GamePorts`), as the laser's work on meshes does. Nothing
 * here knows the engine: the step's tests can give it any port.
 *
 * The level is the engine's too, built once from the same boxes everything else collides with
 * (`levelSolids`), but the rules never ask the world about it: rays, sight and blasts stay
 * `lib/ray.ts`'s, exact on boxes. Each question has one owner: the world answers for the bodies
 * it moves, `lib/` for everything else.
 */

/** How the world is set up: one place for every number it runs on. */
export const PHYSICS = {
  /**
   * Metres a second², down: the game's own (her jumps, the pieces of a cut), so everything falls
   * alike. A body falls slower or faster by its `gravityScale`.
   */
  gravity: MOVEMENT.gravity,
  /** Seconds: the game's fixed step. The world is stepped once a step, by the step. */
  timestep: STEP,
  /** How many times the solver goes over the contacts in a step (Rapier's own default). */
  solverIterations: 4,
  /** How deep the floor's slab goes under y = 0: deep enough that nothing falls through it. */
  floorDepth: 1,
  /** How thick the walls at the map's edge are, and how high: nothing arcs over them. */
  edgeThickness: 1,
  edgeHeight: 30,
  /**
   * The level's grip and bounce. A body's own decide what it meets (`friction` is multiplied
   * by the level's 1, `restitution` is the larger of the two, the level's 0), so a body's
   * definition says how it bounces and slides, whatever it lands on.
   */
  levelFriction: 1,
  levelRestitution: 0,
  /**
   * Metres: a mover that is further than this from where it was is put there, not moved there
   * (a respawn), so it does not sweep through what lies between at a hundred metres a second.
   */
  teleport: 1,
} as const;

/**
 * What a collider is and what it meets, as named layers. Rapier filters pairs by 16 bits of
 * each (`interactionGroups`): two colliders touch only if each is something the other meets.
 */
export const LAYERS = {
  /** The floor and the blocks. */
  level: 1 << 0,
  /** The player, as a box that moves with her. */
  player: 1 << 1,
  /** The enemies up, each a box that moves with it. */
  enemies: 1 << 2,
  /** What is thrown or fired and flies by physics: grenades and rockets. */
  projectiles: 1 << 3,
  /**
   * The walls past the map's edge, unseen: they hold the people and the grenades in, and a
   * rocket flies over them (they bound the people, not the rockets).
   */
  edge: 1 << 4,
} as const;

export type Layer = keyof typeof LAYERS;

/** What a collider is (`is`) and what it touches (`meets`). */
export interface Membership {
  is: readonly Layer[];
  meets: readonly Layer[];
}

function bitsOf(layers: readonly Layer[]): number {
  return layers.reduce((bits, layer) => bits | LAYERS[layer], 0);
}

/**
 * The 32 bits Rapier filters a collider by: what it is in the upper 16, what it meets in the
 * lower 16 (its `InteractionGroups`).
 */
export function interactionGroups({ is, meets }: Membership): number {
  return ((bitsOf(is) << 16) | bitsOf(meets)) >>> 0;
}

/** Whether two colliders with these groups touch: Rapier's own rule, both ways. */
export function interacts(a: number, b: number): boolean {
  return ((a >>> 16) & b & 0xffff) !== 0 && ((b >>> 16) & a & 0xffff) !== 0;
}

/** The level as the world holds it: it is the level, and meets everything that moves. */
export const LEVEL_MEMBERSHIP: Membership = {
  is: ['level'],
  meets: ['player', 'enemies', 'projectiles'],
};

/** The map's edge as the world holds it: it is the edge, and meets everything that moves. */
export const EDGE_MEMBERSHIP: Membership = {
  is: ['edge'],
  meets: ['player', 'enemies', 'projectiles'],
};

/** A box as a physics engine takes one: its middle and half its size on each axis. */
export interface Cuboid {
  centre: Vec3;
  half: Vec3;
}

/** One of the level's solids, and which it is: the floor or a block (`level`), or the edge. */
export interface LevelSolid extends Cuboid {
  layer: Extract<Layer, 'level' | 'edge'>;
}

/** `box` as a cuboid. */
export function cuboidOf({ min, max }: Box): Cuboid {
  return {
    centre: { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 },
    half: { x: (max.x - min.x) / 2, y: (max.y - min.y) / 2, z: (max.z - min.z) / 2 },
  };
}

/**
 * The level as solid boxes, as the player and the pieces of a cut already know it: a floor whose
 * top is y = 0, a wall past each edge of it (the player is held inside them, the pieces bounce
 * off them: the `edge`), then each block. The floor runs under the walls, so nothing slips
 * between them.
 */
export function levelSolids({ halfExtent, blocks }: Colliders): LevelSolid[] {
  const { floorDepth, edgeThickness, edgeHeight } = PHYSICS;
  const outer = halfExtent + edgeThickness;
  const wallY = (edgeHeight - floorDepth) / 2;
  const wallHalfY = (edgeHeight + floorDepth) / 2;
  const across = halfExtent + edgeThickness / 2;

  const edge = (centre: Vec3, half: Vec3): LevelSolid => ({ centre, half, layer: 'edge' });

  return [
    {
      centre: { x: 0, y: -floorDepth / 2, z: 0 },
      half: { x: outer, y: floorDepth / 2, z: outer },
      layer: 'level',
    },
    edge({ x: across, y: wallY, z: 0 }, { x: edgeThickness / 2, y: wallHalfY, z: outer }),
    edge({ x: -across, y: wallY, z: 0 }, { x: edgeThickness / 2, y: wallHalfY, z: outer }),
    edge({ x: 0, y: wallY, z: across }, { x: outer, y: wallHalfY, z: edgeThickness / 2 }),
    edge({ x: 0, y: wallY, z: -across }, { x: outer, y: wallHalfY, z: edgeThickness / 2 }),
    ...blocks.map((block): LevelSolid => ({ ...cuboidOf(block), layer: 'level' })),
  ];
}

/** A ball the world moves (a grenade), as it is put into it. */
export interface BallSpec {
  /** The step's own id for it: what it is told back by. Unique among the bodies in the world. */
  id: number;
  /** Where its middle is. */
  position: Vec3;
  /** Metres a second. */
  velocity: Vec3;
  /** Metres. */
  radius: number;
  /** Kilograms. */
  mass: number;
  /** How much of its speed into what it hits it keeps, bouncing off: 0 none, 1 all. */
  restitution: number;
  /** How it grips what it rolls or slides on. */
  friction: number;
  /**
   * How quickly its spin dies away, a second: what brings a ball rolling on the floor to rest
   * (Rapier has no rolling resistance). It slows nothing in the air but its turning.
   */
  angularDamping: number;
  /**
   * How quickly its going dies away, a second, once it has touched something: what rolling and
   * sliding take off it. A ball keeps five sevenths of its speed as it starts to roll, and
   * Rapier has no rolling resistance, so without this one landing at 20 m/s rolls on for 15 m
   * whatever its spin's damping. None before its first touch, so its flight is a true arc.
   */
  rollingDrag: number;
  /** How much of `PHYSICS.gravity` pulls it: 1 all, 0 none. */
  gravityScale: number;
  /** What it is and what it meets. */
  membership: Membership;
  /**
   * Whether it is swept along its whole step (continuous collision detection), so it stops at
   * what it meets however fast it goes. Measured on Rapier 0.21: a 10 cm ball met a 10 cm wall
   * at 1,500 m/s without it too, so it is there for what Rapier's own contacts may miss.
   */
  ccd: boolean;
}

/**
 * A rod the world moves (a rocket): a capsule along its own z, its nose at +z, with what a ball
 * has besides (its `radius` the rod's). It never touches the mover it `ignores` (who fired it):
 * the world filters that pair out (a contact hook), whatever their layers.
 */
export interface RodSpec extends BallSpec {
  /** Half its whole length, ends included: nothing of it is further than this from its middle. */
  halfLength: number;
  /** Which way it points: its own +z turned this way. */
  orientation: Quat;
  /** The id of the mover it never touches (its shooter), or `null`: it touches every one it meets. */
  ignores: number | null;
}

/** A body as the world left it after a step. */
export interface BodyState {
  id: number;
  position: Vec3;
  velocity: Vec3;
  orientation: Quat;
  /** Radians a second about each axis. */
  spin: Vec3;
  /** Still for a while, and no longer moved until something wakes it. */
  asleep: boolean;
}

/**
 * Something the rules move, not the world: the player, an enemy. The world holds it as a box
 * that goes where the rules put it each step (kinematic): it pushes the bodies it meets, and
 * nothing pushes it.
 */
export interface Mover {
  /** The rules' id for it: `ROCKET.player` for her, an enemy's own id. */
  id: number;
  box: Box;
  /** What it is: the bodies whose membership meets this layer come against it. */
  layer: Layer;
}

/**
 * What a body came against: the level (the floor, the edge, a block), a mover (by its id), or
 * another body.
 */
export type Touched =
  | { kind: 'level' }
  | { kind: 'mover'; id: number }
  | { kind: 'body'; id: number };

/** A body coming against something in a step: the first moment of a contact, not each step of it. */
export interface Touch {
  /** The body's id. */
  id: number;
  touched: Touched;
  /** Where they touched, or the body's middle when the engine gives no point. */
  at: Vec3;
  /** A unit vector from the body into what it touched. */
  normal: Vec3;
  /** How fast it was going into it as the step began, metres a second (never below 0). */
  speed: number;
}

/** A step of the world: every body as it left them (in the order they were added), and what touched. */
export interface BodiesStep {
  bodies: BodyState[];
  /** In order of the bodies' ids. */
  touches: Touch[];
}

/**
 * The physics engine, as the step uses it. Its world holds the level from the start; the step
 * puts bodies in, takes them out, and steps it once a step (`PHYSICS.timestep`).
 */
export interface BodiesPort {
  /** Put a ball into the world. An id already in it is an error. */
  add(spec: BallSpec): void;
  /** Put a rod into the world. An id already in it is an error. */
  addRod(spec: RodSpec): void;
  /** Take a body out of the world. An id not in it is ignored. */
  remove(id: number): void;
  /**
   * Give a body an impulse, newton-seconds, waking it: it goes as much faster as the impulse over
   * its mass, from the next step. An id not in the world is ignored.
   */
  push(id: number, impulse: Vec3): void;
  /**
   * Hold a body pointing `orientation`, its spin stopped: what a rocket's fins do, keeping its nose
   * into its flight. An id not in the world is ignored.
   */
  orient(id: number, orientation: Quat): void;
  /**
   * Where the movers are for the next step: each moves there over the step (one that jumped
   * further than `PHYSICS.teleport` is put there at once), one new is added, one not given is
   * taken out.
   */
  place(movers: readonly Mover[]): void;
  /** Move everything in the world by one step. */
  step(): BodiesStep;
}

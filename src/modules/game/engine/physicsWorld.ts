import type * as Rapier from '@dimforge/rapier3d-compat';
import {
  type BallSpec,
  type BodiesPort,
  type BodiesStep,
  type BodyState,
  cuboidOf,
  EDGE_MEMBERSHIP,
  interactionGroups,
  LEVEL_MEMBERSHIP,
  levelSolids,
  type Mover,
  PHYSICS,
  type RodSpec,
  type Touch,
  type Touched,
} from '@/modules/game/lib/bodies';
import type { Colliders, Vec3 } from '@/modules/game/lib/level';
import type { Quat } from '@/modules/game/lib/vec3';

/**
 * The physics engine: Rapier, loaded once a page, and a world a game, built from its level and
 * moved by the step through `BodiesPort` (`lib/bodies.ts`). It is WebAssembly, so it is loaded
 * with `import()` apart from the engine's own code (the `-compat` build carries its WASM inside
 * its script, so the bundler needs nothing for it), and a world is freed by hand: `dispose()`.
 */

/** Rapier's module, started. */
export type RapierModule = typeof Rapier;

let loading: Promise<RapierModule> | null = null;

/**
 * Rapier, loaded and started: the first call fetches and starts it, every later one gets the
 * same. One that failed is tried again at the next call.
 */
export function loadPhysics(): Promise<RapierModule> {
  if (!loading) {
    const started = import('@dimforge/rapier3d-compat').then(async (module) => {
      await module.init();

      return module as RapierModule;
    });
    started.catch(() => {
      if (loading === started) {
        loading = null;
      }
    });
    loading = started;
  }

  return loading;
}

/**
 * Every collider in the world as Rapier holds it, drawn as lines: two points a segment
 * (`vertices`, three numbers a point) and a colour a point (`colors`, red, green, blue, alpha).
 */
export interface PhysicsLines {
  vertices: Float32Array;
  colors: Float32Array;
}

/** Told every step of the world, as the step was told it. */
export type StepWatcher = (step: BodiesStep) => void;

/** A world of a game's: the port the step moves its bodies through, and what else it is asked. */
export interface PhysicsWorld extends BodiesPort {
  /** How many bodies the world holds besides the level. */
  bodyCount(): number;
  /**
   * Every collider in the world, the level's included, as Rapier holds it (its debug render):
   * for the admin's physics debug view, and for tests that what was taken out is gone. Worked
   * out at each call: nothing of it is kept or paid for otherwise.
   */
  debugLines(): PhysicsLines;
  /**
   * Hear every step of the world from now on (the admin's physics debug view: where bodies
   * touched): `watcher` is told what the step was. Returns what stops it. With none, a step
   * tells no one.
   */
  watch(watcher: StepWatcher): () => void;
  /** Free the world in WebAssembly's memory. After it, using the world is an error. */
  dispose(): void;
}

export interface CreatePhysicsWorldParams {
  /** What the level's solids are built from: its floor, its edge and its blocks. */
  level: Colliders;
}

/** A body in the world, and its one collider. */
interface Held {
  body: Rapier.RigidBody;
  collider: Rapier.Collider;
}

/** A ball in the world, and the drag it takes once it has touched something. */
interface HeldBody extends Held {
  rollingDrag: number;
  /** It has touched something, and is dragged. */
  touched: boolean;
}

/** A mover in the world: its body and collider, and the half size it was made with. */
interface HeldMover extends Held {
  half: Vec3;
}

/** Whether two sizes are one (a box made again only when it changed). */
function sameSize(a: Vec3, b: Vec3): boolean {
  return Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6 && Math.abs(a.z - b.z) < 1e-6;
}

function plain({ x, y, z }: Vec3): Vec3 {
  return { x, y, z };
}

function quatOf({ x, y, z, w }: Quat): Quat {
  return { x, y, z, w };
}

/**
 * A world for a game on `level`, under `PHYSICS`: the level's solids fixed in it
 * (`levelSolids`), stepped at the game's own step. Needs `rapier` started (`loadPhysics`).
 */
export function createPhysicsWorld(
  rapier: RapierModule,
  { level }: CreatePhysicsWorldParams,
): PhysicsWorld {
  const world = new rapier.World({ x: 0, y: -PHYSICS.gravity, z: 0 });
  world.timestep = PHYSICS.timestep;
  world.numSolverIterations = PHYSICS.solverIterations;
  const events = new rapier.EventQueue(true);

  const ground = world.createRigidBody(rapier.RigidBodyDesc.fixed());
  const groupsOf = {
    level: interactionGroups(LEVEL_MEMBERSHIP),
    edge: interactionGroups(EDGE_MEMBERSHIP),
  };
  /** Every collider of the level's, its edge's too, by its handle. */
  const levelColliders = new Set<number>();
  for (const { centre, half, layer } of levelSolids(level)) {
    const collider = world.createCollider(
      rapier.ColliderDesc.cuboid(half.x, half.y, half.z)
        .setTranslation(centre.x, centre.y, centre.z)
        .setFriction(PHYSICS.levelFriction)
        .setRestitution(PHYSICS.levelRestitution)
        .setCollisionGroups(groupsOf[layer]),
      ground,
    );
    levelColliders.add(collider.handle);
  }

  /** The bodies, by the step's id, in the order they were added. */
  const bodies = new Map<number, HeldBody>();
  /** Each body's id, by its collider's handle. */
  const idByCollider = new Map<number, number>();
  /** The movers, by the rules' id, and each one's id by its collider's handle. */
  const movers = new Map<number, HeldMover>();
  const moverByCollider = new Map<number, number>();
  /** The mover each rod never touches (its shooter), by the rod's collider's handle. */
  const ignoring = new Map<number, number>();
  /**
   * The contact hook: a rod and the mover it ignores never touch (no contact, no event); every
   * other pair touches as its layers say. Asked only of pairs with a rod that ignores someone.
   */
  const hooks: Rapier.PhysicsHooks = {
    filterContactPair(first, second) {
      const ignored = (rod: number, other: number) => {
        const mover = ignoring.get(rod);

        return mover !== undefined && moverByCollider.get(other) === mover;
      };

      return ignored(first, second) || ignored(second, first)
        ? null
        : rapier.SolverFlags.COMPUTE_IMPULSE;
    },
    filterIntersectionPair: () => true,
  };
  const watchers = new Set<StepWatcher>();
  let disposed = false;

  function alive() {
    if (disposed) {
      throw new Error('The physics world was disposed.');
    }
  }

  function touchedBy(handle: number): Touched | null {
    if (levelColliders.has(handle)) {
      return { kind: 'level' };
    }
    const mover = moverByCollider.get(handle);
    if (mover !== undefined) {
      return { kind: 'mover', id: mover };
    }
    const id = idByCollider.get(handle);

    return id === undefined ? null : { kind: 'body', id };
  }

  interface ContactParams {
    id: number;
    held: Held;
    other: Rapier.Collider;
    touched: Touched;
    /** Its velocity as the step began. */
    was: Vec3;
  }

  /** The touch of body `id` against `other`: where, along which normal, and how hard. */
  function touchOf({ id, held, other, touched, was }: ContactParams): Touch {
    let normal: Vec3 | null = null;
    let at: Vec3 | null = null;
    world.contactPair(held.collider, other, (manifold, flipped) => {
      const n = manifold.normal();
      // The normal runs from the manifold's first collider to its second: from the body into
      // what it touched, unless Rapier took them the other way round.
      normal = flipped ? { x: -n.x, y: -n.y, z: -n.z } : plain(n);
      const point = manifold.numSolverContacts() > 0 ? manifold.solverContactPoint(0) : null;
      at = point && plain(point);
    });
    const into: Vec3 = normal ?? { x: 0, y: -1, z: 0 };
    const speed = was.x * into.x + was.y * into.y + was.z * into.z;

    return {
      id,
      touched,
      at: at ?? plain(held.body.translation()),
      normal: into,
      speed: Math.max(0, speed),
    };
  }

  function dropMover(id: number) {
    const held = movers.get(id);
    if (held) {
      moverByCollider.delete(held.collider.handle);
      movers.delete(id);
      world.removeRigidBody(held.body);
    }
  }

  function addMover({ id, box, layer }: Mover) {
    const { centre, half } = cuboidOf(box);
    const body = world.createRigidBody(
      rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(centre.x, centre.y, centre.z),
    );
    const collider = world.createCollider(
      rapier.ColliderDesc.cuboid(half.x, half.y, half.z).setCollisionGroups(
        interactionGroups({ is: [layer], meets: ['projectiles'] }),
      ),
      body,
    );
    movers.set(id, { body, collider, half });
    moverByCollider.set(collider.handle, id);
  }

  function stateOf(id: number, { body }: Held): BodyState {
    return {
      id,
      position: plain(body.translation()),
      velocity: plain(body.linvel()),
      orientation: quatOf(body.rotation()),
      spin: plain(body.angvel()),
      asleep: body.isSleeping(),
    };
  }

  interface AddBodyParams {
    spec: BallSpec;
    /** Its collider's shape, at its body's middle. */
    shape: Rapier.ColliderDesc;
    orientation?: Quat;
  }

  /** A dynamic body made from `spec`, its one collider `shape`, put into the world. */
  function addBody({ spec, shape, orientation }: AddBodyParams): Held {
    alive();
    if (bodies.has(spec.id)) {
      throw new Error(`A body with id ${spec.id} is already in the physics world.`);
    }
    const { id, position, velocity, mass, restitution, friction } = spec;
    const made = rapier.RigidBodyDesc.dynamic()
      .setTranslation(position.x, position.y, position.z)
      .setLinvel(velocity.x, velocity.y, velocity.z)
      .setGravityScale(spec.gravityScale)
      .setAngularDamping(spec.angularDamping)
      .setCcdEnabled(spec.ccd);
    const body = world.createRigidBody(orientation ? made.setRotation(orientation) : made);
    const collider = world.createCollider(
      shape
        .setMass(mass)
        .setRestitution(restitution)
        .setFriction(friction)
        // Its own bounce and grip decide (`PHYSICS.levelFriction`, `levelRestitution`).
        .setRestitutionCombineRule(rapier.CoefficientCombineRule.Max)
        .setFrictionCombineRule(rapier.CoefficientCombineRule.Multiply)
        .setCollisionGroups(interactionGroups(spec.membership))
        .setActiveEvents(rapier.ActiveEvents.COLLISION_EVENTS),
      body,
    );
    bodies.set(id, { body, collider, rollingDrag: spec.rollingDrag, touched: false });
    idByCollider.set(collider.handle, id);

    return { body, collider };
  }

  return {
    add(spec: BallSpec) {
      addBody({ spec, shape: rapier.ColliderDesc.ball(spec.radius) });
    },

    addRod(spec: RodSpec) {
      const { radius, halfLength, orientation, ignores } = spec;
      // Rapier's capsule lies along its own y: turned a quarter about x, it lies along z.
      const shape = rapier.ColliderDesc.capsule(
        Math.max(0, halfLength - radius),
        radius,
      ).setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 });
      if (ignores !== null) {
        shape.setActiveHooks(rapier.ActiveHooks.FILTER_CONTACT_PAIRS);
      }
      const { collider } = addBody({ spec, shape, orientation });
      if (ignores !== null) {
        ignoring.set(collider.handle, ignores);
      }
    },

    remove(id) {
      alive();
      const held = bodies.get(id);
      if (!held) {
        return;
      }
      idByCollider.delete(held.collider.handle);
      ignoring.delete(held.collider.handle);
      bodies.delete(id);
      // Its collider goes with it.
      world.removeRigidBody(held.body);
    },

    orient(id, orientation) {
      alive();
      const held = bodies.get(id);
      if (held) {
        held.body.setRotation(orientation, true);
        held.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      }
    },

    push(id, impulse) {
      alive();
      // Rapier divides it by the body's mass, and wakes it.
      bodies.get(id)?.body.applyImpulse(impulse, true);
    },

    place(given) {
      alive();
      const there = new Set<number>();
      for (const mover of given) {
        there.add(mover.id);
        const held = movers.get(mover.id);
        const { centre, half } = cuboidOf(mover.box);
        if (held && sameSize(held.half, half)) {
          const now = held.body.translation();
          const jump = Math.hypot(centre.x - now.x, centre.y - now.y, centre.z - now.z);
          if (jump > PHYSICS.teleport) {
            held.body.setTranslation(centre, true);
          } else {
            held.body.setNextKinematicTranslation(centre);
          }
        } else {
          dropMover(mover.id);
          addMover(mover);
        }
      }
      // A map may lose the entry it is on: the walk goes on with the next.
      for (const id of movers.keys()) {
        if (!there.has(id)) {
          dropMover(id);
        }
      }
    },

    step(): BodiesStep {
      alive();
      const was = new Map<number, Vec3>();
      for (const [id, { body }] of bodies) {
        was.set(id, plain(body.linvel()));
      }
      // The hook is asked only about rods that ignore someone: with none, the plain step.
      world.step(events, ignoring.size > 0 ? hooks : undefined);

      const touches: Touch[] = [];
      events.drainCollisionEvents((first, second, started) => {
        if (!started) {
          return;
        }
        // Each side that is a body touched the other.
        for (const [mine, theirs] of [
          [first, second],
          [second, first],
        ]) {
          const id = idByCollider.get(mine);
          const touched = touchedBy(theirs);
          const held = id === undefined ? undefined : bodies.get(id);
          if (id === undefined || !held || !touched) {
            continue;
          }
          // From its first touch on it is on something: rolling, sliding or bouncing low.
          if (!held.touched) {
            held.touched = true;
            held.body.setLinearDamping(held.rollingDrag);
          }
          touches.push(
            touchOf({
              id,
              held,
              other: world.getCollider(theirs),
              touched,
              was: was.get(id) ?? { x: 0, y: 0, z: 0 },
            }),
          );
        }
      });
      // The engine's order of events is its own: told back in the bodies' order.
      touches.sort((a, b) => a.id - b.id);

      const stepped: BodiesStep = {
        bodies: [...bodies].map(([id, held]) => stateOf(id, held)),
        touches,
      };
      for (const watcher of watchers) {
        watcher(stepped);
      }

      return stepped;
    },

    bodyCount: () => bodies.size,

    debugLines() {
      alive();
      const { vertices, colors } = world.debugRender();

      return { vertices, colors };
    },

    watch(watcher) {
      watchers.add(watcher);

      return () => {
        watchers.delete(watcher);
      };
    },

    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      watchers.clear();
      bodies.clear();
      idByCollider.clear();
      ignoring.clear();
      movers.clear();
      moverByCollider.clear();
      events.free();
      world.free();
    },
  };
}

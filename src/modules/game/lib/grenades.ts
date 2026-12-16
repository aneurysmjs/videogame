import type {
  BallSpec,
  BodiesPort,
  BodyState,
  Membership,
  Mover,
  Touch,
  Touched,
} from '@/modules/game/lib/bodies';
import type { BlastTuning, Burst, Shooter } from '@/modules/game/lib/explosions';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import { rayEntersBox } from '@/modules/game/lib/ray';
import { ROCKET } from '@/modules/game/lib/rockets';
import { muzzleFor } from '@/modules/game/lib/shooting';
import {
  add,
  facingAlong,
  length,
  lerp,
  type Quat,
  scale,
  sub,
  unit,
  ZERO,
} from '@/modules/game/lib/vec3';
import type { Hold } from '@/modules/game/lib/weapon';

/**
 * Grenades, a grenade launcher's shells: thrown in an arc that lands where the crosshair is, then
 * moved by the physics engine (Rapier, through `BodiesPort`), so they fall, bounce, roll and come
 * to rest as bodies do. The rules keep a plain copy of each, as the world left it, count its fuse
 * down and decide when it bursts. Its blast is the explosions' (`lib/explosions.ts`), as a
 * rocket's is.
 *
 * A grenade's life: made by a shot (`created`: not in the world yet), put into the world as the
 * step's grenades fly (`active`), then burst, or lost, exactly once: taken out of the world and
 * out of the state in that same step, so nothing of it can burst again.
 */

/** When a grenade goes off. */
export type Detonation = 'impact' | 'bounce' | 'timed';

export const DETONATIONS: readonly Detonation[] = ['impact', 'bounce', 'timed'];

/**
 * What makes a weapon a grenade launcher, and what its grenades do: how often it fires, the ball
 * each is in the world, when it goes off, and its blast (`BlastTuning`, as a rocket's). It is thrown
 * at its weapon's `speed`, and its weapon's `damage` is what a square hit adds to the blast.
 */
export interface GrenadeTuning extends BlastTuning {
  /** Seconds after a grenade before the next can go. */
  cooldown: number;
  /** Seconds from the shot to the burst, whatever it touched or did not. */
  fuse: number;
  /**
   * `impact`: it bursts on the first thing it touches. `bounce`: it bounces off the level and
   * bursts on someone it touches, or as its fuse runs out. `timed`: it bounces off everything and
   * bursts as its fuse runs out.
   */
  detonation: Detonation;
  /** Metres: the ball it is in the world. */
  radius: number;
  /** Kilograms. */
  mass: number;
  /** How much of its speed into what it hits it keeps, bouncing off: 0 none, 1 all. */
  restitution: number;
  /** How it grips what it rolls or slides on. */
  friction: number;
  /** How much of the world's gravity pulls it: its arc is worked out with the same. */
  gravityScale: number;
  /** How quickly its spin dies away, a second: what stops it turning. */
  spinDamping: number;
  /** How quickly its going dies away once it has landed, a second: what brings it to rest. */
  rollingDrag: number;
  /**
   * How much of her velocity over the floor it carries off: 0 keeps the arc on the crosshair
   * whatever she does, 1 adds all of it.
   */
  inherit: number;
}

/** Every grenade launcher's grenades, by its weapon's id. */
export type GrenadeTunings = Record<string, GrenadeTuning>;

/**
 * What of a grenade launcher's grenades the editor changes (`Tuning.grenades`, its rows
 * `TUNING_FIELDS.grenades`): how often, the fuse, the bounce and the blast. The ball as the
 * physics engine moves it (its size, weight, grip, spin and drag), what it carries off of her
 * going, and when it goes off (`detonation`, not a number) are its file's alone.
 */
export const GRENADE_SETTINGS = [
  'cooldown',
  'fuse',
  'restitution',
  'blastRadius',
  'blastDamage',
  'edgeDamage',
  'blastPush',
  'knockback',
] as const satisfies readonly (keyof GrenadeTuning)[];

export type GrenadeSettings = Pick<GrenadeTuning, (typeof GRENADE_SETTINGS)[number]>;

/** Every grenade launcher's settings, by its weapon's id. */
export type GrenadeSettingTunings = Record<string, GrenadeSettings>;

/** The settings the editor changes, of `grenade`. */
export function grenadeSettingsOf(grenade: GrenadeTuning): GrenadeSettings {
  return Object.fromEntries(
    GRENADE_SETTINGS.map((key) => [key, grenade[key]]),
  ) as unknown as GrenadeSettings;
}

export const GRENADE = {
  /**
   * Under this height a grenade is lost (on a level of boxes nothing lets one through): taken
   * out of the world, and nothing bursts.
   */
  lost: -5,
  /** Metres a second: a knock against what it does not burst on, softer than this, is not heard. */
  knockSpeed: 1.5,
  /**
   * Metres up the arc from the muzzle that the weapon is pointed at, so it is drawn pointing the
   * way the grenade leaves, not at the crosshair under the arc.
   */
  aimAlong: 10,
  /** Points a second of flight an arc is worked out with (`arcAhead`). */
  arcSteps: 30,
} as const;

/** `created`: made by a shot, not yet in the world. `active`: in the world, moved by it. */
export type GrenadePhase = 'created' | 'active';

/** A grenade, as the world left it at the end of the last step. */
export interface Grenade {
  id: number;
  /** The weapon that fired it: what it does (`GrenadeTuning`) and how it looks. */
  weapon: string;
  /** Who fired it: it never meets them, or anyone on their side (`grenadeMembership`). */
  by: Shooter;
  phase: GrenadePhase;
  /** Where its middle is. */
  position: Vec3;
  velocity: Vec3;
  orientation: Quat;
  /** Radians a second about each axis. */
  spin: Vec3;
  /** Seconds left on its fuse. */
  fuse: number;
  /** At rest, and no longer moved until something wakes it. */
  asleep: boolean;
  /**
   * One of a salvo's, still on its arc (it has touched nothing): the blasts of its shooter's own
   * grenades do not push it, or the first to burst would throw the next ones off theirs.
   */
  steady: boolean;
}

/** The grenades in flight (or rolling, or at rest), everyone's. */
export interface Grenades {
  flying: readonly Grenade[];
  nextId: number;
}

export const NO_GRENADES: Grenades = { flying: [], nextId: 1 };

export interface LobParams {
  from: Vec3;
  to: Vec3;
  /** Metres a second it leaves at. */
  speed: number;
  /** Metres a second², down: what pulls it in flight. */
  gravity: number;
}

/**
 * The velocity that sends a grenade from `from` to land on `to` at `speed` under `gravity`: of
 * the two arcs that reach it, the low one (quicker, and flatter). One out of reach is sent at
 * 45°, its longest, toward it, and falls short; one straight over or under is sent straight at it.
 */
export function lobVelocity({ from, to, speed, gravity }: LobParams): Vec3 {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const across = Math.hypot(dx, dz);

  if (across < 1e-6 || gravity <= 0) {
    return scale(unit(sub(to, from)) ?? { x: 0, y: 1, z: 0 }, speed);
  }

  const rise = to.y - from.y;
  const v2 = speed * speed;
  const root = v2 * v2 - gravity * (gravity * across * across + 2 * rise * v2);
  const angle = root >= 0 ? Math.atan((v2 - Math.sqrt(root)) / (gravity * across)) : Math.PI / 4;
  const flat = speed * Math.cos(angle);

  return { x: (dx / across) * flat, y: speed * Math.sin(angle), z: (dz / across) * flat };
}

export interface LobShotParams {
  /** Where the shooter stands. */
  feet: Vec3;
  /** Where it is meant to land: what the crosshair is on. */
  target: Vec3;
  hold: Hold;
  speed: number;
  gravity: number;
}

/** A grenade shot: where it leaves, how fast, and where the weapon points as it does. */
export interface LobShot {
  origin: Vec3;
  velocity: Vec3;
  /** A point up the arc, along the barrel: the weapon is drawn pointing at it. */
  aim: Vec3;
}

/**
 * A grenade shot at `target`: the weapon is pointed up the arc (so the muzzle it leaves from is
 * where the drawn weapon's is), and the velocity from there lands it on `target`.
 */
export function lobShot({ feet, target, hold, speed, gravity }: LobShotParams): LobShot {
  const first = muzzleFor(feet, target, hold);
  const up = unit(lobVelocity({ from: first, to: target, speed, gravity })) ?? {
    x: 0,
    y: 1,
    z: 0,
  };
  const aim = add(first, up, GRENADE.aimAlong);
  const origin = muzzleFor(feet, aim, hold);

  return { origin, velocity: lobVelocity({ from: origin, to: target, speed, gravity }), aim };
}

export interface ArcAheadParams {
  from: Vec3;
  velocity: Vec3;
  /** Metres a second², down. */
  gravity: number;
  /** What it would meet. */
  blocks: readonly Box[];
  /** Seconds of flight, at most. */
  seconds: number;
}

/**
 * Where a grenade going at `velocity` from `from` would go with nothing but its weight on it: its
 * arc for `seconds` of flight, up to the first block it would meet or the floor. Only a
 * prediction, drawn (the salvo's preview, the physics debug view): the physics engine flies it.
 */
export function arcAhead({ from, velocity, gravity, blocks, seconds }: ArcAheadParams): Vec3[] {
  const steps = Math.round(seconds * GRENADE.arcSteps);
  const points = [from];

  for (let step = 1; step <= steps; step += 1) {
    const t = step / GRENADE.arcSteps;
    const next = {
      x: from.x + velocity.x * t,
      y: from.y + velocity.y * t - (gravity * t * t) / 2,
      z: from.z + velocity.z * t,
    };
    const last = points[points.length - 1];
    const floored = next.y <= 0;
    // Down to the floor, it stops where it crosses it.
    const to = floored ? lerp(last, next, last.y / (last.y - next.y)) : next;

    const way = sub(to, last);
    const far = length(way);
    const ahead = unit(way);
    const met = ahead
      ? Math.min(far, ...blocks.map((block) => rayEntersBox(last, ahead, block) ?? Infinity))
      : far;
    if (ahead && met < far) {
      points.push(add(last, ahead, met));
      break;
    }
    points.push(to);
    if (floored) {
      break;
    }
  }

  return points;
}

export interface LaunchGrenadeParams {
  /** The muzzle it leaves from. */
  from: Vec3;
  velocity: Vec3;
  weapon: string;
  by: Shooter;
  /** Seconds on its fuse. */
  fuse: number;
  /** It is one of a salvo's (`Grenade.steady`): not, unless given. */
  steady?: boolean;
}

/** A grenade made by a shot: it goes into the world as the step's grenades fly. */
export function launchGrenade(
  state: Grenades,
  { from, velocity, weapon, by, fuse, steady = false }: LaunchGrenadeParams,
): Grenades {
  const grenade: Grenade = {
    id: state.nextId,
    weapon,
    by,
    phase: 'created',
    position: from,
    velocity,
    orientation: facingAlong(unit(velocity) ?? { x: 0, y: 0, z: 1 }),
    spin: ZERO,
    fuse,
    asleep: false,
    steady,
  };

  return { flying: [...state.flying, grenade], nextId: state.nextId + 1 };
}

/**
 * What a grenade meets in the world: the level, and the other side. Never its own side, so it
 * never meets who fired it as it leaves the muzzle; nor the other grenades.
 */
export function grenadeMembership(by: Shooter): Membership {
  return {
    is: ['projectiles'],
    meets: ['level', by === ROCKET.player ? 'enemies' : 'player'],
  };
}

/** Whether a grenade set to go off as `detonation` says bursts on touching `touched`. */
export function burstsOn(detonation: Detonation, touched: Touched): boolean {
  switch (detonation) {
    case 'impact':
      return true;
    case 'bounce':
      return touched.kind === 'mover';
    case 'timed':
      return false;
  }
}

/** Grenade `grenade` as the ball it is put into the world as. */
export function ballOf(grenade: Grenade, tuning: GrenadeTuning): BallSpec {
  return {
    id: grenade.id,
    position: grenade.position,
    velocity: grenade.velocity,
    radius: tuning.radius,
    mass: tuning.mass,
    restitution: tuning.restitution,
    friction: tuning.friction,
    gravityScale: tuning.gravityScale,
    angularDamping: tuning.spinDamping,
    rollingDrag: tuning.rollingDrag,
    membership: grenadeMembership(grenade.by),
    // It flies at tens of metres a second, several times its size a step.
    ccd: true,
  };
}

/** A grenade knocking against something it did not burst on: heard as the pieces' knocks are. */
export interface GrenadeKnock {
  at: Vec3;
  /** Metres a second it came in at. */
  speed: number;
  /** Kilograms. */
  mass: number;
}

export interface FlyGrenadesParams {
  /** The physics engine's world. */
  port: BodiesPort;
  dt: number;
  /** Every grenade launcher's grenades, by its weapon's id. */
  tunings: Readonly<GrenadeTunings>;
  /** The player and the enemies up, where the step has them now: what a grenade can hit. */
  movers: readonly Mover[];
}

/** The grenades after a step, those that burst in it, and the knocks of those that did not. */
export interface GrenadesStep {
  state: Grenades;
  bursts: Burst[];
  knocks: GrenadeKnock[];
}

/** The touches of each body in a step, by its id. */
function touchesById(touches: readonly Touch[]): Map<number, Touch[]> {
  const byId = new Map<number, Touch[]>();
  for (const touch of touches) {
    byId.set(touch.id, [...(byId.get(touch.id) ?? []), touch]);
  }

  return byId;
}

/**
 * One fixed step of the grenades: those made since the last go into the world, the movers are
 * put where the step has them, and the world is stepped (once, here, for the whole game). Then
 * each grenade, as the world left it, has its fuse counted down, and bursts where it is when its
 * fuse runs out or it touched what it bursts on (`burstsOn`), the one it touched if a mover
 * (`Burst.struck`). One that bursts, is lost under the floor, or whose weapon is gone is taken
 * out of the world at once: it bursts once at most.
 */
export function flyGrenades(
  state: Grenades,
  { port, dt, tunings, movers }: FlyGrenadesParams,
): GrenadesStep {
  for (const grenade of state.flying) {
    const tuning = tunings[grenade.weapon];
    if (grenade.phase === 'created' && tuning) {
      port.add(ballOf(grenade, tuning));
    }
  }
  port.place(movers);
  const stepped = port.step();
  const bodies = new Map<number, BodyState>(stepped.bodies.map((body) => [body.id, body]));
  const touches = touchesById(stepped.touches);

  const flying: Grenade[] = [];
  const bursts: Burst[] = [];
  const knocks: GrenadeKnock[] = [];
  for (const grenade of state.flying) {
    const tuning = tunings[grenade.weapon];
    const body = bodies.get(grenade.id);

    if (!tuning || !body || body.position.y < GRENADE.lost) {
      port.remove(grenade.id);
      continue;
    }

    // Counted down a step at a time, it would stop a hair over 0.
    const fuse = grenade.fuse - dt < 1e-6 ? 0 : grenade.fuse - dt;
    const its = touches.get(grenade.id) ?? [];
    const hit = its.find(({ touched }) => burstsOn(tuning.detonation, touched));

    if (hit || fuse === 0) {
      port.remove(grenade.id);
      bursts.push({
        // Where the world left it: on this side of what it hit, never in it.
        at: body.position,
        weapon: grenade.weapon,
        by: grenade.by,
        struck: hit?.touched.kind === 'mover' ? hit.touched.id : null,
      });
      continue;
    }

    for (const { at, speed } of its) {
      if (speed >= GRENADE.knockSpeed) {
        knocks.push({ at, speed, mass: tuning.mass });
      }
    }
    flying.push({
      ...grenade,
      phase: 'active',
      position: body.position,
      velocity: body.velocity,
      orientation: body.orientation,
      spin: body.spin,
      fuse,
      asleep: body.asleep,
      steady: grenade.steady && its.length === 0,
    });
  }

  return { state: { ...state, flying }, bursts, knocks };
}

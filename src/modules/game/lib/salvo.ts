import { groundBelow } from '@/modules/game/lib/explosionLook';
import { chance } from '@/modules/game/lib/hash';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import type { Trigger } from '@/modules/game/lib/shooting';
import { lerp, sub, unit } from '@/modules/game/lib/vec3';

/**
 * A charged salvo, as pure functions: the trigger held moves a circle away from her, and letting
 * go of it sends grenades one after another over that circle. It is the weapon's behaviour, kept
 * apart from what the weapon fires, as its magazine is (`lib/magazine.ts`): the step tells it
 * whether the weapon may fire, and it says what the weapon is on and when a grenade goes
 * (`stepSalvo`); the step lobs each with the launcher's own arc, round and cooldown.
 *
 * Idle, charging, firing, and idle again: the cooldown after a salvo is the launcher's own (its
 * record's `cooldown`, `lib/weaponState.ts`), and no charge begins before it is over. Everything it decides
 * comes from the trigger, the aim and the state: where the circle is, how many grenades go and
 * where each lands are never told to it. So whoever runs the step (the page, or a server given the
 * same trigger and aim) works out the same salvo.
 */

/** What makes a grenade launcher charge a salvo, and what the salvo is. */
export interface SalvoTuning {
  /** Metres from her to the circle's middle as the trigger is pulled: a tap sends it there. */
  minRange: number;
  /** Metres to it once fully charged: never further, however long it is held. */
  maxRange: number;
  /** Seconds the trigger is held for the circle to go from the one to the other. */
  chargeDuration: number;
  /** Metres: the circle every grenade is aimed inside. */
  radius: number;
  /** Grenades in a salvo: fewer when the magazine holds fewer. */
  count: number;
  /** Seconds from one grenade of a salvo to the next. */
  interval: number;
}

/** Every salvo, by its weapon's id: only the weapons that charge one. */
export type SalvoTunings = Record<string, SalvoTuning>;

/** Nothing charged and nothing on its way out. */
export interface IdleSalvo {
  phase: 'idle';
}

/** The trigger is held: the circle moves away from her. */
export interface ChargingSalvo {
  phase: 'charging';
  /** Seconds it has been held. */
  elapsed: number;
  /** The circle's middle, on the ground. */
  center: Vec3;
}

/** Let go of: the grenades leave one after another. */
export interface FiringSalvo {
  phase: 'firing';
  /** The circle's middle, where it was as she let go. */
  center: Vec3;
  /** Where each grenade is aimed, worked out once as she let go. */
  impacts: readonly Vec3[];
  /** How many have left. */
  sent: number;
  /** Seconds until the next leaves. */
  wait: number;
}

export type Salvo = IdleSalvo | ChargingSalvo | FiringSalvo;

export const NO_SALVO: Salvo = { phase: 'idle' };

export const SALVO = {
  /** Metres inside the map's edge the circle's middle and every impact stay. */
  edge: 0.5,
  /** Radians from one impact to the next: the golden angle, which never lines two up. */
  turn: Math.PI * (3 - Math.sqrt(5)),
} as const;

/** How far a charge held `elapsed` seconds has gone, 0 to 1. */
export function chargeShare(elapsed: number, { chargeDuration }: SalvoTuning): number {
  return chargeDuration > 0 ? Math.min(1, Math.max(0, elapsed / chargeDuration)) : 1;
}

/** Metres from her to the circle after `elapsed` seconds of charge. */
export function rangeAt(elapsed: number, tuning: SalvoTuning): number {
  const { minRange, maxRange } = tuning;

  // A range tuned the wrong way round stays at its nearest.
  return minRange + Math.max(0, maxRange - minRange) * chargeShare(elapsed, tuning);
}

/** The line she looks along: from the camera, through the crosshair. */
export interface SightLine {
  origin: Vec3;
  /** A unit vector. */
  direction: Vec3;
}

/** The ground a salvo falls on: how far the floor goes, and what stands on it. */
export interface Ground {
  halfExtent: number;
  blocks: readonly Box[];
}

/** The ground's height at (x, z): the top of the highest block there, else the floor. */
export function groundAt(x: number, z: number, blocks: readonly Box[]): number {
  return groundBelow({ x, y: Infinity, z }, blocks);
}

export interface TargetAheadParams {
  /** Where she stands. */
  feet: Vec3;
  sight: SightLine;
  /** Metres over the floor from her to the target. */
  range: number;
  ground: Ground;
}

/**
 * The point on the ground `range` metres from her, straight ahead as the camera looks: on the
 * vertical line through the crosshair, however high or low it looks. The camera is over her
 * shoulder, so it is where the line it looks along is that far from her, not a point straight
 * ahead of her feet. Nearer, on the same way from her, where the map ends first.
 */
export function targetAhead({ feet, sight, range, ground }: TargetAheadParams): Vec3 {
  // The camera's tilt never lets it look straight up or down.
  const ahead = unit({ ...sight.direction, y: 0 }) ?? { x: 0, y: 0, z: 1 };
  const from = { x: sight.origin.x - feet.x, z: sight.origin.z - feet.z };
  // Along the line from the camera: first level with her, then on until it is `range` from her.
  const level = -(from.x * ahead.x + from.z * ahead.z);
  const beside = Math.hypot(from.x + ahead.x * level, from.z + ahead.z * level);
  const along = level + Math.sqrt(Math.max(0, range * range - beside * beside));
  const way = unit({ x: from.x + ahead.x * along, y: 0, z: from.z + ahead.z * along }) ?? ahead;

  const edge = Math.max(0, ground.halfExtent - SALVO.edge);
  const room = (at: number, going: number) =>
    Math.abs(going) < 1e-9 ? Infinity : Math.max(0, (Math.sign(going) * edge - at) / going);
  const reach = Math.min(range, room(feet.x, way.x), room(feet.z, way.z));
  const x = feet.x + way.x * reach;
  const z = feet.z + way.z * reach;

  return { x, y: groundAt(x, z, ground.blocks), z };
}

export interface ImpactPointsParams {
  /** Where she stands: the nearest to her comes first. */
  feet: Vec3;
  center: Vec3;
  radius: number;
  count: number;
  /** What the pattern's turn is rolled from: the same numbers, the same points. */
  roll: readonly number[];
  ground: Ground;
}

/**
 * Where each of `count` grenades is aimed: spread evenly over the circle, one by its middle and
 * each further out, a golden angle on from the last (a sunflower's seeds), so any number of them
 * covers it and none is outside it. The whole pattern is turned by a roll, so two salvos are not
 * the same. The nearest to her comes first: a nearer one flies for less, so sent after a further
 * one it would catch it up, and the two would burst together.
 */
export function impactPoints({
  feet,
  center,
  radius,
  count,
  roll,
  ground,
}: ImpactPointsParams): Vec3[] {
  const turned = chance(roll) * 2 * Math.PI;
  const edge = Math.max(0, ground.halfExtent - SALVO.edge);
  const inside = (value: number) => Math.min(edge, Math.max(-edge, value));
  const away = ({ x, z }: Vec3) => Math.hypot(x - feet.x, z - feet.z);

  const points = Array.from({ length: count }, (_, n): Vec3 => {
    const out = radius * Math.sqrt((n + 0.5) / count);
    const angle = turned + n * SALVO.turn;
    const x = inside(center.x + Math.cos(angle) * out);
    const z = inside(center.z + Math.sin(angle) * out);

    return { x, y: groundAt(x, z, ground.blocks), z };
  });

  return points.sort((a, b) => away(a) - away(b));
}

export interface StepSalvoParams {
  tuning: SalvoTuning;
  trigger: Trigger;
  /** The weapon can fire at all: it has a round and is not reloading. */
  able: boolean;
  /** Its cooldown is over: a charge begins only then. */
  rested: boolean;
  /** Grenades it can send: the rounds left in its magazine. */
  rounds: number;
  feet: Vec3;
  sight: SightLine;
  ground: Ground;
  /** What this salvo's pattern is rolled from (`impactPoints`). */
  roll: readonly number[];
  dt: number;
}

/** A salvo after a step, and what the weapon does in it. */
export interface SalvoStep {
  salvo: Salvo;
  /** What the weapon is on: the circle's middle, or where a grenade goes; `null` while idle. */
  target: Vec3 | null;
  /** A grenade leaves for `target` in this step. */
  fires: boolean;
}

const IDLE: SalvoStep = { salvo: NO_SALVO, target: null, fires: false };

/** The next grenade of a salvo, if it is time for it: one a step at most. */
function fireNext(salvo: FiringSalvo, { tuning, dt }: StepSalvoParams): SalvoStep {
  const { impacts, sent, wait } = salvo;
  const target = impacts[sent];

  // Counted down a step at a time, it would stop a hair over 0.
  if (wait > 1e-6) {
    return { salvo: { ...salvo, wait: wait - dt }, target, fires: false };
  }

  return {
    salvo:
      sent + 1 < impacts.length
        ? { ...salvo, sent: sent + 1, wait: wait + tuning.interval - dt }
        : NO_SALVO,
    target,
    fires: true,
  };
}

/**
 * One fixed step of a salvo. Idle, a trigger pulled (or still held as the cooldown ends) begins a
 * charge. Charging, the circle goes out while the trigger is held, and stays at its furthest; let
 * go of, the circle and every impact are settled there and then, and the first grenade leaves in
 * that step. A trigger taken away rather than let go of (`Trigger.released`) calls the charge off.
 * Firing, the trigger does nothing: the grenades leave `interval` apart until the last, whatever
 * she does, so one salvo is never two. A weapon that can no longer fire drops it, charge or salvo.
 */
export function stepSalvo(salvo: Salvo, params: StepSalvoParams): SalvoStep {
  const { tuning, trigger, able, rested, rounds, feet, sight, ground, roll, dt } = params;

  if (!able || rounds < 1) {
    return IDLE;
  }
  if (salvo.phase === 'firing') {
    return fireNext(salvo, params);
  }

  const begins = salvo.phase === 'idle' && rested && (trigger.held || trigger.pressed);
  if (salvo.phase === 'idle' && !begins) {
    return IDLE;
  }
  if (!begins && !trigger.held && !trigger.released) {
    return IDLE;
  }

  const elapsed = salvo.phase === 'charging' ? salvo.elapsed + (trigger.held ? dt : 0) : 0;
  const center = targetAhead({ feet, sight, range: rangeAt(elapsed, tuning), ground });

  if (trigger.released && !trigger.held) {
    const impacts = impactPoints({
      feet,
      center,
      radius: tuning.radius,
      count: Math.min(tuning.count, rounds),
      roll,
      ground,
    });

    return fireNext({ phase: 'firing', center, impacts, sent: 0, wait: 0 }, params);
  }

  return { salvo: { phase: 'charging', elapsed, center }, target: center, fires: false };
}

/** The grenade a charge would send now, as it would leave: what its arc is drawn from. */
export interface ShownLob {
  from: Vec3;
  velocity: Vec3;
  /** Metres a second², down: what pulls it in flight. */
  gravity: number;
  /** Seconds it flies at most: its fuse. */
  seconds: number;
}

/** Where a charge would be planted (`plantSpot`, `lib/planted.ts`): its surface, and whether it may. */
export interface ShownSpot {
  /** The surface's normal there, a unit vector. */
  normal: Vec3;
  /** She may plant it there now. */
  may: boolean;
}

/**
 * What she aims, to draw: a salvo's circle, and while it charges the arc a grenade would fly to it;
 * or the arc of a grenade she is about to throw by hand (`lib/throw.ts`), which has no circle; or the
 * spot of a charge she is about to plant (`lib/planted.ts`), which has neither.
 */
export interface Targeting {
  /** The weapon aimed: it is drawn in its colours. */
  weapon: string;
  /** The circle's middle; for a throw, where the grenade first lands. */
  center: Vec3;
  /** Metres: the circle's; 0 for a throw. */
  radius: number;
  /**
   * How far it has charged, 0 to 1: 1 once it is on its way. For a throw, how much of its fuse has
   * burnt in her hand.
   */
  charge: number;
  /** `null` once she has let go: the grenades themselves show the way. None for a plant. */
  lob: ShownLob | null;
  /** The spot a charge she plants would go on, at `center`: only for a weapon she plants. */
  spot?: ShownSpot;
}

/** A salvo drawn between two steps: `alpha` of the way from `before` to `now`. */
export function targetingBetween(
  before: Targeting | null,
  now: Targeting,
  alpha: number,
): Targeting {
  if (!before) {
    return now;
  }

  return {
    ...now,
    center: lerp(before.center, now.center, alpha),
    charge: before.charge + (now.charge - before.charge) * alpha,
    lob:
      before.lob && now.lob
        ? {
            ...now.lob,
            from: lerp(before.lob.from, now.lob.from, alpha),
            velocity: lerp(before.lob.velocity, now.lob.velocity, alpha),
          }
        : now.lob,
  };
}

/** Points `spacing` metres apart along `points`, the first `start` metres from their beginning. */
export function pointsAlong(points: readonly Vec3[], spacing: number, start: number): Vec3[] {
  const along: Vec3[] = [];
  let next = start;

  points.slice(1).forEach((to, n) => {
    const from = points[n];
    const way = sub(to, from);
    const far = Math.hypot(way.x, way.y, way.z);

    while (next <= far && far > 0) {
      along.push(lerp(from, to, next / far));
      next += spacing;
    }
    next -= far;
  });

  return along;
}

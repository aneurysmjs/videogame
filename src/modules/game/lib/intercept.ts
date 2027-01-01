import {
  type AmmoUse,
  type Drone,
  type DroneInterceptor,
  type DroneKind,
  droneKindOf,
  type DroneKinds,
  type DroneOwner,
  type DroneTuning,
  type InterceptorKind,
  middleOf,
  unknownKind,
} from '@/modules/game/lib/drones';
import type { Grenades } from '@/modules/game/lib/grenades';
import type { AmmoCount, SquadAmmo } from '@/modules/game/lib/hud';
import { withoutProjectile } from '@/modules/game/lib/inFlight';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import { clearLine } from '@/modules/game/lib/ray';
import { rocketBody, type Rockets } from '@/modules/game/lib/rockets';
import { isPlayer } from '@/modules/game/lib/seats';
import type { Flight } from '@/modules/game/lib/shooting';
import { dot, length, sub } from '@/modules/game/lib/vec3';

/**
 * What her drones stop of what is fired at her, as plain data plus pure functions: the rule of a
 * type's `interceptors` (`lib/drones.ts`), each a slot of its file.
 *
 * - **Two kinds of interceptor**: `bullets` stops shots that fly (the enemies' bolts, `Flight`s),
 *   `projectiles` what a launcher fired (a rocket or a grenade, bodies in the physics engine's
 *   world). A type has none, one or both.
 * - **Each has ammo of its own**, a drone's own count (`Drone.ammo`): its type's `bulletAmmo` or
 *   `projectileAmmo`, as tuned now, less what that drone has spent. A stop spends one. One comes
 *   back every `bulletRecharge` or `projectileRecharge` seconds (0: none does), and a drone just
 *   made has all of it.
 * - **What it stops**: an enemy's, within its type's `interceptRange` of the drone, with nothing
 *   solid between them; a bolt only while it is still coming at her (one that has gone by is let
 *   go). One a step for each interceptor of each drone, the one nearest her first, the drones in
 *   lane order, and never the same thing twice. Never while she is down, nor by a drone lifting
 *   her.
 * - **What is stopped is gone**: a bolt hits nothing, and a rocket or a grenade bursts nowhere, as
 *   when the laser cuts one. The step takes them out of the game and of the physics engine's
 *   world (`withoutStopped`, `bodiesStopped`), and keeps each stop a moment to be drawn
 *   (`Interceptions`).
 */

export const INTERCEPT = {
  /** Seconds a stop is kept, to be drawn (`engine/drones.ts`). Nothing in the rules reads it. */
  shown: 0.25,
} as const;

/** What a drone may stop: an enemy's bolt in flight, rocket or grenade. */
export type ThreatKind = 'bolt' | 'rocket' | 'grenade';

/** Something fired at her, in flight now. */
export interface Threat {
  what: ThreatKind;
  /** Its id among those of its kind: a bolt's among its flight's. */
  id: number;
  /** A bolt's flight: the type of enemy that fired it. `null` for a rocket or a grenade. */
  flight: string | null;
  position: Vec3;
  /** Metres a second. */
  velocity: Vec3;
}

/** Everything in flight that was fired by someone: what the threats to her are among. */
export interface Incoming {
  /** The enemies' bolts, by the type that fired them (`GameState.bolts`). */
  bolts: Readonly<Record<string, Flight>>;
  /** Everyone's rockets: hers are no threat to her drones. */
  rockets: Rockets;
  /** Everyone's grenades: hers are no threat either. */
  grenades: Grenades;
}

/**
 * The threats to her among what is in flight: every bolt, every enemy's rocket that is still live
 * (a dud tumbling has no blast left to stop), and every enemy's grenade. In a fixed order: the
 * bolts type by type as given, then the rockets, then the grenades.
 */
export function threatsOf({ bolts, rockets, grenades }: Incoming): Threat[] {
  return [
    ...Object.entries(bolts).flatMap(([flight, { projectiles }]) =>
      projectiles.map(({ id, position, velocity }): Threat => ({
        what: 'bolt',
        id,
        flight,
        position,
        velocity,
      })),
    ),
    ...rockets.flying
      .filter(({ by, dud }) => !isPlayer(by) && dud === null)
      .map(({ id, position, velocity }): Threat => ({
        what: 'rocket',
        id,
        flight: null,
        position,
        velocity,
      })),
    ...grenades.flying
      .filter(({ by }) => !isPlayer(by))
      .map(({ id, position, velocity }): Threat => ({
        what: 'grenade',
        id,
        flight: null,
        position,
        velocity,
      })),
  ];
}

/** An interceptor's ammo as its type has it, as tuned: how much, and how fast one comes back. */
export interface AmmoSupply {
  /** How many it stops with all of it. */
  ammo: number;
  /** Seconds it takes to get one back. 0: none comes back. */
  recharge: number;
}

/** The ammo of `interceptor` on a type tuned `tuning`: its own two settings. */
export function supplyOf(interceptor: DroneInterceptor, tuning: DroneTuning): AmmoSupply {
  switch (interceptor.kind) {
    case 'bullets':
      return { ammo: tuning.bulletAmmo, recharge: tuning.bulletRecharge };
    case 'projectiles':
      return { ammo: tuning.projectileAmmo, recharge: tuning.projectileRecharge };
    default:
      return unknownKind(interceptor);
  }
}

/** Whether `interceptor` is what stops `threat`. */
function stops(interceptor: DroneInterceptor, threat: Threat): boolean {
  switch (interceptor.kind) {
    case 'bullets':
      return threat.what === 'bolt';
    case 'projectiles':
      return threat.what === 'rocket' || threat.what === 'grenade';
    default:
      return unknownKind(interceptor);
  }
}

/** How many an interceptor that has used `use` of `supply` can still stop. */
export function ammoLeft(use: AmmoUse, supply: AmmoSupply): number {
  return Math.max(0, supply.ammo - use.spent);
}

/**
 * Seconds: what a recharge, a step's length added to it a step at a time, may be short of the
 * whole number of steps it is (as a rocket's age is, `lib/rockets.ts`): one comes back by the step.
 */
const ROUNDING = 1e-9;

export interface RechargeParams {
  supply: AmmoSupply;
  /** Seconds: the fixed step. */
  dt: number;
}

/**
 * An interceptor's ammo a step on: with some spent, it recharges, and each `recharge` seconds one
 * comes back. With a recharge of 0 none does. One whose ammo was tuned down under what it had spent
 * has only that much to get back. Returns `use` itself when nothing changed.
 */
export function rechargeAmmo(use: AmmoUse, { supply, dt }: RechargeParams): AmmoUse {
  const spent = Math.min(use.spent, Math.max(0, supply.ammo));
  const idle = spent === 0 || supply.recharge <= 0;

  if (idle) {
    return spent === use.spent && use.recharged === 0 ? use : { spent, recharged: 0 };
  }

  const recharged = use.recharged + dt;
  const back = Math.min(spent, Math.floor((recharged + ROUNDING) / supply.recharge));
  const left = spent - back;

  return {
    spent: left,
    recharged: left === 0 ? 0 : Math.max(0, recharged - back * supply.recharge),
  };
}

/** A drone stopped something: which drone, with which interceptor, what, and where each was. */
export interface Interception {
  /** The drone, by its place in the squad (`Drone.id`). */
  drone: number;
  kind: InterceptorKind;
  threat: Threat;
  /** Where the drone was. */
  from: Vec3;
  /** Where what it stopped was. */
  at: Vec3;
}

interface NearestThreatParams {
  interceptor: DroneInterceptor;
  threats: readonly Threat[];
  /** Those another interceptor stopped this step: nothing is stopped twice. */
  taken: ReadonlySet<Threat>;
  /** Her middle: what a bolt must still be coming at, and what the nearest is nearest to. */
  middle: Vec3;
  blocks: readonly Box[];
  range: number;
}

/**
 * What a drone at `from` stops with `interceptor`: of the threats it stops, within `range` of it
 * with a clear line, the one nearest her middle (the first given, of two as near). A bolt going
 * away from her is no threat any more.
 */
function nearestThreat(
  from: Vec3,
  { interceptor, threats, taken, middle, blocks, range }: NearestThreatParams,
): Threat | null {
  let nearest: Threat | null = null;
  let nearestDistance = Infinity;

  for (const threat of threats) {
    if (taken.has(threat) || !stops(interceptor, threat)) {
      continue;
    }

    const toHer = sub(middle, threat.position);
    const coming = threat.what !== 'bolt' || dot(threat.velocity, toHer) > 0;
    const distance = length(toHer);

    if (
      coming &&
      distance < nearestDistance &&
      length(sub(threat.position, from)) <= range &&
      clearLine(from, threat.position, blocks)
    ) {
      nearest = threat;
      nearestDistance = distance;
    }
  }

  return nearest;
}

export interface StepInterceptorsParams {
  owner: DroneOwner;
  /** What is in flight that was fired at her (`threatsOf`). */
  threats: readonly Threat[];
  blocks: readonly Box[];
  /** Each type, by its id: a drone stops what its own type's interceptors do, with its ammo. */
  kinds: DroneKinds;
  /** Seconds: the fixed step. */
  dt: number;
}

/** The drones after their interceptors' step, and what they stopped in it, in order. */
export interface InterceptorsStep {
  drones: Drone[];
  stopped: Interception[];
}

/**
 * One fixed step of the squad's interceptors, the drones in lane order, each one's interceptors in
 * its type's order: time passes for its ammo first (`rechargeAmmo`), then, if its owner is up, it
 * is not lifting them and it has ammo left, it stops the threat nearest them that it can
 * (`nearestThreat`), and one of its ammo is spent. A drone of a type with no interceptor is
 * returned as it is.
 */
export function stepInterceptors(
  drones: readonly Drone[],
  { owner, threats, blocks, kinds, dt }: StepInterceptorsParams,
): InterceptorsStep {
  const middle = middleOf(owner.position);
  const taken = new Set<Threat>();
  const stopped: Interception[] = [];

  const next = drones.map((drone) => {
    const { interceptors, tuning } = droneKindOf(kinds, drone.type);
    let { ammo } = drone;

    for (const interceptor of interceptors) {
      const supply = supplyOf(interceptor, tuning);
      const recharged = rechargeAmmo(ammo[interceptor.kind], { supply, dt });
      const able = owner.alive && !drone.lifting && ammoLeft(recharged, supply) > 0;
      const threat = able
        ? nearestThreat(drone.position, {
            interceptor,
            threats,
            taken,
            middle,
            blocks,
            range: tuning.interceptRange,
          })
        : null;

      if (threat) {
        taken.add(threat);
        stopped.push({
          drone: drone.id,
          kind: interceptor.kind,
          threat,
          from: drone.position,
          at: threat.position,
        });
      }

      const use = threat ? { ...recharged, spent: recharged.spent + 1 } : recharged;
      if (use !== ammo[interceptor.kind]) {
        ammo = { ...ammo, [interceptor.kind]: use };
      }
    }

    return ammo === drone.ammo ? drone : { ...drone, ammo };
  });

  return { drones: next, stopped };
}

/**
 * What is in flight without what the drones stopped: each bolt out of its flight, each rocket and
 * grenade out of those in flight, and nothing of any of them bursts. `incoming` itself with nothing
 * stopped.
 */
export function withoutStopped(incoming: Incoming, stopped: readonly Interception[]): Incoming {
  let { bolts, rockets, grenades } = incoming;

  for (const { threat } of stopped) {
    if (threat.what === 'rocket') {
      rockets = withoutProjectile(rockets, threat.id);
    } else if (threat.what === 'grenade') {
      grenades = withoutProjectile(grenades, threat.id);
    } else if (threat.flight !== null && Object.hasOwn(bolts, threat.flight)) {
      const flight = bolts[threat.flight];
      bolts = {
        ...bolts,
        [threat.flight]: {
          ...flight,
          projectiles: flight.projectiles.filter(({ id }) => id !== threat.id),
        },
      };
    }
  }

  return { bolts, rockets, grenades };
}

/**
 * The bodies of what the drones stopped, by their ids in the physics engine's world: the step
 * takes each out (one not in it yet, a rocket fired this step, is ignored there). A bolt is no body.
 */
export function bodiesStopped(stopped: readonly Interception[]): number[] {
  return stopped.flatMap(({ threat }) =>
    threat.what === 'rocket'
      ? [rocketBody(threat.id)]
      : threat.what === 'grenade'
        ? [threat.id]
        : [],
  );
}

/** A stop as it is drawn for a moment: a flash from the drone to what it stopped. */
export interface ShownInterception {
  id: number;
  /** The drone that made it, by its place in the squad. */
  drone: number;
  kind: InterceptorKind;
  /** Where the drone was then: where it is drawn from once that drone is gone. */
  from: Vec3;
  /** Where what it stopped was. */
  at: Vec3;
  /** Seconds since. */
  age: number;
}

/** The stops of the last moments, kept to be drawn, and the id the next one gets. */
export interface Interceptions {
  shown: readonly ShownInterception[];
  nextId: number;
}

export const NO_INTERCEPTIONS: Interceptions = { shown: [], nextId: 1 };

/** The stops kept a step on: each older by `dt`, those older than `INTERCEPT.shown` gone. */
export function ageInterceptions(state: Interceptions, dt: number): Interceptions {
  if (state.shown.length === 0) {
    return state;
  }

  return {
    ...state,
    shown: state.shown
      .map((each) => ({ ...each, age: each.age + dt }))
      .filter(({ age }) => age < INTERCEPT.shown),
  };
}

/** The stops kept with those of this step added, each with an id of its own. */
export function showInterceptions(
  state: Interceptions,
  stopped: readonly Interception[],
): Interceptions {
  if (stopped.length === 0) {
    return state;
  }

  return {
    shown: [
      ...state.shown,
      ...stopped.map(({ drone, kind, from, at }, index) => ({
        id: state.nextId + index,
        drone,
        kind,
        from,
        at,
        age: 0,
      })),
    ],
    nextId: state.nextId + stopped.length,
  };
}

/** Whether a drone of the kind `kind` stops anything at all: it has an interceptor. */
export function canIntercept(kind: DroneKind): boolean {
  return kind.interceptors.length > 0;
}

/**
 * Whether `drone` has interceptors and every one of them is out of ammo: it stops nothing until
 * one comes back. What its lights go dark for (`engine/drones.ts`).
 */
export function outOfAmmo(drone: Drone, kind: DroneKind): boolean {
  return (
    canIntercept(kind) &&
    kind.interceptors.every(
      (interceptor) =>
        ammoLeft(drone.ammo[interceptor.kind], supplyOf(interceptor, kind.tuning)) === 0,
    )
  );
}

/**
 * The squad's ammo now, by kind of interceptor (`SquadAmmo`, `lib/hud.ts`: what the HUD shows of
 * her drones' interceptors): what every drone with that interceptor has left, added up, of all
 * they hold as tuned now. `null` for a kind no drone of the squad has.
 */
export function squadAmmo(drones: readonly Drone[], kinds: DroneKinds): SquadAmmo {
  const counts: Record<InterceptorKind, AmmoCount | null> = { bullets: null, projectiles: null };

  for (const drone of drones) {
    const { interceptors, tuning } = droneKindOf(kinds, drone.type);

    for (const interceptor of interceptors) {
      const supply = supplyOf(interceptor, tuning);
      const so = counts[interceptor.kind] ?? { left: 0, of: 0 };
      counts[interceptor.kind] = {
        left: so.left + ammoLeft(drone.ammo[interceptor.kind], supply),
        of: so.of + Math.max(0, supply.ammo),
      };
    }
  }

  return counts;
}

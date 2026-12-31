import type { Burst, Shooter } from '@/modules/game/lib/explosions';
import type { Vec3 } from '@/modules/game/lib/level';

/**
 * What a launcher fires, in flight, whatever moves it: the core of the projectile engine
 * (`lib/projectiles.ts`). A rocket (`lib/rockets.ts`, a rod) and a grenade (`lib/grenades.ts`, a
 * ball), each a body in the physics engine's world, are each a `ProjectileInFlight`, kept
 * in an `InFlight` of their own; each is made with an id (`launchProjectile`), and each step every
 * one of them flies on, bursts or is gone, exactly once (`endFlight`). How each moves is its own
 * motion's; how one is made and how one ends are this, the same for both.
 *
 * The charges she plants (`lib/planted.ts`) are kept and end the same way, though they fly nowhere:
 * all this asks of what it keeps is an id of its own (`Made`).
 *
 * Not her gun's shots, the enemies' bolts nor the drones' shots: they are `Flight`s of tracers
 * (`lib/shooting.ts`), which hit and are gone, and burst into nothing, or, from her hitscan gun,
 * hit at once and never fly (`lib/hitscan.ts`).
 */

/** What is made with an id, and ends once. */
export interface Made {
  /** Its own, among those of its kind: never used twice. */
  id: number;
}

/** What every projectile in flight is, whatever moves it. */
export interface ProjectileInFlight extends Made {
  /** The weapon that fired it: what it is (its definition) and how it looks. */
  weapon: string;
  /** Who fired it: a player's id (`playerId`), or an enemy's. */
  by: Shooter;
  /** Where its middle is. */
  position: Vec3;
  /** Metres a second. */
  velocity: Vec3;
}

/** The projectiles of one kind in flight, everyone's, and the id the next one gets. */
export interface InFlight<P extends Made> {
  flying: readonly P[];
  nextId: number;
}

/** Makes a projectile with the id it is given; `null`: the shot goes nowhere, and none is made. */
export type MakeProjectile<P extends Made> = (id: number) => P | null;

/** `state` with the projectile `make` makes given the next id, or `state` itself when it makes none. */
export function launchProjectile<P extends Made>(
  state: InFlight<P>,
  make: MakeProjectile<P>,
): InFlight<P> {
  const made = make(state.nextId);

  return made ? { ...state, flying: [...state.flying, made], nextId: state.nextId + 1 } : state;
}

/** `state` without projectile `id` (the laser cut it): nothing of it bursts. */
export function withoutProjectile<P extends Made>(state: InFlight<P>, id: number): InFlight<P> {
  return { ...state, flying: state.flying.filter((each) => each.id !== id) };
}

/** It flies on, as it is now. */
export interface FliesOn<P extends Made> {
  kind: 'flies';
  projectile: P;
}

/** It bursts, here. */
export interface BurstsHere {
  kind: 'bursts';
  id: number;
  burst: Burst;
}

/** It is gone, and nothing bursts: out of play (under the floor, its range), or its weapon is gone. */
export interface Gone {
  kind: 'gone';
  id: number;
}

/** What became of one projectile in a step: what its motion decided. */
export type Fate<P extends Made> = FliesOn<P> | BurstsHere | Gone;

/** A step's end: those still in flight, the bursts, and the ids of every one that ended. */
export interface Ended<P extends Made> {
  state: InFlight<P>;
  /** In the order of their projectiles. */
  bursts: Burst[];
  /** Burst or gone, in their order: what a motion lets go of (the world, its bodies). */
  ended: number[];
}

/**
 * The end of a step of flight, the same for every kind: given each projectile's fate (one each, in
 * their order), those that fly on stay, and every other ends there, once: it bursts or is gone, and
 * is no longer in flight to do either again.
 */
export function endFlight<P extends Made>(state: InFlight<P>, fates: readonly Fate<P>[]): Ended<P> {
  const flying: P[] = [];
  const bursts: Burst[] = [];
  const ended: number[] = [];

  for (const fate of fates) {
    switch (fate.kind) {
      case 'flies':
        flying.push(fate.projectile);
        break;
      case 'bursts':
        bursts.push(fate.burst);
        ended.push(fate.id);
        break;
      case 'gone':
        ended.push(fate.id);
        break;
    }
  }

  return { state: { ...state, flying }, bursts, ended };
}

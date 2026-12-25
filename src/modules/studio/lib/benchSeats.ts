import type { LevelDefinition } from '@/modules/game/lib/content';
import { spawningTypes } from '@/modules/game/lib/enemies';
import type { Vec3 } from '@/modules/game/lib/level';
import type { NavGrid } from '@/modules/game/lib/navigation';
import { type GameSetup, gameSetup } from '@/modules/game/lib/step/setup';
import { nearestPlace, routePlaces, routeRound, standable } from '@/modules/studio/lib/benchBot';

/**
 * Who plays a benchmark's run, and where: the game's own player in the first seat, and in the
 * eight-player scene seven more beside her, each a game of her own on a copy of the level
 * (`guestSetup`), drawn into the first one's scene (`engine/benchGuests.ts`). They walk the same
 * way round as a squad, each a few metres from the first, and each fights one enemy of her own.
 * Nothing of the network: what eight players cost to step and to draw.
 */

/** Steps between two players' scripts: each fires in her turn, not all in one step. */
export const SEAT_DELAY = 40;

/** Metres the other players are from the first one's place, round her. */
const SEAT_REACH = 5;

/** A player of a run. */
export interface Seat {
  /** 0 the game's own player, 1 and up the others. */
  seat: number;
  /** Where she is from the first player, over the floor: nowhere for the first. */
  offset: Vec3;
  /** Where she starts, and the way she walks (`routeRound`). */
  spawn: Vec3;
  route: readonly Vec3[];
  /** Steps her script runs behind the run's. */
  delay: number;
}

export interface SeatsParams {
  level: Pick<LevelDefinition, 'halfExtent' | 'spawn'>;
  /** Where someone can stand on it (`GameSetup.world.grid`). */
  grid: NavGrid;
  /** How many play: the first at the level's spawn, the others round her. */
  players: number;
}

/** `point` moved by `offset` over the floor, to where someone can stand. */
function moved(grid: NavGrid, point: Vec3, offset: Vec3): Vec3 {
  return standable(grid, { x: point.x + offset.x, y: 0, z: point.z + offset.z });
}

/**
 * The seats of a run of `players`: the first starts at the level's spawn and walks its way round
 * (`routePlaces`), the others start round her (evenly, `SEAT_REACH` away) and walk the same way,
 * each as far from it as she started, each a little later than the one before (`SEAT_DELAY`).
 */
export function benchSeats({ level, grid, players }: SeatsParams): Seat[] {
  const places = routePlaces(grid, level.halfExtent);
  const first = nearestPlace(places, level.spawn);

  return Array.from({ length: players }, (_, seat): Seat => {
    const angle = ((seat - 1) / Math.max(1, players - 1)) * Math.PI * 2;
    const offset: Vec3 =
      seat === 0
        ? { x: 0, y: 0, z: 0 }
        : { x: Math.sin(angle) * SEAT_REACH, y: 0, z: Math.cos(angle) * SEAT_REACH };
    const spawn = seat === 0 ? level.spawn : moved(grid, level.spawn, offset);

    return {
      seat,
      offset,
      spawn,
      route: routeRound(grid, {
        from: spawn,
        places: seat === 0 ? places : places.map((place) => moved(grid, place, offset)),
        first,
      }),
      delay: seat * SEAT_DELAY,
    };
  });
}

export interface GuestSetupParams {
  /** The game the others are drawn into: its content, its tuning, who plays and what she carries. */
  host: GameSetup;
  /** One of the others (`benchSeats`: never the first). */
  seat: Seat;
  /** What her enemy's type and its sounds' timing are rolled from. */
  seed: number;
}

/**
 * What one more player plays on: the first player's game (its content and tuning, her character,
 * her weapons and her drones) on a copy of its level, with her own spawn and one enemy of her
 * own: one of the level's patrols (by her seat, round again past the last), moved as far from it
 * as she is from the first player, of one of the types that spawn there (by her seat too, so her
 * view fetches one model). As untouchable and as busy as the first player's enemies are.
 */
export function guestSetup({ host, seat, seed }: GuestSetupParams): GameSetup {
  const { level, content, world } = host;
  const types = spawningTypes(world.roster);
  const [patrolled] = level.enemies.slice((seat.seat - 1) % Math.max(1, level.enemies.length));
  const mine: LevelDefinition = {
    ...level,
    id: `${level.id}-seat-${seat.seat}`,
    spawn: seat.spawn,
    enemies: patrolled
      ? [{ patrol: patrolled.patrol.map((point) => moved(world.grid, point, seat.offset)) }]
      : [],
    enemyTypes: types.length > 0 ? [types[(seat.seat - 1) % types.length]] : 'all',
  };

  return gameSetup({
    content: { ...content, levels: [mine] },
    level: mine.id,
    tuning: host.tuning,
    seed,
    mode: host.mode,
    untouchable: host.untouchable,
    loadout: {
      character: host.character.id,
      weapons: host.carried.map(({ weapon }) => weapon.id),
      drones: host.drones,
    },
  });
}

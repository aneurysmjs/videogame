import type { Grenades } from '@/modules/game/lib/grenades';
import type { Vec3 } from '@/modules/game/lib/level';
import type { PlantedCharges } from '@/modules/game/lib/planted';
import type { Rockets } from '@/modules/game/lib/rockets';
import { type MatchSetup, seatSetupOf } from '@/modules/game/lib/step/matchSetup';
import { createGameState, type GameBefore, type GameState } from '@/modules/game/lib/step/state';

/**
 * A match's state (`MatchState`): each seat's own, and what the seats share. `GameState`'s fields
 * sorted by whose they are: a seat's belong to one player, each has her own; the rest are the
 * match's, shared by every seat. A single-player game is a match of one (`matchOfGame`,
 * `gameOfMatch`).
 */

/** Where the last step began, of what is hers: her feet, her drones, the circle of her salvo. */
export type SeatBefore = Pick<GameBefore, 'player' | 'drones' | 'targeting'>;

/** One of `T` for each seat, in seat order. */
export type BySeat<T> = readonly T[];

/**
 * What players have in the world, by who fired or planted it, each seat's in its own `InFlight`. So
 * each counts her own ids, from 1, and what is rolled from one (how a salvo scatters, how shrapnel
 * turns) is the same whoever plays beside her. An id is then one of a seat's: with several, it
 * names a thing only together with `by`. What the enemies fire is in seat 0's, whose match it is.
 */
export interface FiredBySeat {
  rockets: BySeat<Rockets>;
  grenades: BySeat<Grenades>;
  planted: BySeat<PlantedCharges>;
}

/** Where the last step began, of what the seats share. */
export interface SharedBefore extends Pick<GameBefore, 'enemies' | 'fragments'>, FiredBySeat {}

/**
 * A seat's part of a match: her movement and heading, her health, her weapons and what they have
 * in flight of hers alone (her guns' shots), her salvo and its aim, her laser and its beam, a
 * charge, and her drones with their shots and what they stopped.
 */
export interface SeatState extends Pick<
  GameState,
  | 'player'
  | 'heading'
  | 'vitals'
  | 'armed'
  | 'previousArmed'
  | 'switching'
  | 'weapons'
  | 'shots'
  | 'salvo'
  | 'targeting'
  | 'aim'
  | 'laser'
  | 'beam'
  | 'charging'
  | 'drones'
  | 'droneShots'
  | 'interceptions'
> {
  before: SeatBefore;
}

/**
 * What the seats share: the enemies, their bolts and sounds, everyone's rockets and grenades (each
 * with who fired it) and charges planted (each with who planted it), the blasts and backblasts,
 * the pieces of a cut and their knocks, what the enemies hear next, and the score.
 */
export interface SharedState
  extends
    FiredBySeat,
    Pick<
      GameState,
      | 'enemies'
      | 'bolts'
      | 'explosions'
      | 'backblasts'
      | 'enemySounds'
      | 'fragments'
      | 'clatter'
      | 'noises'
      | 'enemiesDown'
    > {
  before: SharedBefore;
}

export interface MatchState {
  /** Each seat's own, seat 0 first. */
  seats: SeatState[];
  shared: SharedState;
}

/** The match a game is: her the only seat, and the rest shared. */
export function matchOfGame(state: GameState): MatchState {
  const { before } = state;

  return {
    seats: [
      {
        player: state.player,
        heading: state.heading,
        vitals: state.vitals,
        armed: state.armed,
        previousArmed: state.previousArmed,
        switching: state.switching,
        weapons: state.weapons,
        shots: state.shots,
        salvo: state.salvo,
        targeting: state.targeting,
        aim: state.aim,
        laser: state.laser,
        beam: state.beam,
        charging: state.charging,
        drones: state.drones,
        droneShots: state.droneShots,
        interceptions: state.interceptions,
        before: { player: before.player, drones: before.drones, targeting: before.targeting },
      },
    ],
    shared: {
      enemies: state.enemies,
      bolts: state.bolts,
      rockets: [state.rockets],
      grenades: [state.grenades],
      planted: [state.planted],
      explosions: state.explosions,
      backblasts: state.backblasts,
      enemySounds: state.enemySounds,
      fragments: state.fragments,
      clatter: state.clatter,
      noises: state.noises,
      enemiesDown: state.enemiesDown,
      before: {
        enemies: before.enemies,
        fragments: before.fragments,
        rockets: [before.rockets],
        grenades: [before.grenades],
        planted: [before.planted],
      },
    },
  };
}

/**
 * The game a match of one is: her seat and what it shares, as one `GameState`, its fields in the
 * order a game has always had them.
 */
export function gameOfMatch({ seats: [her], shared }: MatchState): GameState {
  return {
    player: her.player,
    heading: her.heading,
    vitals: her.vitals,
    armed: her.armed,
    previousArmed: her.previousArmed,
    switching: her.switching,
    weapons: her.weapons,
    shots: her.shots,
    salvo: her.salvo,
    targeting: her.targeting,
    aim: her.aim,
    laser: her.laser,
    beam: her.beam,
    charging: her.charging,
    enemies: shared.enemies,
    bolts: shared.bolts,
    rockets: shared.rockets[0],
    grenades: shared.grenades[0],
    planted: shared.planted[0],
    explosions: shared.explosions,
    backblasts: shared.backblasts,
    enemySounds: shared.enemySounds,
    drones: her.drones,
    droneShots: her.droneShots,
    interceptions: her.interceptions,
    fragments: shared.fragments,
    clatter: shared.clatter,
    noises: shared.noises,
    enemiesDown: shared.enemiesDown,
    before: {
      player: her.before.player,
      enemies: shared.before.enemies,
      drones: her.before.drones,
      fragments: shared.before.fragments,
      rockets: shared.before.rockets[0],
      grenades: shared.before.grenades[0],
      planted: shared.before.planted[0],
      targeting: her.before.targeting,
    },
  };
}

/**
 * A match as it starts: everyone at her seat's spawn, or where `spawns` puts her, with all her
 * health, her drones round her and nothing in flight.
 */
export function createMatchState(setup: MatchSetup, spawns: BySeat<Vec3 | null> = []): MatchState {
  const alone = setup.seats.map((each, seat) => {
    const played = seatSetupOf(setup, seat);
    const spawn = spawns[seat] ?? each.spawn;

    return matchOfGame(createGameState({ ...played, level: { ...played.level, spawn } }));
  });
  const [{ shared }] = alone;
  const none = <T>(things: BySeat<T>): T[] => alone.map(() => things[0]);
  const fired: FiredBySeat = {
    rockets: none(shared.rockets),
    grenades: none(shared.grenades),
    planted: none(shared.planted),
  };

  return {
    seats: alone.flatMap(({ seats }) => seats),
    shared: { ...shared, ...fired, before: { ...shared.before, ...fired } },
  };
}

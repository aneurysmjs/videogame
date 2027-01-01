import type { GameBefore, GameState } from '@/modules/game/lib/step/state';

/**
 * A match's state (`MatchState`): each seat's own, and what the seats share. `GameState`'s fields
 * sorted by whose they are: a seat's belong to one player, each has her own; the rest are the
 * match's, shared by every seat. A single-player game is a match of one (`matchOfGame`,
 * `gameOfMatch`).
 */

/** Where the last step began, of what is hers: her feet, her drones, the circle of her salvo. */
export type SeatBefore = Pick<GameBefore, 'player' | 'drones' | 'targeting'>;

/** Where the last step began, of what the seats share. */
export type SharedBefore = Pick<
  GameBefore,
  'enemies' | 'fragments' | 'rockets' | 'grenades' | 'planted'
>;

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
export interface SharedState extends Pick<
  GameState,
  | 'enemies'
  | 'bolts'
  | 'rockets'
  | 'grenades'
  | 'planted'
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
      rockets: state.rockets,
      grenades: state.grenades,
      planted: state.planted,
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
        rockets: before.rockets,
        grenades: before.grenades,
        planted: before.planted,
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
    rockets: shared.rockets,
    grenades: shared.grenades,
    planted: shared.planted,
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
      rockets: shared.before.rockets,
      grenades: shared.before.grenades,
      planted: shared.before.planted,
      targeting: her.before.targeting,
    },
  };
}

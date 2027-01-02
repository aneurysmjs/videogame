import type { BodiesPort } from '@/modules/game/lib/bodies';
import { STEP } from '@/modules/game/lib/clock';
import { NO_FRAGMENTS } from '@/modules/game/lib/fragments';
import { inHand } from '@/modules/game/lib/inventory';
import { NO_LASER_PORT } from '@/modules/game/lib/noLaserPort';
import { gameInputOf } from '@/modules/game/lib/online/playerInput';
import type { PlayerInput, SentSeat, StateMessage } from '@/modules/game/lib/online/protocol';
import { allFinite, isSound } from '@/modules/game/lib/online/soundness';
import { playerId } from '@/modules/game/lib/seats';
import type { MatchEvent } from '@/modules/game/lib/step/matchEvents';
import { type MatchSetup, seatSetupOf } from '@/modules/game/lib/step/matchSetup';
import { createMatchState, type SeatState } from '@/modules/game/lib/step/matchState';
import { type HerThings, steer, stepHer } from '@/modules/game/lib/step/parts/her';
import { stepLaser } from '@/modules/game/lib/step/parts/laser';
import type { FiredBackblast, StepScene } from '@/modules/game/lib/step/parts/scene';
import type { GameSetup } from '@/modules/game/lib/step/setup';
import { fighterTablesOf, weaponTablesOf } from '@/modules/game/lib/step/tables';
import { isAlive } from '@/modules/game/lib/vitals';

/**
 * Her whole part of a match's step, run on her own page for one input she sends: her controls, her
 * movement and her weapon (`steer`, `stepHer`), and her laser's beam (`stepLaser`): the match's own
 * functions, called as the server's step calls them (`lib/match.ts`), so the two come to the same
 * digits. Nothing one player fires touches another, and online there are no enemies, so she needs
 * nobody else's state for it.
 *
 * What of hers it leaves alone is the server's: her health, her drones, what her rockets and grenades
 * do once they have left (they fly in the server's physics engine, which the page does not load), and
 * her blasts.
 */

/** What she is predicted on: the match as she plays it, and her seat in it. */
export interface PredictionSetup {
  seat: number;
  /** The level, her character and what she carries, as one setup. */
  setup: GameSetup;
  /** Her as the match starts her, and as the server starts her again if a number of hers breaks. */
  fresh: HerThings;
}

/** What the player in `seat` of `match` is predicted on. */
export function predictionSetupOf(match: MatchSetup, seat: number): PredictionSetup {
  const { seats, shared } = createMatchState(match);

  return {
    seat,
    setup: seatSetupOf(match, seat),
    fresh: {
      her: seats[seat],
      rockets: shared.rockets[seat],
      grenades: shared.grenades[seat],
      planted: shared.planted[seat],
    },
  };
}

/** What of a state is hers, by seat. */
export type SentHers = Pick<StateMessage, 'rockets' | 'grenades' | 'planted'>;

/** All of hers as a state has it: what the next input is stepped from. */
export function sentHers(
  { connected: _connected, ack: _ack, ...seat }: SentSeat,
  { rockets, grenades, planted }: SentHers,
  { seat: you, fresh }: PredictionSetup,
): HerThings {
  return {
    her: {
      ...seat,
      interceptions: fresh.her.interceptions,
      before: { player: seat.player.position, drones: seat.drones, targeting: seat.targeting },
    },
    rockets: rockets[you],
    grenades: grenades[you],
    planted: planted[you],
  };
}

/**
 * The physics engine's world, for a page that has none. Her weapon asks only whether there is one (a
 * launcher fires nothing until it is in), and the server always has hers. Anything more asked of it
 * is a part of the step that is not hers to predict, and throws.
 */
const NO_WORLD = new Proxy({} as BodiesPort, {
  get(_, name) {
    throw new Error(`Her part asked the physics world for "${String(name)}": a page has none.`);
  },
});

/** No one to aim at or hit: online there are no enemies, and no player's shot meets another. */
const NOBODY = { enemies: [], fragments: NO_FRAGMENTS };

/** What her part changes of her, and the server checks the numbers of after each step. */
const STEPPED = [
  'heading',
  'weapons',
  'switching',
  'shots',
  'salvo',
  'targeting',
  'aim',
  'laser',
  'beam',
  'charging',
] as const satisfies readonly (keyof SeatState)[];

/** Whether every number her part changed is one the server would keep (`isSeatSound`, its room). */
function isPartSound(after: HerThings, before: HerThings, { setup }: PredictionSetup): boolean {
  const kept = (a: unknown, b: unknown) => a === b || allFinite(a);

  return (
    isSound(after.her.player, setup.level) &&
    STEPPED.every((key) => kept(after.her[key], before.her[key])) &&
    kept(after.rockets, before.rockets) &&
    kept(after.grenades, before.grenades) &&
    kept(after.planted, before.planted)
  );
}

/** Her after one input, and what it caused, in order, as the server's step would tell it. */
export interface HerStep {
  hers: HerThings;
  events: readonly MatchEvent[];
  /** The backblasts of the rockets she fired, to be drawn: whom they hurt is the server's. */
  backblasts: readonly FiredBackblast[];
}

/**
 * `hers` after `sent`, an input as the server reads it: her part of the match's step, and her beam's.
 * She is up or down as `hers` has her: nothing here hurts or heals her.
 */
export function stepHers(hers: HerThings, sent: PlayerInput, on: PredictionSetup): HerStep {
  const { setup, seat } = on;
  const { her } = hers;
  const events: MatchEvent[] = [];
  const scene: StepScene = {
    setup,
    dt: STEP,
    alive: isAlive(her.vitals),
    me: playerId(seat),
    armoury: weaponTablesOf(setup),
    fighters: fighterTablesOf(setup),
    bodies: NO_WORLD,
    log: { events, noises: [], seat, stood: her.player.position },
  };
  const input = gameInputOf(sent);
  const turn = stepHer(hers, {
    scene,
    inputs: [input],
    first: steer(her, { scene, input, enemies: NOBODY.enemies }),
    enemies: NOBODY.enemies,
    targets: [],
  });
  const cut = stepLaser(
    { ...NOBODY, rockets: turn.rockets, laser: her.laser, enemiesDown: 0 },
    {
      // The server's own port cuts nothing either, so no rocket is ever taken out of the world.
      scene: { ...scene, bodies: undefined },
      port: NO_LASER_PORT,
      before: { ...NOBODY, rockets: hers.rockets },
      sight: turn.sight,
      feet: turn.player.position,
      hold: inHand(setup.carried, turn.armed).hold,
    },
  );
  const next: HerThings = {
    her: {
      ...her,
      player: turn.player,
      heading: turn.heading,
      armed: turn.armed,
      previousArmed: turn.previousArmed,
      switching: turn.switching,
      weapons: turn.weapons,
      shots: turn.shots,
      salvo: turn.salvo,
      targeting: turn.targeting,
      aim: cut.aim ?? turn.aim,
      laser: cut.laser,
      beam: cut.beam,
      charging: turn.charging,
      before: { player: her.player.position, drones: her.drones, targeting: her.targeting },
    },
    rockets: turn.rockets,
    grenades: turn.grenades,
    planted: turn.planted,
  };

  return {
    hers: isPartSound(next, hers, on) ? next : on.fresh,
    events,
    backblasts: turn.backblasts,
  };
}

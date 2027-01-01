import { enemyTargets, type PlayerView } from '@/modules/game/lib/enemies';
import { stepEnemySounds } from '@/modules/game/lib/enemySounds';
import { type CutPiece, stepFragments } from '@/modules/game/lib/fragments';
import type { GamePorts } from '@/modules/game/lib/game';
import { inHand } from '@/modules/game/lib/inventory';
import { beamEnd } from '@/modules/game/lib/laser';
import { leftPlanted } from '@/modules/game/lib/planted';
import { playerId } from '@/modules/game/lib/seats';
import { clankLoudness, paceClatter } from '@/modules/game/lib/sound';
import type { GameInput } from '@/modules/game/lib/step/input';
import type { MatchEvent } from '@/modules/game/lib/step/matchEvents';
import { type MatchSetup, seatSetupOf } from '@/modules/game/lib/step/matchSetup';
import type { MatchState, SeatState } from '@/modules/game/lib/step/matchState';
import { stepBlasts } from '@/modules/game/lib/step/parts/blasts';
import { stepSquad } from '@/modules/game/lib/step/parts/drones';
import { stepFoes } from '@/modules/game/lib/step/parts/enemies';
import { steer, stepHer } from '@/modules/game/lib/step/parts/her';
import {
  holdLaser,
  type Lasered,
  type LaserStepped,
  stepLaser,
} from '@/modules/game/lib/step/parts/laser';
import { knocked, type StepLog, type StepScene } from '@/modules/game/lib/step/parts/scene';
import { stepSurvival } from '@/modules/game/lib/step/parts/vitals';
import { type GameBefore, ownerOf } from '@/modules/game/lib/step/state';
import { fighterTablesOf, weaponTablesOf } from '@/modules/game/lib/step/tables';
import { isAlive } from '@/modules/game/lib/vitals';

/**
 * A match's step as one pure function: the state of a whole match, what a step reads, and what it
 * causes outside itself (events, which each page hears and plays). The match it steps is
 * `MatchState` (`lib/step/matchState.ts`): each seat's own and what they share. What it is played
 * on is `MatchSetup` (`lib/step/matchSetup.ts`), what each player asks of it a `GameInput`
 * (`lib/step/input.ts`), and what it causes `MatchEvent` (`lib/step/matchEvents.ts`), whose each
 * is and where, heard after it (`lib/step/hearing.ts`, which it never imports). A single-player
 * game is a match of one (`stepGame`, `lib/game.ts`).
 */

/**
 * A step of a match: the match after it, what it caused, and each seat's camera yaw (the keys turn
 * it too; `null` for one that asked nothing), in seat order.
 */
export interface MatchStep {
  match: MatchState;
  events: MatchEvent[];
  cameraYaws: (number | null)[];
}

/**
 * Her laser's beam as the last step left it (it is cast further down this one), or the warning
 * laser of a weapon she charges: the enemies fighting her get out of the way of either.
 */
function beamSeen({ laser, charging }: Pick<SeatState, 'laser' | 'charging'>): PlayerView['beam'] {
  if (laser.beam) {
    return { from: laser.beam.origin, to: beamEnd(laser.beam) };
  }

  return charging?.laser ? { from: charging.laser.origin, to: charging.laser.end } : null;
}

export interface StepMatchParams<S, P extends CutPiece> {
  /**
   * What each player asks of the step, in seat order: an input for each time her part runs, in
   * order. One, in single-player; online none while her inputs are late, and two while she catches
   * up (`lib/online/inputQueue.ts`).
   */
  inputs: readonly (readonly GameInput[])[];
  /** Seconds: the fixed step (`STEP`). */
  dt: number;
  setup: MatchSetup;
  ports: GamePorts<S, P>;
}

/** How many seats a match may have: one, until the rules have several players. */
const SEATS = 1;

/**
 * One fixed step of a whole match, in this order (each part reads what the ones before it did, and
 * goes over the seats where it is a seat's, seat 0 first):
 *
 * 1. the controls: the weapon picked (1 to 4, or Q for her other one, `otherKey`; `pick`, the one
 *    put away let go of, `unequip`) and
 *    the switch to it (`stepSwitch`,
 *    `lib/inventory.ts`: the one in her hands going away, then the one picked coming up), the
 *    camera's yaw, her heading (to what the crosshair is on) and her move;
 * 2. the enemies (`stepEnemies`), hearing the last step's noises; their bolts and rockets are
 *    launched;
 * 3. the player (`stepPlayer`), against the blocks and the enemies where they now stand;
 * 4. her weapon (`stepHerWeapon`), her launcher, her grenade launcher (a grenade is made only
 *    once the physics engine is in: `ports.bodies`) or her laser, as its fire mode reads the
 *    trigger (`pullTrigger`, `lib/fire.ts`) and its lifecycle allows (`lib/weaponState.ts`): time
 *    passes for every one of hers (`update`: cooldowns, a reload under way, and heat: the beam on
 *    through the last step heats her laser, and at full it overheats), the shots the
 *    trigger asks of the one in her hand are kept (`ask`), it fires if it may (`canFire`, then
 *    `fire`: a round spent), and a reload begins (`reload`). A launcher with a salvo charges it
 *    while the trigger is held, and sends it once let go of (`lib/salvo.ts`), a grenade a step at
 *    most; a weapon with a charge of its own charges from a press while the trigger is held and
 *    fires by itself once full, its warning laser cast meanwhile along the line its shot would take,
 *    both locked onto an enemy in sight within its aim area (`lib/charge.ts`, `lockOn`,
 *    `GameState.charging`); a grenade thrown by hand is aimed while the trigger is held, its arc
 *    worked out anew each step, and leaves once let go of (`lib/throw.ts`); a charge planted by hand
 *    shows the spot it would go on meanwhile, and is planted there once let go of
 *    (`lib/planted.ts`), and before any of this, those planted follow what they are stuck to and F
 *    sets off the armed ones, and her going down in the last step all of them, which burst in
 *    part 7; her laser's beam is on while the trigger is
 *    held, from a step it may come on in;
 * 5. the drones: their shots in flight, then `stepDrones`, round her as part 3 left her (on a
 *    jump made in the air, two go under her feet in the step she makes it), then what their
 *    interceptors stop of what the enemies fired (`stepInterceptors`, `lib/intercept.ts`): a bolt,
 *    a rocket or a grenade stopped is gone here, before part 7 flies the rockets and part 10 the
 *    bolts, so it hits and bursts on nothing;
 * 6. what the player's and the drones' shots hit: their damage, taken off the enemies at once by
 *    the one damage resolver (`resolveDamage`, `lib/damage.ts`), as every damage of the step is;
 * 7. what the launchers fired (`stepProjectiles`, `lib/projectiles.ts`): the rockets and the
 *    grenades made since the last go into the physics engine's world, the rockets are pushed by
 *    their motors and the air and pointed by their fins (`sendRockets`), the world is stepped
 *    once, and each is settled as it left it (`settleRockets`, `settleGrenades`); without the
 *    world nothing moves. Each rocket that hits something or runs out of range bursts, each
 *    grenade as it is set to go off, and every burst is an explosion (`lib/explosions.ts`): it
 *    hurts whoever it sees in it, her and the enemies at once, with what it struck square and what
 *    its shrapnel meets (`lib/shrapnel.ts`), and throws them, and pushes the pieces and the grenades;
 * 8. the pieces of what was cut (`stepFragments`);
 * 9. the laser: its beam, on as part 4 found it, cast, swept, traced, and each cut made at once
 *    (of an enemy, which takes all its health, a rocket in flight or a piece), so the rest of the
 *    step's beam meets the pieces;
 * 10. the enemies' bolts, each type's damage taken off her, what her drones repair (`squadRepair`,
 *    `repair`: after every hurt of the step, from the drones as part 5 moved them), her health
 *    (`stepVitals`), and her respawn. Then, every hurt landed, the charges on an enemy that is down
 *    are gone (`leftPlanted`);
 * 11. the enemies' own sounds (`stepEnemySounds`), now that who moved, fought and fell is settled.
 *
 * Returns the match after it, what it caused outside itself (sounds, muzzle flashes, the score,
 * health, a respawn) in the order it happened, each with whose it is and where, and each seat's
 * camera yaw. The laser's work on meshes goes through `ports.laser`, the physics engine's world
 * through `ports.bodies`; everything else is plain data.
 *
 * A match has one seat until the rules have several players: a match of any other size is refused,
 * as is an input for any other number of seats. Its parts are written for that one seat; a part
 * whose form for several hangs on what is not decided yet (whom the enemies chase, one physics
 * world or one a seat) is written for one, and the ports are the match's.
 *
 * The order is here; the parts are in `lib/step/parts/`, each a function of the match as the parts
 * before it left it: her weapon picked and fired (`weapon.ts`: 1 and 4), the enemies
 * (`enemies.ts`: 2), the drones (`drones.ts`: 5), what lands and bursts (`blasts.ts`: 6 and 7),
 * the laser (`laser.ts`: 9) and her health (`vitals.ts`: 10). The parts that are one rule and
 * what is heard of it (3, 8, 11) are written out below. What they all read is one `StepScene`,
 * and what the step causes they write to its `StepLog` as they go (`step/parts/scene.ts`). What a
 * step reads of its setup again and again is kept for it (`lib/step/tables.ts`), not made again
 * sixty times a second.
 */
export function stepMatch<S, P extends CutPiece>(
  match: MatchState,
  { inputs, dt, setup: matchSetup, ports }: StepMatchParams<S, P>,
): MatchStep {
  if (
    match.seats.length !== SEATS ||
    matchSetup.seats.length !== SEATS ||
    inputs.length !== SEATS
  ) {
    throw new Error(
      `A match has ${SEATS} seat until Phase 2 of the several players plan puts several players ` +
        `in the rules: this one has ${match.seats.length}, its setup ${matchSetup.seats.length}, ` +
        `and ${inputs.length} inputs.`,
    );
  }
  const seat = 0;
  const [her] = match.seats;
  const { shared } = match;
  const [asked] = inputs;
  // What she plays, as one setup: her own and the match's, the same object step after step.
  const setup = seatSetupOf(matchSetup, seat);
  const { level, tuning } = setup;
  const alive = isAlive(her.vitals);
  /** What this step causes outside itself, in order: whose each is, and where. */
  const events: MatchEvent[] = [];
  // Her own sounds are made where she stood as the step began.
  const log: StepLog = { events, noises: [], seat, stood: her.player.position };
  const before: GameBefore = {
    player: her.player.position,
    enemies: shared.enemies,
    drones: her.drones,
    fragments: shared.fragments,
    rockets: shared.rockets,
    grenades: shared.grenades,
    planted: shared.planted,
    targeting: her.targeting,
  };

  const scene: StepScene = {
    setup,
    dt,
    alive,
    me: playerId(seat),
    armoury: weaponTablesOf(setup),
    fighters: fighterTablesOf(setup),
    bodies: ports.bodies,
    log,
  };

  // A match with enemies takes one input a seat: what she points at is where they stood before they
  // moved, for the first input, and she moves against where they stand after it.
  if (asked.length !== 1 && shared.enemies.length > 0) {
    throw new Error(`A match with enemies takes one input a seat each step, not ${asked.length}.`);
  }

  // 1. The weapon she picks and the switch to it, the camera's yaw, her heading and her move.
  const first =
    asked.length > 0 ? steer(her, { scene, input: asked[0], enemies: shared.enemies }) : null;

  // 2. Enemies move first and never into the player, so the player can treat them as solid.
  const foes = stepFoes(shared, {
    scene,
    player: {
      position: her.player.position,
      alive,
      velocity: her.player.velocity,
      beam: beamSeen(her),
    },
    noises: shared.noises,
  });

  // 3 and 4. The player, against the blocks and the enemies where they now stand; the charges she
  // has planted, each on its enemy; and her weapon, the one in her hand, fired as its mode reads the
  // trigger.
  const targets = enemyTargets(foes.enemies);
  const turn = stepHer(
    { her, rockets: foes.rockets, grenades: shared.grenades, planted: shared.planted },
    { scene, inputs: asked, first, enemies: foes.enemies, targets },
  );

  // 5. The drones keep up with the player and shoot whatever comes close, and their interceptors
  // stop what the enemies fired.
  const squad = stepSquad(
    {
      drones: her.drones,
      droneShots: her.droneShots,
      interceptions: her.interceptions,
      bolts: foes.bolts,
      rockets: turn.rockets,
      grenades: turn.grenades,
    },
    { scene, owner: ownerOf(turn.player, her.vitals), targets },
  );

  // 6 and 7. What her shots and the drones' hit, then what the launchers fired: every burst an
  // explosion, every rocket fired a backblast behind its tube.
  const field = stepBlasts(
    {
      player: turn.player,
      enemies: foes.enemies,
      vitals: her.vitals,
      enemiesDown: shared.enemiesDown,
      rockets: squad.rockets,
      grenades: squad.grenades,
      explosions: shared.explosions,
      backblasts: shared.backblasts,
      fragments: shared.fragments,
    },
    {
      scene,
      gunHits: turn.hits,
      droneHits: squad.hits,
      enemyBackblasts: foes.backblasts,
      herBackblasts: turn.backblasts,
      herBursts: turn.bursts,
    },
  );

  // 8. The pieces of what has been cut up fall, tumble and settle, and are heard knocking into
  // things: the hardest knocks, a few a second, each as loud as it was hard.
  const pieces = stepFragments(field.fragments, level, dt);
  const clattered = paceClatter(shared.clatter, { knocks: pieces.knocks, dt });
  for (const knock of clattered.heard) {
    knocked(log, 'clank', { at: knock.at, loudness: clankLoudness(knock) });
  }

  // 9. The laser: its beam, on as part 4 found it, where it goes, and what it cuts through this
  // step.
  const laserBefore: Lasered = {
    enemies: field.enemies,
    fragments: pieces.fragments,
    rockets: field.rockets,
    laser: her.laser,
    enemiesDown: field.enemiesDown,
  };
  if (turn.beamHeld) {
    holdLaser(log, her);
  }
  const cut: LaserStepped = turn.beamHeld
    ? { ...laserBefore, beam: her.beam, aim: null }
    : stepLaser(laserBefore, {
        scene,
        port: ports.laser,
        before,
        sight: turn.sight,
        feet: field.player.position,
        hold: inHand(setup.carried, turn.armed).hold,
      });

  // 10. Enemy bolts fly, and hurt the player when they land. Then what her drones repair, her own
  // healing, her going down and her respawn.
  const survived = stepSurvival(
    {
      vitals: field.vitals,
      bolts: squad.bolts,
      player: field.player,
      heading: turn.heading,
      drones: squad.drones,
      weapons: turn.weapons,
      armed: turn.armed,
      switching: turn.switching,
      charging: turn.charging,
      before,
    },
    { scene, enemies: cut.enemies },
  );

  // Every hurt of the step has landed: a charge on an enemy it felled is gone, with no burst. If she
  // went down, all of hers burst in the next step (part 4).
  const planted = leftPlanted(turn.planted, cut.enemies);

  // 11. The enemies' own sounds, now that this step has settled who moved, fought and fell.
  const sounds = stepEnemySounds(shared.enemySounds, {
    before: survived.before.enemies,
    after: cut.enemies,
    tuning: tuning.enemies,
    sounds: tuning.enemySounds,
    seed: setup.world.seed,
    dt,
  });
  for (const cue of sounds.cues) {
    events.push({ kind: 'file', file: cue.file, volume: cue.volume, at: cue.at });
  }

  // Health is reported in whole points, when they change.
  const health = Math.ceil(survived.vitals.health);
  if (health !== Math.ceil(her.vitals.health)) {
    events.push({ kind: 'health', health, seat });
  }

  const {
    player: feet,
    drones: squadBefore,
    targeting: aimedBefore,
    ...sharedBefore
  } = survived.before;

  return {
    match: {
      seats: [
        {
          player: survived.player,
          heading: survived.heading,
          vitals: survived.vitals,
          armed: survived.armed,
          previousArmed: turn.previousArmed,
          switching: survived.switching,
          weapons: survived.weapons,
          shots: turn.shots,
          salvo: turn.salvo,
          targeting: turn.targeting,
          // The weapon is on what its beam is on, while it has one.
          aim: cut.aim ?? turn.aim,
          laser: cut.laser,
          beam: cut.beam,
          charging: survived.charging,
          drones: survived.drones,
          droneShots: squad.droneShots,
          interceptions: squad.interceptions,
          before: { player: feet, drones: squadBefore, targeting: aimedBefore },
        },
      ],
      shared: {
        enemies: cut.enemies,
        bolts: survived.bolts,
        rockets: cut.rockets,
        grenades: field.grenades,
        planted,
        explosions: field.explosions,
        backblasts: field.backblasts,
        enemySounds: sounds.tracks,
        fragments: cut.fragments,
        clatter: clattered.room,
        noises: log.noises,
        enemiesDown: cut.enemiesDown,
        before: sharedBefore,
      },
    },
    events,
    cameraYaws: [turn.cameraYaw],
  };
}

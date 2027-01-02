import { ageBackblasts } from '@/modules/game/lib/backblast';
import type { BodiesPort } from '@/modules/game/lib/bodies';
import type { LaserPort } from '@/modules/game/lib/cuttables';
import { enemyTargets, type Noise, type PlayerView } from '@/modules/game/lib/enemies';
import { stepEnemySounds } from '@/modules/game/lib/enemySounds';
import { ageExplosions } from '@/modules/game/lib/explosions';
import { type CutPiece, stepFragments } from '@/modules/game/lib/fragments';
import { inHand } from '@/modules/game/lib/inventory';
import { beamEnd } from '@/modules/game/lib/laser';
import type { Vec3 } from '@/modules/game/lib/level';
import { leftPlanted } from '@/modules/game/lib/planted';
import { playerId } from '@/modules/game/lib/seats';
import { clankLoudness, paceClatter } from '@/modules/game/lib/sound';
import type { GameInput } from '@/modules/game/lib/step/input';
import type { MatchEvent } from '@/modules/game/lib/step/matchEvents';
import { type MatchSetup, seatSetupOf } from '@/modules/game/lib/step/matchSetup';
import type { MatchState, SeatState } from '@/modules/game/lib/step/matchState';
import { type SharedField, stepBlasts } from '@/modules/game/lib/step/parts/blasts';
import { stepSquad } from '@/modules/game/lib/step/parts/drones';
import { stepFoes } from '@/modules/game/lib/step/parts/enemies';
import { steer, stepHer } from '@/modules/game/lib/step/parts/her';
import { holdLaser, type Lasered, stepLaser } from '@/modules/game/lib/step/parts/laser';
import { knocked, type StepScene } from '@/modules/game/lib/step/parts/scene';
import { stepBolts, stepSurvival } from '@/modules/game/lib/step/parts/vitals';
import { ownerOf } from '@/modules/game/lib/step/state';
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

/** Her as the enemies see her: where the step found her. */
function playerSeen(her: SeatState): PlayerView {
  return {
    position: her.player.position,
    alive: isAlive(her.vitals),
    velocity: her.player.velocity,
    beam: beamSeen(her),
  };
}

/** What a match's step asks of whoever runs it: the laser's work on meshes, and the worlds. */
export interface MatchPorts<S, P extends CutPiece> {
  laser: LaserPort<S, P>;
  /**
   * A physics engine's world for each seat, in seat order (`lib/bodies.ts`), each stepped once a
   * step. None until the engine has loaded, and none in a test that needs none.
   */
  bodies?: readonly BodiesPort[];
}

export interface StepMatchParams<S, P extends CutPiece> {
  /**
   * What each player asks of the step, in seat order: an input for each time her part runs, in
   * order. One, in single-player; online none while her inputs are late, and two while she catches
   * up (`lib/online/inputQueue.ts`).
   */
  inputs: readonly (readonly GameInput[])[];
  /**
   * Where each player comes back if she does in this step, in seat order: her seat's own spawn for
   * `null`, and for all of them when not given, as in single-player.
   */
  spawns?: readonly (Vec3 | null)[];
  /** Seconds: the fixed step (`STEP`). */
  dt: number;
  setup: MatchSetup;
  ports: MatchPorts<S, P>;
}

/** Refuses what no match can be stepped with, and what its rules do not say yet. */
function check<S, P extends CutPiece>(
  { seats, shared }: MatchState,
  { inputs, setup, ports: { bodies } }: StepMatchParams<S, P>,
): void {
  const count = seats.length;
  if (
    count === 0 ||
    setup.seats.length !== count ||
    inputs.length !== count ||
    (bodies && bodies.length !== count)
  ) {
    throw new Error(
      `A match steps every seat it has: this one has ${count}, its setup ${setup.seats.length}, ` +
        `and it was given inputs for ${inputs.length} and ${bodies?.length ?? 'no'} physics worlds.`,
    );
  }
  if (shared.enemies.length > 0) {
    if (count > 1) {
      throw new Error(
        `A match of ${count} has no enemies: whom they chase of several players is no rule yet ` +
          '(`createMatchSetup` makes a setup without them).',
      );
    }
    // Her first input points at where they stood, and she moves against where they go: a second
    // would point at where they stand already.
    if (inputs[0].length !== 1) {
      throw new Error(`A match with enemies takes one input a step, not ${inputs[0].length}.`);
    }
  }
}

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
 * **Nothing one player fires touches another.** Each seat's rockets, grenades and charges are her
 * own list, with her own count of ids, flown in a physics engine's world of her own that holds her
 * and no other player; her blasts, her drones and her beam meet her, the level and the enemies. So a
 * seat in a match is a match of her alone, to the last digit, whoever plays beside her and in
 * whatever order, and what the seats do share is only drawn and heard (the blasts going off). The
 * pieces a beam cuts off are shared too, and another's beam meets them: a match of several is played
 * on a port that cuts nothing (`NO_LASER_PORT`), so there are none.
 *
 * **Her part runs once for each input of hers** (1, 3 and 4, `stepHer`, `step/parts/her.ts`), and
 * the rest once a step, whatever she asks: with none, her input is late, and the match goes on round
 * her. With several, parts 1, 3 and 4 follow one another for each.
 *
 * **Enemies need a match of one**, and one input a step: they chase one player, and whom they would
 * chase of several is no rule yet. What they fire is seat 0's to fly, as her own is.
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
  params: StepMatchParams<S, P>,
): MatchStep {
  check(match, params);
  const { inputs, spawns, dt, setup: matchSetup, ports } = params;
  const { seats, shared } = match;
  const { level, tuning, world } = matchSetup.shared;
  /** What this step causes outside itself, in order: whose each is, and where. */
  const events: MatchEvent[] = [];
  /** What it makes that enemies can hear. */
  const noises: Noise[] = [];
  const scenes = seats.map((her, seat): StepScene => {
    // What she plays, as one setup: her own and the match's, the same object step after step.
    const setup = seatSetupOf(matchSetup, seat);

    return {
      setup,
      dt,
      alive: isAlive(her.vitals),
      me: playerId(seat),
      armoury: weaponTablesOf(setup),
      fighters: fighterTablesOf(setup),
      bodies: ports.bodies?.[seat],
      // Her own sounds are made where she stood as the step began.
      log: { events, noises, seat, stood: her.player.position },
    };
  });

  // 1. The weapon she picks and the switch to it, the camera's yaw, her heading and her move: what
  // she asks with her first input, before the enemies move.
  const firsts = scenes.map((scene, seat) => {
    const [input] = inputs[seat];

    return input ? steer(seats[seat], { scene, input, enemies: shared.enemies }) : null;
  });

  // 2. Enemies move first and never into the player, so the player can treat them as solid. They
  // see seat 0: with any, she is the only one.
  const foes = stepFoes(
    { enemies: shared.enemies, bolts: shared.bolts, rockets: shared.rockets[0] },
    { scene: scenes[0], player: playerSeen(seats[0]), noises: shared.noises },
  );

  // 3 and 4. Each player, against the blocks and the enemies where they now stand; the charges she
  // has planted, each on what it is on; and her weapon, the one in her hand, fired as its mode reads
  // the trigger.
  const targets = enemyTargets(foes.enemies);
  const turns = seats.map((her, seat) =>
    stepHer(
      {
        her,
        rockets: seat === 0 ? foes.rockets : shared.rockets[seat],
        grenades: shared.grenades[seat],
        planted: shared.planted[seat],
      },
      {
        scene: scenes[seat],
        inputs: inputs[seat],
        first: firsts[seat],
        enemies: foes.enemies,
        targets,
      },
    ),
  );

  // 5. The drones keep up with their player and shoot whatever comes close, and their interceptors
  // stop what the enemies fired.
  let { bolts } = foes;
  const squads = turns.map((turn, seat) => {
    const her = seats[seat];
    const squad = stepSquad(
      {
        drones: her.drones,
        droneShots: her.droneShots,
        interceptions: her.interceptions,
        bolts,
        rockets: turn.rockets,
        grenades: turn.grenades,
      },
      { scene: scenes[seat], owner: ownerOf(turn.player, her.vitals), targets },
    );
    ({ bolts } = squad);

    return squad;
  });

  // 6 and 7. What her shots and the drones' hit, then what the launchers fired: every burst an
  // explosion, every rocket fired a backblast behind its tube. Each seat's on what the one before
  // it left of what they share.
  let ground: SharedField = {
    enemies: foes.enemies,
    enemiesDown: shared.enemiesDown,
    explosions: ageExplosions(shared.explosions, dt),
    backblasts: ageBackblasts(shared.backblasts, dt),
    fragments: shared.fragments,
  };
  const fields = squads.map((squad, seat) => {
    const turn = turns[seat];
    const field = stepBlasts(
      {
        player: turn.player,
        enemies: ground.enemies,
        vitals: seats[seat].vitals,
        enemiesDown: ground.enemiesDown,
        rockets: squad.rockets,
        grenades: squad.grenades,
        explosions: ground.explosions,
        backblasts: ground.backblasts,
        fragments: ground.fragments,
      },
      {
        scene: scenes[seat],
        gunHits: turn.hits,
        droneHits: squad.hits,
        enemyBackblasts: seat === 0 ? foes.backblasts : [],
        herBackblasts: turn.backblasts,
        herBursts: turn.bursts,
      },
    );
    ground = field;

    return field;
  });

  // 8. The pieces of what has been cut up fall, tumble and settle, and are heard knocking into
  // things: the hardest knocks, a few a second, each as loud as it was hard.
  const pieces = stepFragments(ground.fragments, level, dt);
  const clattered = paceClatter(shared.clatter, { knocks: pieces.knocks, dt });
  for (const knock of clattered.heard) {
    knocked(scenes[0].log, 'clank', { at: knock.at, loudness: clankLoudness(knock) });
  }

  // 9. The lasers: each one's beam, on as part 4 found it, where it goes, and what it cuts through
  // this step: the enemies, the pieces, and the rockets that are hers to fly.
  let { enemies, enemiesDown } = ground;
  let { fragments } = pieces;
  const cuts = fields.map((field, seat) => {
    const turn = turns[seat];
    const her = seats[seat];
    const scene = scenes[seat];
    const lasered: Lasered = {
      enemies,
      fragments,
      rockets: field.rockets,
      laser: her.laser,
      enemiesDown,
    };
    if (turn.beamHeld) {
      return holdLaser(lasered, { beam: her.beam, log: scene.log });
    }
    const cut = stepLaser(lasered, {
      scene,
      port: ports.laser,
      before: {
        enemies: shared.enemies,
        fragments: shared.fragments,
        rockets: shared.rockets[seat],
      },
      sight: turn.sight,
      feet: field.player.position,
      hold: inHand(scene.setup.carried, turn.armed).hold,
    });
    ({ enemies, fragments, enemiesDown } = cut);

    return cut;
  });

  // 10. Enemy bolts fly, and hurt the player when they land: seat 0, as part 2 has it. Then what her
  // drones repair, her own healing, her going down and her respawn, where she is told to.
  const shotAt = stepBolts(
    { bolts, vitals: fields[0].vitals },
    { scene: scenes[0], player: fields[0].player, enemies },
  );
  const after = turns.map((turn, seat): SeatState => {
    const her = seats[seat];
    const squad = squads[seat];
    const cut = cuts[seat];
    const survived = stepSurvival(
      {
        vitals: seat === 0 ? shotAt.vitals : fields[seat].vitals,
        player: fields[seat].player,
        heading: turn.heading,
        drones: squad.drones,
        weapons: turn.weapons,
        armed: turn.armed,
        switching: turn.switching,
        charging: turn.charging,
        before: { player: her.player.position, drones: her.drones, targeting: her.targeting },
      },
      { scene: scenes[seat], spawn: spawns?.[seat] ?? matchSetup.seats[seat].spawn },
    );

    return {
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
      before: survived.before,
    };
  });

  // Every hurt of the step has landed: a charge on an enemy it felled is gone, with no burst. Hers
  // that went down all burst in the next step (part 4).
  const planted = turns.map((turn) => leftPlanted(turn.planted, enemies));

  // 11. The enemies' own sounds, now that this step has settled who moved, fought and fell.
  const sounds = stepEnemySounds(shared.enemySounds, {
    before: shared.enemies,
    after: enemies,
    tuning: tuning.enemies,
    sounds: tuning.enemySounds,
    seed: world.seed,
    dt,
  });
  for (const cue of sounds.cues) {
    events.push({ kind: 'file', file: cue.file, volume: cue.volume, at: cue.at });
  }

  // Health is reported in whole points, when they change.
  after.forEach(({ vitals }, seat) => {
    const health = Math.ceil(vitals.health);
    if (health !== Math.ceil(seats[seat].vitals.health)) {
      events.push({ kind: 'health', health, seat });
    }
  });

  return {
    match: {
      seats: after,
      shared: {
        enemies,
        bolts: shotAt.bolts,
        rockets: cuts.map(({ rockets }) => rockets),
        grenades: fields.map(({ grenades }) => grenades),
        planted,
        explosions: ground.explosions,
        backblasts: ground.backblasts,
        enemySounds: sounds.tracks,
        fragments,
        clatter: clattered.room,
        noises,
        enemiesDown,
        before: {
          enemies: shared.enemies,
          fragments: shared.fragments,
          rockets: shared.rockets,
          grenades: shared.grenades,
          planted: shared.planted,
        },
      },
    },
    events,
    cameraYaws: turns.map(({ cameraYaw }) => cameraYaw),
  };
}

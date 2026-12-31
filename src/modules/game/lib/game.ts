import type { BodiesPort } from '@/modules/game/lib/bodies';
import { characterTuningOf } from '@/modules/game/lib/character';
import { applyControls, headingToward } from '@/modules/game/lib/controls';
import type { LaserPort } from '@/modules/game/lib/cuttables';
import { enemyTargets, type PlayerView } from '@/modules/game/lib/enemies';
import { stepEnemySounds } from '@/modules/game/lib/enemySounds';
import { type CutPiece, stepFragments } from '@/modules/game/lib/fragments';
import { inHand } from '@/modules/game/lib/inventory';
import { beamEnd } from '@/modules/game/lib/laser';
import { jumped, stepPlayer } from '@/modules/game/lib/physics';
import { leftPlanted } from '@/modules/game/lib/planted';
import { playerId } from '@/modules/game/lib/seats';
import { clankLoudness, paceClatter } from '@/modules/game/lib/sound';
import type { GameEvent } from '@/modules/game/lib/step/events';
import { hearMatch } from '@/modules/game/lib/step/hearing';
import type { GameInput } from '@/modules/game/lib/step/input';
import type { MatchEvent } from '@/modules/game/lib/step/matchEvents';
import { stepBlasts } from '@/modules/game/lib/step/parts/blasts';
import { stepSquad } from '@/modules/game/lib/step/parts/drones';
import { stepFoes } from '@/modules/game/lib/step/parts/enemies';
import { stepLaser } from '@/modules/game/lib/step/parts/laser';
import { stepHerCharges } from '@/modules/game/lib/step/parts/planted';
import {
  knocked,
  sounded,
  type StepLog,
  type StepScene,
} from '@/modules/game/lib/step/parts/scene';
import { stepSurvival } from '@/modules/game/lib/step/parts/vitals';
import { stepArming, stepHerWeapon } from '@/modules/game/lib/step/parts/weapon';
import { crosshairPoint } from '@/modules/game/lib/step/readouts';
import type { GameSetup } from '@/modules/game/lib/step/setup';
import { type GameBefore, type GameState, ownerOf } from '@/modules/game/lib/step/state';
import { fighterTablesOf, weaponTablesOf } from '@/modules/game/lib/step/tables';
import { isAlive } from '@/modules/game/lib/vitals';

/**
 * The game's step as one pure function: the state of a whole game, what a step reads, and what it
 * causes outside itself (events, which the engine plays). The game it steps is `GameState`
 * (`lib/step/state.ts`), what it is played on `GameSetup` (`lib/step/setup.ts`), what she asks of
 * it `GameInput` (`lib/step/input.ts`) and what it causes `GameEvent` (`lib/step/events.ts`).
 */

/** What the step asks of the engine while it runs. */
export interface GamePorts<S, P extends CutPiece> {
  laser: LaserPort<S, P>;
  /**
   * The physics engine's world (`lib/bodies.ts`): stepped once a step. None until it has loaded
   * (it is WebAssembly, fetched apart), and none in a test that needs none.
   */
  bodies?: BodiesPort;
}

/** A step: the game after it, what it caused, and the camera's yaw (the keys turn it too). */
export interface GameStep {
  state: GameState;
  events: GameEvent[];
  cameraYaw: number;
}

/**
 * Her laser's beam as the last step left it (it is cast further down this one), or the warning
 * laser of a weapon she charges: the enemies fighting her get out of the way of either.
 */
function beamSeen({ laser, charging }: Pick<GameState, 'laser' | 'charging'>): PlayerView['beam'] {
  if (laser.beam) {
    return { from: laser.beam.origin, to: beamEnd(laser.beam) };
  }

  return charging?.laser ? { from: charging.laser.origin, to: charging.laser.end } : null;
}

export interface StepGameParams<S, P extends CutPiece> {
  input: GameInput;
  /** Seconds: the fixed step (`STEP`). */
  dt: number;
  setup: GameSetup;
  ports: GamePorts<S, P>;
}

/**
 * One fixed step of the whole game, in this order (each part reads what the ones before it did):
 *
 * 1. the controls: the weapon picked (1 to 4, or Q for her other one, `otherKey`; `pick`, the one
 *    put away let go of, `unequip`) and
 *    the switch to it (`stepSwitch`,
 *    `lib/inventory.ts`: the one in her hands going away, then the one picked coming up), the
 *    camera's yaw, her heading (to what the crosshair is on) and her move;
 * 2. the enemies (`stepEnemies`), hearing the last step's noises; their bolts and rockets are
 *    launched;
 * 3. the player (`stepPlayer`), against the blocks and the enemies where they now stand;
 * 4. her weapon (`stepShooting`), her launcher, her grenade launcher (a grenade is made only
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
 * Returns the game after it, what it caused outside itself (sounds, muzzle flashes, the score,
 * health, a respawn) in the order it happened, and the camera's yaw. The laser's work on meshes
 * goes through `ports.laser`, the physics engine's world through `ports.bodies`; everything else
 * is plain data.
 *
 * The order is here; the parts are in `lib/step/parts/`, each a function of the game as the parts
 * before it left it: her weapon picked and fired (`weapon.ts`: 1 and 4), the enemies
 * (`enemies.ts`: 2), the drones (`drones.ts`: 5), what lands and bursts (`blasts.ts`: 6 and 7),
 * the laser (`laser.ts`: 9) and her health (`vitals.ts`: 10). The parts that are one rule and
 * what is heard of it (3, 8, 11) are written out below. What they all read is one `StepScene`,
 * and what the step causes they write to its `StepLog` as they go (`step/parts/scene.ts`). What a
 * step reads of its setup again and again is kept for it (`lib/step/tables.ts`), not made again
 * sixty times a second.
 */
export function stepGame<S, P extends CutPiece>(
  state: GameState,
  { input, dt, setup, ports }: StepGameParams<S, P>,
): GameStep {
  const { level, content, tuning } = setup;
  const alive = isAlive(state.vitals);
  const armoury = weaponTablesOf(setup);
  /** What this step causes outside itself, in order: whose each is, and where. */
  const events: MatchEvent[] = [];
  // A game is a match of one: she is in seat 0, and her own sounds are made where she stood as the
  // step began.
  const log: StepLog = { events, noises: [], seat: 0, stood: state.player.position };
  const before: GameBefore = {
    player: state.player.position,
    enemies: state.enemies,
    drones: state.drones,
    fragments: state.fragments,
    rockets: state.rockets,
    grenades: state.grenades,
    planted: state.planted,
    targeting: state.targeting,
  };

  // 1. The weapon she picks, and the switch to it (`stepArming`). Then ←/→ turn the camera like
  // the mouse does, and she turns to what the crosshair is on (an enemy where it stood, else a
  // block or the floor), or to the circle of a salvo she charges or sends, walking or standing.
  // While down, you can still look around, but not move or turn.
  const arming = stepArming(state, { setup, input, alive, armoury, dt, log });
  const { intent } = input;
  const pointedAt = alive
    ? arming.salvo.phase === 'idle'
      ? crosshairPoint(setup, state, input.aim)
      : arming.salvo.center
    : null;
  const controlled = applyControls(
    alive ? intent : { forward: 0, strafe: 0, turn: intent.turn, jump: false },
    {
      aim: { cameraYaw: input.cameraYaw, heading: state.heading },
      pointing: pointedAt && headingToward(state.player.position, pointedAt),
      dt,
    },
  );
  const scene: StepScene = {
    setup,
    input,
    dt,
    alive,
    // A game is a match of one: she is in seat 0.
    me: playerId(0),
    armoury,
    fighters: fighterTablesOf(setup),
    bodies: ports.bodies,
    log,
  };

  // 2. Enemies move first and never into the player, so the player can treat them as solid.
  const foes = stepFoes(state, {
    scene,
    player: {
      position: state.player.position,
      alive,
      velocity: state.player.velocity,
      beam: beamSeen(state),
    },
    noises: state.noises,
  });

  // 3. The player, against the blocks and the enemies where they now stand.
  const targets = enemyTargets(foes.enemies);
  const character = characterTuningOf(setup);
  const moved = stepPlayer(state.player, {
    input: controlled.move,
    level: { halfExtent: level.halfExtent, blocks: [...level.blocks, ...targets] },
    dt,
    // Shift held, she runs; let go, she walks (her acceleration takes her from one to the other).
    speed: input.run ? character.speed : character.walkSpeed,
  });
  if (jumped(state.player, moved)) {
    sounded(log, 'jump', null);
  }

  // 4. The charges she has planted: each on its enemy where it now stands, and F sets off those
  // armed. Then her weapon: the one in her hand, fired as its mode reads the trigger.
  const charges = stepHerCharges(state.planted, { scene, enemies: foes.enemies });
  const held = inHand(setup.carried, arming.armed);
  const fired = stepHerWeapon(
    {
      weapons: arming.weapons,
      shots: state.shots,
      salvo: arming.salvo,
      rockets: foes.rockets,
      grenades: state.grenades,
      planted: charges.planted,
    },
    {
      scene,
      player: moved,
      arming,
      held,
      targets,
      enemies: foes.enemies,
      lastBeam: state.laser.beam,
      lastCharge: state.charging,
    },
  );

  // 5. The drones keep up with the player and shoot whatever comes close, and their interceptors
  // stop what the enemies fired.
  const squad = stepSquad(
    {
      drones: state.drones,
      droneShots: state.droneShots,
      interceptions: state.interceptions,
      bolts: foes.bolts,
      rockets: fired.rockets,
      grenades: fired.grenades,
    },
    { scene, owner: ownerOf(moved, state.vitals), targets },
  );

  // 6 and 7. What her shots and the drones' hit, then what the launchers fired: every burst an
  // explosion, every rocket fired a backblast behind its tube.
  const field = stepBlasts(
    {
      player: moved,
      enemies: foes.enemies,
      vitals: state.vitals,
      enemiesDown: state.enemiesDown,
      rockets: squad.rockets,
      grenades: squad.grenades,
      explosions: state.explosions,
      backblasts: state.backblasts,
      fragments: state.fragments,
    },
    {
      scene,
      gunHits: fired.hits,
      droneHits: squad.hits,
      enemyBackblasts: foes.backblasts,
      herBackblast: fired.backblast,
      herBursts: fired.burst ? [fired.burst, ...charges.bursts] : charges.bursts,
    },
  );

  // 8. The pieces of what has been cut up fall, tumble and settle, and are heard knocking into
  // things: the hardest knocks, a few a second, each as loud as it was hard.
  const pieces = stepFragments(field.fragments, level, dt);
  const clattered = paceClatter(state.clatter, { knocks: pieces.knocks, dt });
  for (const knock of clattered.heard) {
    knocked(log, 'clank', { at: knock.at, loudness: clankLoudness(knock) });
  }

  // 9. The laser: its beam, on as part 4 found it, where it goes, and what it cuts through this
  // step.
  const cut = stepLaser(
    {
      enemies: field.enemies,
      fragments: pieces.fragments,
      rockets: field.rockets,
      laser: state.laser,
      enemiesDown: field.enemiesDown,
    },
    {
      scene,
      port: ports.laser,
      before,
      beamOn: fired.beamOn,
      feet: field.player.position,
      hold: held.hold,
    },
  );

  // 10. Enemy bolts fly, and hurt the player when they land. Then what her drones repair, her own
  // healing, her going down and her respawn.
  const survived = stepSurvival(
    {
      vitals: field.vitals,
      bolts: squad.bolts,
      player: field.player,
      heading: controlled.heading,
      drones: squad.drones,
      weapons: fired.weapons,
      armed: arming.armed,
      switching: arming.switching,
      charging: fired.charging,
      before,
    },
    { scene, enemies: cut.enemies },
  );

  // Every hurt of the step has landed: a charge on an enemy it felled is gone, with no burst. If she
  // went down, all of hers burst in the next step (part 4).
  const planted = leftPlanted(fired.planted, cut.enemies);

  // 11. The enemies' own sounds, now that this step has settled who moved, fought and fell.
  const sounds = stepEnemySounds(state.enemySounds, {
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
  if (health !== Math.ceil(state.vitals.health)) {
    events.push({ kind: 'health', health, seat: 0 });
  }

  return {
    state: {
      player: survived.player,
      heading: survived.heading,
      vitals: survived.vitals,
      armed: survived.armed,
      previousArmed: arming.previousArmed,
      switching: survived.switching,
      weapons: survived.weapons,
      shots: fired.shots,
      salvo: fired.salvo,
      targeting: fired.targeting,
      // The weapon is on what its beam is on, while it has one.
      aim: cut.aim ?? fired.aim,
      laser: cut.laser,
      beam: cut.beam,
      charging: survived.charging,
      enemies: cut.enemies,
      bolts: survived.bolts,
      rockets: cut.rockets,
      grenades: field.grenades,
      planted,
      explosions: field.explosions,
      backblasts: field.backblasts,
      enemySounds: sounds.tracks,
      drones: survived.drones,
      droneShots: squad.droneShots,
      interceptions: squad.interceptions,
      fragments: cut.fragments,
      clatter: clattered.room,
      noises: log.noises,
      enemiesDown: cut.enemiesDown,
      before: survived.before,
    },
    // Heard after the step, as she hears them: from where she stood as it began, left and right
    // as the camera sees them once the keys have turned it.
    events: hearMatch(events, {
      seat: 0,
      listener: { position: state.player.position, yaw: controlled.cameraYaw },
      sounds: content.sounds.named,
    }),
    cameraYaw: controlled.cameraYaw,
  };
}

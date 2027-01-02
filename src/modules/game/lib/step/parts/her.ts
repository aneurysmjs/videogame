import { characterTuningOf } from '@/modules/game/lib/character';
import { applyControls, type ControlStep, headingToward } from '@/modules/game/lib/controls';
import type { Enemy, Target } from '@/modules/game/lib/enemies';
import type { Burst } from '@/modules/game/lib/explosions';
import type { Grenades } from '@/modules/game/lib/grenades';
import { inHand } from '@/modules/game/lib/inventory';
import { EYES, jumped, type PlayerState, stepPlayer } from '@/modules/game/lib/physics';
import { plantedBy, type PlantedCharges } from '@/modules/game/lib/planted';
import type { Rockets } from '@/modules/game/lib/rockets';
import { NO_SALVO } from '@/modules/game/lib/salvo';
import { type AimRay, aimWithin, type GameInput } from '@/modules/game/lib/step/input';
import type { SeatState } from '@/modules/game/lib/step/matchState';
import { hearArmed, moveHerCharges, setOffCharges } from '@/modules/game/lib/step/parts/planted';
import {
  type FiredBackblast,
  type GunHit,
  type HerScene,
  sounded,
  type StepScene,
} from '@/modules/game/lib/step/parts/scene';
import {
  type Arming,
  flyHerShots,
  type HerGunHit,
  inGunOrder,
  stepArming,
  stepHerWeapon,
} from '@/modules/game/lib/step/parts/weapon';
import { crosshairPoint } from '@/modules/game/lib/step/readouts';

/**
 * Her part of a step: what her input decides, her controls, her movement and her weapon (parts 1, 3
 * and 4). It runs once for each input she is given in the step: once in single-player, and online
 * twice while she catches up after a stall, and not at all while her inputs are late. What of hers
 * goes on whatever she asks goes on once a step, before it: her guns' shots in flight
 * (`flyHerShots`) and the charges planted (`moveHerCharges`).
 */

/** What the controls read and change of her: her weapons' picks, and where she points. */
type Steering = Arming & Pick<SeatState, 'player' | 'heading'>;

/** What she asked with one input, part 1 done: her weapon picked, her move and her heading. */
export interface Steered {
  input: GameInput;
  arming: Arming;
  controlled: ControlStep;
}

export interface SteerParams {
  scene: StepScene;
  input: GameInput;
  /** The enemies as they stand: what the crosshair may be on. */
  enemies: Enemy[];
}

/** `input` with its aim's ray held near her eyes, if it is one to be (`GameInput.aimReach`). */
function heldAim(input: GameInput, { position }: PlayerState): GameInput {
  const { aim, aimReach } = input;
  if (aimReach === undefined) {
    return input;
  }
  const held = aimWithin(aim, {
    from: { x: position.x, y: position.y + EYES, z: position.z },
    reach: aimReach,
  });

  return held === aim ? input : { ...input, aim: held };
}

/**
 * Part 1 of the step: the weapon she picks, and the switch to it (`stepArming`). Then ←/→ turn the
 * camera like the mouse does, and she turns to what the crosshair is on (an enemy, else a block or
 * the floor), or to the circle of a salvo she charges or sends, walking or standing. While down, she
 * can still look around, but not move or turn.
 */
export function steer(her: Steering, { scene, input: asked, enemies }: SteerParams): Steered {
  const { setup, alive, armoury, dt, log } = scene;
  const input = heldAim(asked, her.player);
  const arming = stepArming(her, { setup, input, alive, armoury, dt, log });
  const { intent } = input;
  const pointedAt = alive
    ? arming.salvo.phase === 'idle'
      ? crosshairPoint(setup, { enemies }, input.aim)
      : arming.salvo.center
    : null;
  const controlled = applyControls(
    alive ? intent : { forward: 0, strafe: 0, turn: intent.turn, jump: false },
    {
      aim: { cameraYaw: input.cameraYaw, heading: her.heading },
      pointing: pointedAt && headingToward(her.player.position, pointedAt),
      dt,
    },
  );

  return { input, arming, controlled };
}

/** What of a match her part reads and changes: her own, and what of hers the match moves. */
export interface HerThings {
  her: SeatState;
  rockets: Rockets;
  grenades: Grenades;
  planted: PlantedCharges;
}

export interface StepHerParams {
  scene: StepScene;
  /** What she asked with each input, in order. The first is steered already, before the enemies moved. */
  inputs: readonly GameInput[];
  first: Steered | null;
  /** The enemies where they now stand, and those of them that are up. */
  enemies: Enemy[];
  targets: readonly Target[];
}

/** Her after her part of a step, and what it hands the match's. */
export interface HerPart
  extends
    Omit<HerThings, 'her'>,
    Arming,
    Pick<SeatState, 'player' | 'heading' | 'shots' | 'targeting' | 'aim' | 'charging'> {
  /** The camera's yaw as her last input left it; `null`: she gave none. */
  cameraYaw: number | null;
  /** Whom her guns' shots hit in this step. */
  hits: readonly GunHit[];
  /** The backblasts of the rockets she fired. */
  backblasts: readonly FiredBackblast[];
  /** What burst without flying: a grenade cooked too long in her hand, and her charges. */
  bursts: readonly Burst[];
  /** Her laser's beam is on, along this line; `null`: off. */
  sight: AimRay | null;
  /** Her input is late, and her beam was on: it stays as the last step left it (`holdLaser`). */
  beamHeld: boolean;
}

/** None: the one list of each for every step in which nothing did. */
const NO_HITS: readonly HerGunHit[] = Object.freeze([]);
const NO_BACKBLASTS: readonly FiredBackblast[] = Object.freeze([]);
const NO_BURSTS: readonly Burst[] = Object.freeze([]);

/** What her weapon is doing once she is down and asks nothing: nothing. */
const LET_GO = { salvo: NO_SALVO, targeting: null, aim: null, charging: null } as const;

/**
 * Parts 3 and 4 of the step, for one player, once for each of her `inputs`: she moves, against the
 * blocks and the enemies where they now stand, F sets off her armed charges, and her weapon fires as
 * its mode reads the trigger. A second input is steered (part 1) after the first has moved her.
 *
 * With no input she stands as the last step left her, and so does her weapon, its timers and its
 * beam too: her page steps her by the inputs that are late, and they will be stepped here as they
 * come. Down, she lets go of it all the same.
 */
export function stepHer(
  { her, rockets, grenades, planted: plantedBefore }: HerThings,
  { scene, inputs, first, enemies, targets }: StepHerParams,
): HerPart {
  const { setup, alive, dt, log, me } = scene;
  // Once a step, whatever she asks: her shots in flight, and the charges, on what they are on.
  const flown = flyHerShots(her.shots, { scene, targets });
  const charges = moveHerCharges(plantedBefore, { scene, enemies });
  const beamOn = her.laser.beam !== null;
  const asleep: HerPart = {
    player: her.player,
    heading: her.heading,
    armed: her.armed,
    previousArmed: her.previousArmed,
    switching: her.switching,
    weapons: her.weapons,
    salvo: her.salvo,
    shots: flown.shots,
    targeting: her.targeting,
    aim: her.aim,
    charging: her.charging,
    rockets,
    grenades,
    planted: charges.planted,
    cameraYaw: null,
    hits: flown.hits,
    backblasts: NO_BACKBLASTS,
    bursts: charges.bursts,
    sight: null,
    beamHeld: alive && beamOn,
  };
  if (!first) {
    hearArmed(log, { before: plantedBefore, planted: charges.planted });

    return alive ? asleep : { ...asleep, ...LET_GO };
  }

  const character = characterTuningOf(setup);
  const level = { halfExtent: setup.level.halfExtent, blocks: [...setup.level.blocks, ...targets] };
  let now = asleep;
  let shotHits: readonly HerGunHit[] = NO_HITS;
  let burstInHand: readonly Burst[] = NO_BURSTS;
  let chargeBursts = charges.bursts;
  for (let n = 0; n < inputs.length; n++) {
    const steered = n === 0 ? first : steer(now, { scene, input: inputs[n], enemies });
    const { input, arming, controlled } = steered;
    const moved: PlayerState = stepPlayer(now.player, {
      input: controlled.move,
      level,
      dt,
      // Shift held, she runs; let go, she walks (her acceleration takes her from one to the other).
      speed: input.run ? character.speed : character.walkSpeed,
    });
    if (jumped(now.player, moved)) {
      sounded(log, 'jump', null);
    }

    // F sets off those armed, and is heard if she had any planted: a click if none is armed.
    const pressed = alive && input.detonate === true;
    const out = pressed ? plantedBy(n === 0 ? plantedBefore : now.planted, me) : 0;
    const setOff = out > 0 ? setOffCharges(now.planted, { scene, enemies }) : null;
    const left = setOff ? setOff.planted : now.planted;
    if (n === 0) {
      hearArmed(log, { before: plantedBefore, planted: left });
    }
    if (setOff) {
      sounded(log, setOff.bursts.length > 0 ? 'detonate' : 'plantRefused', null);
      if (setOff.bursts.length > 0) {
        chargeBursts = [...chargeBursts, ...setOff.bursts];
      }
    }

    const held = inHand(setup.carried, arming.armed);
    const herScene: HerScene = { ...scene, input };
    const fired = stepHerWeapon(
      {
        weapons: arming.weapons,
        shots: now.shots,
        salvo: arming.salvo,
        rockets: now.rockets,
        grenades: now.grenades,
        planted: left,
      },
      {
        scene: herScene,
        player: moved,
        arming,
        held,
        targets,
        enemies,
        rolledFrom: n === 0 ? her.shots : now.shots,
        beamWas: n === 0 ? beamOn : now.sight !== null,
        lastCharge: now.charging,
      },
    );
    if (fired.hits.length > 0) {
      shotHits = [...shotHits, ...fired.hits];
    }
    if (fired.burst) {
      burstInHand = [...burstInHand, fired.burst];
    }
    now = {
      player: moved,
      heading: controlled.heading,
      armed: arming.armed,
      previousArmed: arming.previousArmed,
      switching: arming.switching,
      weapons: fired.weapons,
      salvo: fired.salvo,
      shots: fired.shots,
      targeting: fired.targeting,
      aim: fired.aim,
      charging: fired.charging,
      rockets: fired.rockets,
      grenades: fired.grenades,
      planted: fired.planted,
      cameraYaw: controlled.cameraYaw,
      hits: NO_HITS,
      backblasts: fired.backblast ? [...now.backblasts, fired.backblast] : now.backblasts,
      bursts: NO_BURSTS,
      sight: fired.beamOn ? input.aim : null,
      beamHeld: false,
    };
  }

  return {
    ...now,
    hits: inGunOrder({ shots: now.shots, hits: flown.hits }, shotHits),
    bursts: burstInHand.length > 0 ? [...burstInHand, ...chargeBursts] : chargeBursts,
  };
}

import { backblastOf } from '@/modules/game/lib/backblast';
import { PHYSICS } from '@/modules/game/lib/bodies';
import {
  chargeFilled,
  type ChargeStep,
  type ChargeTuning,
  type Lock,
  lockOn,
  stepCharge,
} from '@/modules/game/lib/charge';
import type { Enemy, Target } from '@/modules/game/lib/enemies';
import type { Burst } from '@/modules/game/lib/explosions';
import { intervalOf, pullTrigger } from '@/modules/game/lib/fire';
import { type Grenades, launchGrenade, lobShot } from '@/modules/game/lib/grenades';
import { type HandlingTuning, spreadShot, turnAim } from '@/modules/game/lib/handling';
import type { HitscanTuning } from '@/modules/game/lib/hitscan';
import { launchProjectile } from '@/modules/game/lib/inFlight';
import {
  inHand,
  otherKey,
  pick,
  stepSwitch,
  switchPhaseOf,
  type SwitchPhase,
  type WeaponKey,
  type WeaponSwitch,
} from '@/modules/game/lib/inventory';
import type { Level, Vec3 } from '@/modules/game/lib/level';
import { magazineOf } from '@/modules/game/lib/magazine';
import type { PlayerState } from '@/modules/game/lib/physics';
import { plantedBy, type PlantedCharges } from '@/modules/game/lib/planted';
import { fireRocket, type Rockets } from '@/modules/game/lib/rockets';
import {
  chargeShare,
  NO_SALVO,
  type Salvo,
  stepSalvo,
  type Targeting,
} from '@/modules/game/lib/salvo';
import {
  EMPTY_SHOTS,
  fireShot,
  flyShots,
  muzzleFor,
  scanLine,
  SHOOTING,
  type Shot,
  type Shots,
  type Trigger,
} from '@/modules/game/lib/shooting';
import { aimShot, coneNow, rocketShot, sightedShot } from '@/modules/game/lib/step/parts/aim';
import { stepHerPlanting } from '@/modules/game/lib/step/parts/planted';
import {
  type FiredBackblast,
  type GunHit,
  sounded,
  type StepLog,
  type StepScene,
  type HerScene,
} from '@/modules/game/lib/step/parts/scene';
import { stepHerThrow } from '@/modules/game/lib/step/parts/throw';
import type { Charging, HerShots } from '@/modules/game/lib/step/state';
import { tunedWeaponOf } from '@/modules/game/lib/step/tables';
import { add } from '@/modules/game/lib/vec3';
import {
  type CarriedWeapon,
  firesShots,
  laserOf,
  type TunedWeapon,
  weaponCategory,
} from '@/modules/game/lib/weaponRegistry';
import {
  ask,
  canFire,
  fire,
  holdCharge,
  loaded,
  outOfRounds,
  recharge,
  recoil,
  reload,
  setWeapon,
  unequip,
  update,
  type WeaponContext,
  type WeaponState,
  weaponStateOf,
  type WeaponStates,
} from '@/modules/game/lib/weaponState';

/**
 * Her weapons in a step (`lib/game.ts`): the weapon she picks and the switch to it (part 1), and
 * the one in her hand, fired as its mode reads the trigger and its lifecycle allows (part 4).
 */

/**
 * Whether a weapon is in her hand with her up, whether it fires over time (a salvo of it on its way
 * out, or its beam on), and its part in a switch under way.
 */
interface Holding {
  held: boolean;
  sending: boolean;
  switching: SwitchPhase | null;
}

/** What `tuned`'s lifecycle is read with (`lib/weaponState.ts`), held as said. */
function contextOf(tuned: TunedWeapon, { held, sending, switching }: Holding): WeaponContext {
  return {
    magazine: tuned.magazine,
    interval: intervalOf(tuned.fire),
    held,
    sending,
    switching,
    recharges: tuned.plant !== null,
  };
}

/** No one hit: what her weapon hits in a step it fires no shot that hits at once. */
const NO_HITS: readonly HerGunHit[] = Object.freeze([]);

/** The trigger of someone who is down: let go of, whatever the button does. */
const RELEASED: Trigger = Object.freeze({ held: false, pressed: false });

/** Which of her weapons she has picked, the switch to it, and what a pick changes of the rest. */
export interface Arming {
  armed: WeaponKey;
  previousArmed: WeaponKey | null;
  switching: WeaponSwitch | null;
  weapons: WeaponStates;
  salvo: Salvo;
}

export interface StepArmingParams extends Pick<
  HerScene,
  'setup' | 'input' | 'alive' | 'armoury' | 'dt'
> {
  /** What the step has caused so far: a pick is one of hers. */
  log: StepLog;
}

/**
 * Part 1 of the step, the weapon she picks: 1 to 4 pick a weapon, and Q her other one, while she
 * is up and has one on that key, and the switch to it goes on: the one in her hands goes away,
 * then the one picked comes up, each at its own speed; it fires only once it is up.
 */
export function stepArming(
  arming: Arming,
  { setup, input, alive, armoury, dt, log }: StepArmingParams,
): Arming {
  let { armed, previousArmed, switching, weapons, salvo } = arming;
  const { pick: pressed = null, swap = false } = input;
  const key =
    pressed ?? (swap ? otherKey(armed, { carried: setup.carried, previous: previousArmed }) : null);
  // Refused while she is down, for the key already picked, and for a key she carries nothing on.
  const picked =
    key === null ? null : pick({ armed, switching }, { carried: setup.carried, key, alive });
  if (picked && picked.armed !== armed) {
    // The weapon she had picked is put away at once, as the switch begins (`unequip`): it stops
    // reloading (its rounds stay as they were), a click kept for it is not fired when it comes
    // back, and a salvo of it goes no further. What she picks is as its record left it.
    const away = tunedWeaponOf(setup, inHand(setup.carried, armed).weapon.id);
    const putAway = unequip(
      weaponStateOf(weapons, away.id),
      contextOf(away, {
        held: true,
        sending: salvo.phase === 'firing',
        switching: switchPhaseOf({ armed, switching }, armed),
      }),
    );
    weapons = setWeapon(weapons, away.id, putAway);
    salvo = NO_SALVO;
    previousArmed = armed;
    ({ armed, switching } = picked);
    log.events.push({ kind: 'armed', key: armed, seat: log.seat });
  }
  // The switch counts this step's time, so one that takes none is over in the step it was picked.
  ({ armed, switching } = stepSwitch(
    { armed, switching },
    { carried: setup.carried, switches: armoury.switches, dt },
  ));

  return { armed, previousArmed, switching, weapons, salvo };
}

/** One of her guns' shots hit an enemy: which gun's, too. */
export interface HerGunHit extends GunHit {
  gun: string;
}

/** Her guns' shots after a step in flight, and whom they hit in it. */
export interface HerShotsFlown {
  shots: HerShots;
  /** Gun by gun, each taking its gun's damage. */
  hits: readonly HerGunHit[];
}

export interface FlyHerShotsParams {
  scene: Pick<StepScene, 'setup' | 'dt'>;
  /** The enemies up, as they stand now. */
  targets: readonly Target[];
}

/** `targets` hit by `gun`, each taking its `damage`. */
function hitsOf(gun: TunedWeapon, targets: readonly number[]): HerGunHit[] {
  return targets.map((target) => ({ gun: gun.id, target, damage: gun.tuning.damage }));
}

/**
 * Her guns' shots in flight, a step on, each gun's as its own say, whichever she holds. Once a
 * step, whether she asks anything of it or not: what she fires in it flies from the next.
 */
export function flyHerShots(
  flying: HerShots,
  { scene: { setup, dt }, targets }: FlyHerShotsParams,
): HerShotsFlown {
  const hits: HerGunHit[] = [];
  const shots: Record<string, Shots> = {};
  for (const id of Object.keys(flying)) {
    const own = tunedWeaponOf(setup, id);
    const flown = flyShots(flying[id], { level: setup.level, dt, weapon: own.tuning, targets });
    shots[id] = flown.state;
    if (flown.hits.length > 0) {
      hits.push(...hitsOf(own, flown.hits));
    }
  }

  return { shots, hits };
}

/**
 * Whom her guns' shots hit in a step, gun by gun: those in flight, then those that hit at once as
 * they were fired. An enemy's hurts are summed in this order, and it looks where the first came
 * from.
 */
export function inGunOrder(
  { shots, hits }: HerShotsFlown,
  fired: readonly HerGunHit[],
): readonly HerGunHit[] {
  return fired.length === 0
    ? hits
    : Object.keys(shots).flatMap((gun) => [...hits, ...fired].filter((hit) => hit.gun === gun));
}

interface ChargeShownParams {
  /** The weapon charging, by its id, and its charge as tuned. */
  weapon: string;
  tuning: ChargeTuning;
  /** How far its shot reaches, hitting at once: `null`, as far as a shot flies. */
  hitscan: HitscanTuning | null;
  charged: ChargeStep;
  /** Its gun fired in this step. */
  fired: boolean;
  /** The shot it would fire now, and the enemy it is locked onto. */
  aimed: Shot | null;
  lock: Lock | null;
  level: Level;
  targets: readonly Target[];
}

/**
 * A charge as it is drawn and as the enemies see it: its warning laser along the very line its
 * shot would take now, from her muzzle (`scanLine`); full and dark in the step it fires. `null`
 * while it is not charging.
 */
function chargeShown({
  weapon,
  tuning,
  hitscan,
  charged,
  fired,
  aimed,
  lock,
  level,
  targets,
}: ChargeShownParams): Charging | null {
  if (charged.fires && fired) {
    return { weapon, share: 1, laser: null, locked: lock?.target ?? null };
  }
  if (charged.charged === null) {
    return null;
  }

  const line =
    tuning.laser && aimed
      ? scanLine(aimed, { hitscan: hitscan ?? { range: SHOOTING.reach }, level, targets })
      : null;

  return {
    weapon,
    share: chargeFilled(charged.charged, tuning),
    laser: line && aimed && { origin: aimed.origin, end: line.to, striking: line.hit !== null },
    locked: lock?.target ?? null,
  };
}

/** What of the game the weapon in her hand reads and changes. */
export interface HerWeapons {
  weapons: WeaponStates;
  /** Her guns' shots, as the step has flown them (`flyHerShots`). */
  shots: HerShots;
  salvo: Salvo;
  rockets: Rockets;
  grenades: Grenades;
  /** The charges planted, everyone's: hers count against her cap. */
  planted: PlantedCharges;
}

export interface StepHerWeaponParams {
  scene: HerScene;
  /** Her, as the step has moved her. */
  player: PlayerState;
  /** The weapon she has picked, and the switch to it (`stepArming`). */
  arming: Pick<Arming, 'armed' | 'switching'>;
  /** The weapon in her hands, as she carries it. */
  held: CarriedWeapon;
  /** The enemies up, as they stand now. */
  targets: readonly Target[];
  /** Every enemy as it now stands and turns: what a charge she plants sticks to. */
  enemies: readonly Enemy[];
  /**
   * Her guns' shots as this is the first to fire since: what she fires is rolled from how many
   * there had been, before this step flew them.
   */
  rolledFrom: HerShots;
  /** Her laser's beam was on as she last asked: on through that step, it heated the laser. */
  beamWas: boolean;
  /** The charge of the weapon in her hand as the last step left it: what it was locked onto. */
  lastCharge: Charging | null;
}

/** Her weapons after their part of a step, and what it hands the parts after it. */
export interface HerWeaponFired extends HerWeapons {
  /**
   * The circle a salvo falls on, and while it charges the very arc a grenade would leave on; or the
   * arc of the grenade she is about to throw, or the spot of the charge she is about to plant.
   */
  targeting: Targeting | null;
  /** What her weapon is on: whatever the trigger is held on, between shots too. */
  aim: Vec3 | null;
  /** The charge of the weapon in her hand as this step leaves it. */
  charging: Charging | null;
  /** Whom her shot hit, if it hit at once. */
  hits: readonly HerGunHit[];
  /** The backblast of the rocket she fired, if she fired one. */
  backblast: FiredBackblast | null;
  /** The grenade that burst in her hand, cooked too long, if one did. */
  burst: Burst | null;
  /** Her laser's beam is on in this step: cast, and what it cuts, is the laser's part. */
  beamOn: boolean;
}

/**
 * Part 4 of the step, her weapon: the one in her hand fires as its mode reads the trigger
 * (`pullTrigger`), as fast as its fire rate allows, and as its magazine allows (one without fires
 * as it will). Each of her weapons keeps its own record (`weapons`) and goes through one lifecycle
 * (`lib/weaponState.ts`): time passes for every one first, in her hand or not (`update`); the
 * shots the trigger asks of the one in her hand are kept (`ask`); it fires only if its lifecycle
 * says it may (`canFire`), and is told when it did (`fire`); then it reloads, on the key or by
 * itself once empty (`reload`). What a shot is is each weapon's own. Once for each input of hers:
 * her guns' shots in flight go on apart, once a step (`flyHerShots`).
 */
export function stepHerWeapon(
  hers: HerWeapons,
  {
    scene,
    player,
    arming,
    held,
    targets,
    enemies,
    rolledFrom,
    beamWas,
    lastCharge,
  }: StepHerWeaponParams,
): HerWeaponFired {
  const { setup, input, dt, alive, armoury, bodies, log, me } = scene;
  const { level, world } = setup;
  const { shots } = hers;
  let { weapons, salvo, rockets, grenades, planted } = hers;
  const id = held.weapon.id;
  /** The weapon picked's part in the switch: `equipping` until it is up. */
  const coming = switchPhaseOf(arming, arming.armed);

  const updated = update(weapons, {
    magazines: armoury.magazines,
    heats: armoury.heats,
    handlings: armoury.handlings,
    // Her laser's beam as the last step left it: on through that step, it heated the laser.
    beam: beamWas ? (laserOf(setup.carried)?.weapon.id ?? null) : null,
    dt,
  });
  weapons = updated.weapons;
  // A magazine full again in this step fires in it.
  if (updated.reloaded) {
    sounded(log, 'reloaded', null);
  }
  // Her laser too hot to go on: its beam goes off in this step, and it stays off until it is cold.
  if (updated.overheated) {
    sounded(log, 'laserOverheat', null);
  }
  /** The weapon in her hand as tuned now. */
  const tuned = tunedWeaponOf(setup, id);
  const firing = tuned.fire;
  const trigger = alive ? input.trigger : RELEASED;
  /** What it fires, if it is a launcher: its rockets, or its grenades. */
  const rocketry = armoury.projectiles.rockets[id] ?? null;
  const lobbing = armoury.projectiles.grenades[id] ?? null;
  /** What it fires (the registry's `weaponCategory`): its beam, rockets, grenades or shots. */
  const category = weaponCategory(tuned);
  const beaming = category === 'beam';
  const gun = firesShots(category);
  /**
   * How its lifecycle reads it: in her hand while she is up, and firing over time or not (a salvo
   * of it on its way out, its beam on).
   */
  const using = contextOf(tuned, {
    held: alive,
    sending: beaming ? beamWas : salvo.phase === 'firing',
    switching: coming,
  });
  // What the trigger asks of it, read through its mode, and its record with the shots asked kept
  // until it may fire them (a press while it cools down, the rest of a burst).
  const was = weaponStateOf(weapons, id);
  const pulled = pullTrigger({ fire: firing, trigger, pending: was.pending });
  const asked = ask(was, pulled.pending, using);
  // A weapon fired on a charge of its own (`lib/charge.ts`) charges from a press while the trigger
  // is held, and fires by itself once full, at what the crosshair is on then; let go of first, it
  // fires nothing. Nothing charges while it may not fire.
  const charged =
    tuned.charge &&
    stepCharge(asked.charge, { tuning: tuned.charge, trigger, able: canFire(asked, using), dt });
  // A grenade thrown by hand is aimed from a press while the trigger is held, and leaves as it is
  // let go of (`lib/throw.ts`): the seconds she has held it are kept as a charge's are.
  const thrown =
    tuned.throw && lobbing
      ? stepHerThrow({
          scene,
          player,
          tuning: tuned.throw,
          grenade: lobbing,
          hold: held.hold,
          held: asked.charge,
          trigger,
          able: canFire(asked, using),
          targets,
        })
      : null;
  // A charge she plants likewise: held, she sees the spot, and let go of, it is planted there
  // (`lib/planted.ts`).
  const planting =
    tuned.plant &&
    stepHerPlanting({
      scene,
      player,
      weapon: id,
      tuning: tuned.plant,
      planted,
      held: asked.charge,
      trigger,
      able: canFire(asked, using),
      enemies,
    });
  const filling = charged ? charged.charged : ((thrown ?? planting)?.held ?? null);
  const kept: WeaponState =
    charged || thrown || planting ? holdCharge(asked, filling, using) : asked;
  weapons = setWeapon(weapons, id, kept);
  /** It charges on through this step: its laser is shown along where its shot would go. */
  const charging = charged !== null && charged.charged !== null;
  // Empty or reloading, it does not fire, nor come up at what the crosshair is on.
  const ready = loaded(kept, using);
  // It may fire now: its cooldown is over, or it fires over time (a salvo, a beam).
  const mayFire = canFire(kept, using);
  // A launcher with a salvo is fired by it, not by the trigger: the crosshair gives it its way, and
  // how long the trigger is held its range. A beam is aimed in the laser's part, at the meshes
  // themselves.
  const salvoing = alive && lobbing ? tuned.salvo : null;
  const wantsToFire =
    ready && !salvoing && !beaming && !planting && (charged ? charged.fires : pulled.wants);
  // How her gun handles (`lib/handling.ts`): its recoil has turned her aim from the crosshair, so
  // its shot goes where the turned ray points (the first, settled, to the crosshair).
  const handling: HandlingTuning | null = gun ? tuned.handling : null;
  const sight =
    handling && kept.handling
      ? { ...input.aim, direction: turnAim(input.aim.direction, kept.handling) }
      : input.aim;
  // Charging, it is aimed as it would fire: its laser is cast along that shot.
  const crosshair =
    wantsToFire || charging
      ? aimShot({ aim: sight, level, feet: player.position, hold: held.hold, targets })
      : null;
  // A charge locks onto an enemy in sight within its aim area (`lockOn`), the one it was locked
  // onto last step first: its laser, and its shot as it fires, go to the middle of its body. Her
  // aim stays where she put it.
  const lock =
    tuned.charge && crosshair
      ? lockOn({
          sight,
          muzzle: crosshair.origin,
          area: tuned.charge.aimArea,
          range: (tuned.hitscan ?? { range: SHOOTING.reach }).range,
          blocks: level.blocks,
          targets,
          kept: lastCharge?.weapon === id ? lastCharge.locked : null,
        })
      : null;
  const aimed: Shot | null = lock
    ? { origin: muzzleFor(player.position, lock.point, held.hold), target: lock.point }
    : crosshair;
  /** Her guns' shots, the one in her hand's among them if it is a gun (`gunsOf` made the rest). */
  const flying: HerShots =
    gun && !Object.hasOwn(shots, id) ? { ...shots, [id]: EMPTY_SHOTS } : shots;
  /** What her shot's place in its spread and its sideways kick are rolled from: a game replays. */
  const rolled = [world.seed, (rolledFrom[id] ?? EMPTY_SHOTS).nextId];
  // It goes somewhere within its spread round that line, as wide as her firing, her going and
  // being in the air make it.
  const sent =
    gun && mayFire && wantsToFire && aimed
      ? handling
        ? spreadShot(aimed, {
            cone: coneNow(setup, { tuning: handling, handling: kept.handling, player }),
            roll: rolled,
          })
        : aimed
      : null;
  // With a hitscan it hits at once the first thing on its way from her muzzle to what the crosshair
  // is on and beyond, up to its range, among the enemies as they stand now; without, it flies.
  const shot =
    sent &&
    fireShot(flying[id], sent, {
      level,
      weapon: tuned.tuning,
      hitscan: tuned.hitscan,
      targets,
    });
  const shotFired = shot !== null && shot.fired !== null;
  if (shotFired) {
    // It kicks: her aim climbs and wanders, and its spread grows, for the next shot.
    const gone = fire(kept, using);
    weapons = setWeapon(
      weapons,
      id,
      handling ? recoil(gone, { tuning: handling, roll: [...rolled, 0] }) : gone,
    );
  }
  const shownCharge =
    tuned.charge && charged
      ? chargeShown({
          weapon: id,
          tuning: tuned.charge,
          hitscan: tuned.hitscan,
          charged,
          fired: shotFired,
          aimed,
          lock,
          level,
          targets,
        })
      : null;
  // A rocket goes into the physics engine's world, so none is made before that has loaded.
  // Her launcher allows for the drop: its tube pointed over the crosshair's point.
  const sighted =
    rocketry && aimed
      ? sightedShot({ shot: aimed, rocket: rocketry, feet: player.position, hold: held.hold })
      : null;
  const launched = rocketry !== null && sighted !== null && mayFire && !!bodies;
  let backblast: FiredBackblast | null = null;
  if (launched) {
    const shotOff = rocketShot({
      shot: sighted,
      level,
      feet: player.position,
      hold: held.hold,
      targets,
      reach: rocketry.reach,
    });
    rockets = fireRocket(rockets, { shot: shotOff, rocket: rocketry, by: me });
    // Out of the back of her tube, pointed as it is.
    const cone = backblastOf({ shot: sighted, back: held.hold.length });
    if (cone) {
      backblast = { cone, tuning: rocketry.launcher, weapon: rocketry.weapon, by: me };
    }
    weapons = setWeapon(weapons, id, fire(kept, using));
  }
  // A grenade is sent up the arc that lands it on the crosshair, or where its salvo says, the
  // weapon pointed along it. It goes into the physics engine's world, so none is made, and no
  // salvo charged, before that has loaded.
  const salvoed =
    salvoing &&
    stepSalvo(salvo, {
      tuning: salvoing,
      trigger,
      able: ready && !!bodies,
      rested: mayFire,
      rounds: tuned.magazine ? magazineOf(kept.magazine, tuned.magazine).rounds : salvoing.count,
      feet: player.position,
      sight: input.aim,
      ground: level,
      roll: [world.seed, grenades.nextId],
      dt,
    });
  salvo = salvoed ? salvoed.salvo : NO_SALVO;
  const lobAt = salvoed ? salvoed.target : (aimed?.target ?? null);
  const lob =
    lobbing && lobAt
      ? lobShot({
          feet: player.position,
          target: lobAt,
          hold: held.hold,
          speed: lobbing.speed,
          gravity: PHYSICS.gravity * lobbing.grenade.gravityScale,
        })
      : null;
  // What it carries off of her own going, over the floor.
  const leaving =
    lobbing &&
    lob &&
    add(
      lob.velocity,
      { x: player.velocity.x, y: 0, z: player.velocity.z },
      lobbing.grenade.inherit,
    );
  const lobbed =
    lobbing !== null &&
    lob !== null &&
    leaving !== null &&
    !!bodies &&
    mayFire &&
    (!salvoed || salvoed.fires);
  if (lobbed) {
    grenades = launchGrenade(grenades, {
      from: lob.origin,
      velocity: leaving,
      grenade: lobbing,
      by: me,
      steady: salvoed !== null,
    });
    weapons = setWeapon(weapons, id, fire(kept, using));
  }
  // Thrown by hand it leaves with what is left of its fuse; run out, it bursts there. Either way it
  // is gone from her hand, a round spent, with an id of its own.
  let burst: Burst | null = null;
  if (thrown?.thrown && lobbing) {
    grenades = launchGrenade(grenades, {
      ...thrown.thrown,
      grenade: lobbing,
      by: me,
    });
    weapons = setWeapon(weapons, id, fire(kept, using));
  }
  if (thrown?.burst) {
    burst = { id: grenades.nextId, at: thrown.burst, weapon: id, by: me, struck: null };
    grenades = { ...grenades, nextId: grenades.nextId + 1 };
    weapons = setWeapon(weapons, id, fire(kept, using));
  }
  if (planting?.planted) {
    const { at, normal, on } = planting.planted;
    planted = launchProjectile(planted, (made) => ({
      id: made,
      weapon: id,
      by: me,
      on,
      position: at,
      normal,
      phase: 'placing',
      age: 0,
    }));
    weapons = setWeapon(weapons, id, fire(kept, using));
  }
  // The circle a salvo falls on, and while it charges the very arc a grenade would leave on.
  const circle: Targeting | null =
    salvoing && salvo.phase !== 'idle'
      ? {
          weapon: id,
          center: salvo.center,
          radius: salvoing.radius,
          charge: salvo.phase === 'charging' ? chargeShare(salvo.elapsed, salvoing) : 1,
          lob:
            salvo.phase === 'charging' && lobbing && lob && leaving
              ? {
                  from: lob.origin,
                  velocity: leaving,
                  gravity: PHYSICS.gravity * lobbing.grenade.gravityScale,
                  seconds: lobbing.grenade.fuse,
                }
              : null,
        }
      : null;
  // Her laser: its beam is on while the trigger is held and it may fire: from a step it may come on
  // in (its fire rate between two beams), for as long as the trigger is held. Coming on is a shot.
  const beamOn = beaming && pulled.wants && mayFire;
  if (beamOn && !beamWas) {
    weapons = setWeapon(weapons, id, fire(kept, using));
  }
  // The weapon is on whatever the trigger is held on, between shots too: up the arc, for grenades.
  const aim =
    thrown?.aim ??
    planting?.aim ??
    lob?.aim ??
    sighted?.target ??
    sent?.target ??
    aimed?.target ??
    null;
  const fired = shotFired || launched || lobbed;
  if (fired) {
    sounded(
      log,
      launched ? 'rocketLaunch' : lobbed ? 'grenadeLaunch' : charged ? 'chargedShot' : 'playerShot',
      null,
    );
    log.noises.push({ kind: 'gunfire', at: player.position });
    log.events.push({ kind: 'playerFired', recoil: tuned.recoil, seat: log.seat });
  }
  // A throw is no shot: its pin is heard as she takes aim, and it as it leaves; nothing flashes,
  // and no enemy hears it.
  if (thrown && asked.charge === null && (thrown.held !== null || thrown.thrown)) {
    sounded(log, 'grenadePin', null);
  }
  if (thrown?.thrown) {
    sounded(log, 'grenadeThrow', null);
  }
  // Nor is a charge planted: it is heard going on, or refused, with a click.
  if (planting?.planted) {
    sounded(log, 'plant', planting.planted.at);
  }
  if (planting?.refused) {
    sounded(log, 'plantRefused', null);
  }
  // A trigger pressed on an empty magazine clicks, reloading or not. One she plants clicked already.
  if (trigger.pressed && !planting && outOfRounds(kept, using)) {
    sounded(log, 'dryFire', null);
  }
  // A reload begins on the reload key while it is not full, and by itself once it is empty (the
  // last round gone, or taken up empty). A salvo on its way out is not cut short by it; one
  // charging is called off by it (it can no longer fire). A charge she plants fills by itself.
  const spent = weaponStateOf(weapons, id);
  const after = contextOf(tuned, {
    held: alive,
    sending: beaming ? beamOn : salvo.phase === 'firing',
    switching: coming,
  });
  const reloading =
    !tuned.plant && (input.reload || outOfRounds(spent, after)) ? reload(spent, after) : spent;
  if (reloading !== spent) {
    weapons = setWeapon(weapons, id, reloading);
    sounded(log, 'reload', null);
  }
  // Its cooldown: with room for another under her cap (the last one burst, or is gone), it comes back
  // in `reload` seconds, whatever she holds. She comes back up with it anyway.
  if (alive && plantedBy(planted, me) < setup.character.carries.charges) {
    for (const plant of Object.keys(armoury.plants)) {
      const empty = weaponStateOf(weapons, plant);
      weapons = setWeapon(weapons, plant, recharge(empty, armoury.magazines[plant] ?? null));
    }
  }
  if (launched) {
    log.events.push({ kind: 'reloading', seconds: intervalOf(firing), seat: log.seat });
  }

  return {
    weapons,
    shots: shot ? { ...flying, [id]: shot.state } : flying,
    salvo,
    rockets,
    grenades,
    planted,
    targeting: thrown ? thrown.targeting : planting ? planting.targeting : circle,
    aim,
    charging: shownCharge,
    hits: shot ? hitsOf(tuned, shot.hits) : NO_HITS,
    backblast,
    burst,
    beamOn,
  };
}

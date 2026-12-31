import type {
  BodiesPort,
  BodiesStep,
  BodyState,
  Membership,
  Mover,
  RodSpec,
  Touch,
} from '@/modules/game/lib/bodies';
import type { BlastTuning, Burst, Shooter } from '@/modules/game/lib/explosions';
import type { FragmentSpec, Knock } from '@/modules/game/lib/fragments';
import {
  type Ended,
  endFlight,
  type Fate,
  type InFlight,
  launchProjectile,
  type ProjectileInFlight,
} from '@/modules/game/lib/inFlight';
import type { Vec3 } from '@/modules/game/lib/level';
import type { Shot } from '@/modules/game/lib/shooting';
import {
  add,
  dot,
  facingAlong,
  length,
  type Quat,
  rotate,
  scale,
  sub,
  unit,
  ZERO,
} from '@/modules/game/lib/vec3';

/**
 * Rockets, as plain data plus pure functions: a launcher's shots, one of the projectile engine's
 * two bodies (`lib/projectiles.ts`). A rocket is a rod in the physics engine's world (Rapier,
 * through `BodiesPort`), as a grenade is a ball: it leaves the tube at its weapon's speed, its
 * motor lights a moment later and pushes it along its nose for as long as it burns, the air drags
 * on it, gravity pulls it down, and its fins hold its nose into its flight. The rules give it each
 * step's push (`rocketImpulse`) and point it (`finsHold`); the world moves it and says what it
 * touched. It bursts where its nose meets something (a block, the floor, someone) or where its
 * range runs out: its blast is the explosions' (`lib/explosions.ts`). Not before its fuze arms, a
 * few metres out of the tube: what it meets nearer than that it does not burst on. It is a dud
 * then, which bounces off and tumbles on, its motor burning, hurts whoever it hit with the blow
 * alone, and is gone a few seconds later. How one is made and how one ends are the engine's
 * (`lib/inFlight.ts`). The laser cuts a rocket in flight: then nothing bursts.
 */

/**
 * What makes a weapon a launcher, and what its rockets do: how far one goes, its blast, its motor,
 * and the body it is in the world. How fast it leaves the tube is its weapon's `speed`, and how
 * often it fires its weapon's `fire`.
 */
export interface LauncherTuning extends BlastTuning {
  /** Metres a rocket flies before it bursts on its own. */
  range: number;
  /**
   * Metres it flies before its fuze arms: what it touches nearer than that it does not burst on
   * (a dud), so the one who fires it is never in its blast from that.
   */
  armDistance: number;
  /** Newtons its motor pushes it with, along its nose, while it burns. */
  thrust: number;
  /** Seconds its motor burns. */
  motorBurn: number;
  /** Seconds after it leaves the tube that its motor lights: it coasts out of the tube first. */
  motorDelay: number;
  /** Kilograms. */
  mass: number;
  /** How hard the air drags on it, for its size (its drag coefficient, 0.3 to 0.5 for a rocket). */
  dragCoefficient: number;
  /** How much of the world's gravity pulls it: 9.81 / 25 is the Earth's. */
  gravityScale: number;
  /** Metres its backblast reaches behind the tube (`lib/backblast.ts`). */
  backblastLength: number;
  /** Degrees across its backblast's cone. */
  backblastAngle: number;
  /** What its backblast takes off whoever is right behind the tube: nothing at its end. */
  backblastDamage: number;
  /** Metres a second it throws whoever is right behind the tube back: less further out. */
  backblastThrow: number;
}

/**
 * What of a launcher's rockets the editor changes (`Tuning.launchers`, its rows
 * `TUNING_FIELDS.launchers`): how far they go, where their fuze arms, their blast, their motor's
 * push and burn, and how far and hard their backblast reaches. The body as the physics engine
 * moves it (its weight, its drag, the gravity on it), when its motor lights, and how wide its
 * backblast and how hard it throws are its file's alone.
 */
export const LAUNCHER_SETTINGS = [
  'range',
  'armDistance',
  'blastRadius',
  'blastDamage',
  'edgeDamage',
  'blastPush',
  'knockback',
  'thrust',
  'motorBurn',
  'backblastLength',
  'backblastDamage',
] as const satisfies readonly (keyof LauncherTuning)[];

export type LauncherSettings = Pick<LauncherTuning, (typeof LAUNCHER_SETTINGS)[number]>;

/** Every launcher's settings, by its weapon's id. */
export type LauncherSettingTunings = Record<string, LauncherSettings>;

/** The settings the editor changes, of `launcher`. */
export function launcherSettingsOf(launcher: LauncherTuning): LauncherSettings {
  return Object.fromEntries(
    LAUNCHER_SETTINGS.map((key) => [key, launcher[key]]),
  ) as unknown as LauncherSettings;
}

export const ROCKET = {
  /** The player as a rocket's target: enemies are their own ids, from 0. */
  player: -1,
  /**
   * A burst is put back this far from where its nose touched, along its way: the far side of a
   * wall it hits stays shielded, and the near side is not.
   */
  standOff: 0.15,
  /** Cut in two, the half with the motor burns on for this long, pushing at this (m/s²). */
  burn: 0.5,
  thrust: 25,
  /** Kilograms a cubic metre: the air it flies through, at sea level. */
  airDensity: 1.225,
  /** Under this height a rocket is gone (it fell past the map's edge): nothing bursts. */
  lost: -5,
  /** Metres a second: slower than this, its fins hold nothing and its nose stays as it was. */
  finSpeed: 0.5,
  /** How much of its speed into what it hits it keeps, and how it grips: what it meets as a body. */
  restitution: 0.2,
  friction: 0.6,
  /** Seconds a dud tumbles on before it is gone. */
  dudLife: 3,
  /** What a dud takes off whoever it hits: the blow, no blast. */
  dudDamage: 10,
  /** Metres a second: a dud knocking against something slower than this is not heard. */
  knockSpeed: 2,
} as const;

/** `created`: made by a shot, not yet in the world. `active`: in the world, moved by it. */
export type RocketPhase = 'created' | 'active';

/**
 * A rocket, as the world left it at the end of the last step: what every projectile is (its id,
 * its weapon, who fired it, where it is and how fast it goes), and what a body in the world is
 * besides, how far it has flown and for how long, and how long it is.
 */
export interface Rocket extends ProjectileInFlight {
  phase: RocketPhase;
  /** Which way its nose points: its own +z turned this way. */
  orientation: Quat;
  /** Radians a second about each axis. */
  spin: Vec3;
  /** Metres flown so far. */
  flown: number;
  /** Seconds since it left the tube: what its motor lights and burns by. */
  age: number;
  /** Its motor is burning now (`motorBurning` at its age): its flame and smoke are drawn. */
  burning: boolean;
  /** Half its length: nothing of it is further than this from its middle. */
  reach: number;
  /**
   * Seconds since it touched something before its fuze armed, a dud: it no longer bursts, its fins
   * hold nothing, and it is gone once `ROCKET.dudLife` is up. `null`: it is live.
   */
  dud: number | null;
}

/** The rockets in flight, everyone's. */
export type Rockets = InFlight<Rocket>;

export const NO_ROCKETS: Rockets = { flying: [], nextId: 1 };

/**
 * What a launcher fires, as tuned (`rocketDefinition`, `lib/projectiles.ts`): the same for whoever
 * fires it and however many fly. A rocket is made from it and keeps only what it has been through.
 */
export interface RocketDefinition {
  /** The weapon that fires it. */
  weapon: string;
  /** Metres a second it leaves the tube at: its weapon's speed. */
  speed: number;
  /** Half its length: its weapon's shot's. */
  reach: number;
  /** Half its width: its weapon's shot's. What the air drags on, and the rod it is in the world. */
  radius: number;
  /** How far it goes, its blast, its motor and its body. */
  launcher: LauncherTuning;
}

/** What each launcher fires, by its weapon's id. */
export type RocketDefinitions = Readonly<Record<string, RocketDefinition>>;

/**
 * What a rocket's flight is worked out from (`lib/rocketSight.ts`): how fast it leaves the tube,
 * how wide it is (what the air drags on), and its launcher (its motor, its weight, its range).
 */
export type RocketBallistics = Pick<RocketDefinition, 'speed' | 'radius' | 'launcher'>;

/** A rocket as it is pushed: which way its nose points, how fast it goes, how long it has flown. */
export type RocketMotion = Pick<Rocket, 'orientation' | 'velocity' | 'age'>;

export interface FireRocketParams {
  shot: Shot;
  /** What it is. */
  rocket: RocketDefinition;
  by: Shooter;
}

/**
 * A rocket sent from `shot.origin` toward `shot.target` at its speed, its nose that way: none when
 * the two are one point. It goes into the world as the step's rockets fly.
 */
export function fireRocket(state: Rockets, { shot, rocket, by }: FireRocketParams): Rockets {
  const { weapon, speed, reach } = rocket;

  return launchProjectile(state, (id) => {
    const direction = unit(sub(shot.target, shot.origin));

    return direction
      ? {
          id,
          weapon,
          by,
          phase: 'created',
          position: shot.origin,
          velocity: scale(direction, speed),
          orientation: facingAlong(direction),
          spin: ZERO,
          flown: 0,
          age: 0,
          burning: motorBurning(rocket.launcher, 0),
          reach,
          dud: null,
        }
      : null;
  });
}

/**
 * The id a rocket's body has in the world: its own, negated, so it is never a grenade's (those are
 * their own ids, from 1).
 */
export function rocketBody(id: number): number {
  return -id;
}

/**
 * What a rocket meets in the world: the level (not the map's edge: it flies on over it), and
 * everyone, whatever their side. Never who fired it: its rod ignores them (`RodSpec.ignores`).
 */
export const ROCKET_MEMBERSHIP: Membership = {
  is: ['projectiles'],
  meets: ['level', 'player', 'enemies'],
};

/** Rocket `rocket` as the rod it is put into the world as. */
export function rodOf(rocket: Rocket, definition: RocketDefinition): RodSpec {
  const { launcher, radius } = definition;

  return {
    id: rocketBody(rocket.id),
    position: rocket.position,
    velocity: rocket.velocity,
    radius,
    halfLength: rocket.reach,
    orientation: rocket.orientation,
    mass: launcher.mass,
    restitution: ROCKET.restitution,
    friction: ROCKET.friction,
    // Its fins hold it, not its spin's damping; the air drags on it in the rules.
    angularDamping: 0,
    rollingDrag: 0,
    gravityScale: launcher.gravityScale,
    membership: ROCKET_MEMBERSHIP,
    ignores: rocket.by,
    // It flies at tens of metres a second, a metre or more a step.
    ccd: true,
  };
}

/**
 * Seconds: what a rocket's age (or a dud's), a step's length added to it a step at a time, may be
 * short of the whole number of steps it is (twelve 60ths make 0.19999…). Its motor lights and goes
 * out, and a dud is gone, by the step, wherever it is counted from.
 */
const AGE_ROUNDING = 1e-9;

/** Whether the motor of a rocket `age` seconds out of the tube is burning. */
export function motorBurning(launcher: LauncherTuning, age: number): boolean {
  const counted = age + AGE_ROUNDING;

  return counted >= launcher.motorDelay && counted < launcher.motorDelay + launcher.motorBurn;
}

export interface RocketImpulseParams {
  definition: Pick<RocketDefinition, 'radius' | 'launcher'>;
  dt: number;
}

/**
 * The rules' push on `rocket` for one step, newton-seconds (the world divides it by its mass):
 * its motor along its nose while it burns, and the air against its going, ½ ρ C A v² (its front a
 * circle of its radius). Gravity is the world's.
 */
export function rocketImpulse(rocket: RocketMotion, { definition, dt }: RocketImpulseParams): Vec3 {
  const { launcher, radius } = definition;
  const nose = rotate(rocket.orientation, { x: 0, y: 0, z: 1 });
  const motor = motorBurning(launcher, rocket.age) ? scale(nose, launcher.thrust * dt) : ZERO;
  const speed = length(rocket.velocity);
  const drag = 0.5 * ROCKET.airDensity * launcher.dragCoefficient * Math.PI * radius * radius;

  return add(motor, rocket.velocity, -drag * speed * dt);
}

/**
 * Which way its fins hold `rocket`'s nose: into its flight. `null` when it barely moves (nothing
 * to hold it by): its nose stays where it was.
 */
export function finsHold(rocket: Rocket): Quat | null {
  const way = unit(rocket.velocity);

  return way && length(rocket.velocity) >= ROCKET.finSpeed ? facingAlong(way) : null;
}

export interface FlyRocketsParams {
  /** The physics engine's world. */
  port: BodiesPort;
  dt: number;
  /** What each launcher fires, by its weapon's id. */
  definitions: RocketDefinitions;
}

/**
 * Before the world steps: the rockets made since the last go into it, and every one in flight is
 * pointed by its fins and given its motor's and the air's push for the step.
 */
export function sendRockets(state: Rockets, { port, dt, definitions }: FlyRocketsParams): void {
  for (const rocket of state.flying) {
    const definition = definitions[rocket.weapon];
    if (!definition) {
      continue;
    }
    if (rocket.phase === 'created') {
      port.addRod(rodOf(rocket, definition));
    }
    const body = rocketBody(rocket.id);
    // A dud tumbles: its fins hold nothing.
    const held = rocket.dud === null ? finsHold(rocket) : null;
    if (held) {
      port.orient(body, held);
    }
    // Pushed along its nose as the fins hold it now.
    const aimed = held ? { ...rocket, orientation: held } : rocket;
    port.push(body, rocketImpulse(aimed, { definition, dt }));
  }
}

/** The touches of each body in a step, by its id. */
function touchesById(touches: readonly Touch[]): Map<number, Touch[]> {
  const byId = new Map<number, Touch[]>();
  for (const touch of touches) {
    byId.set(touch.id, [...(byId.get(touch.id) ?? []), touch]);
  }

  return byId;
}

/** A dud that hit someone: what it takes off them is `ROCKET.dudDamage`, a blow and no blast. */
export interface DudHit {
  /** Its weapon, and who fired it. */
  weapon: string;
  by: Shooter;
  /** Who it hit: a mover's id (`ROCKET.player`, an enemy's). */
  struck: number;
  /** Where. */
  at: Vec3;
}

/** What became of one rocket in the world's step, and what it did there besides. */
interface RocketFate {
  fate: Fate<Rocket>;
  /** Whom it hit as it became a dud, or `null`. */
  hit: DudHit | null;
  knocks: Knock[];
}

/** The knocks among `touches` hard enough to be heard, of a rocket of `mass`. */
function knocksOf(touches: readonly Touch[], mass: number): Knock[] {
  return touches
    .filter(({ speed }) => speed >= ROCKET.knockSpeed)
    .map(({ at, speed }) => ({ at, speed, mass }));
}

/** What the world did to one rocket in its step: where it left it, and what it touched. */
interface RocketWorldStep {
  definition: RocketDefinition | undefined;
  /** Its body as the world left it, or `undefined`: the world no longer has it. */
  body: BodyState | undefined;
  touches: readonly Touch[];
  dt: number;
}

/** What became of `rocket` in the world's step (its fate, `lib/inFlight.ts`), and what it did. */
function flyBody(rocket: Rocket, { definition, body, touches, dt }: RocketWorldStep): RocketFate {
  const gone: RocketFate = { fate: { kind: 'gone', id: rocket.id }, hit: null, knocks: [] };
  if (!definition || !body || body.position.y < ROCKET.lost) {
    return gone;
  }

  const { launcher } = definition;
  const flown = rocket.flown + length(sub(body.position, rocket.position));
  /** It flies on as the world left it: a dud for `dud` seconds, or live with `null`. */
  const fliesOn = (dud: number | null): Fate<Rocket> => ({
    kind: 'flies',
    projectile: {
      ...rocket,
      phase: 'active',
      position: body.position,
      velocity: body.velocity,
      orientation: body.orientation,
      spin: body.spin,
      flown,
      age: rocket.age + dt,
      burning: motorBurning(launcher, rocket.age + dt),
      dud,
    },
  });
  // Someone it touches comes first: touching the floor too in the same step, it still hit them
  // square (its weapon's `damage`, `Burst.struck`), whichever the world listed first.
  const hit = touches.find(({ touched }) => touched.kind === 'mover') ?? touches[0];
  if (rocket.dud !== null) {
    // A dud tumbles on, its knocks heard, until its time is up.
    const knocks = knocksOf(touches, launcher.mass);
    const dud = rocket.dud + dt;

    return dud + AGE_ROUNDING >= ROCKET.dudLife
      ? { ...gone, knocks }
      : { fate: fliesOn(dud), hit: null, knocks };
  }
  if (hit && rocket.flown < launcher.armDistance) {
    // Its fuze has not armed: it bounces off, a dud, and hurts whoever it hit with the blow.
    const struck = hit.touched.kind === 'mover' ? hit.touched.id : null;

    return {
      fate: fliesOn(0),
      hit: struck === null ? null : { weapon: rocket.weapon, by: rocket.by, struck, at: hit.at },
      knocks: knocksOf(touches, launcher.mass),
    };
  }
  const bursts = (burst: Burst): RocketFate => ({
    fate: { kind: 'bursts', id: rocket.id, burst },
    hit: null,
    knocks: [],
  });
  if (hit) {
    // Its fuze is in its nose: the burst is there, put back off what it met along the way it was
    // going. Its nose as this step began: the world's sweep (its CCD) stops it at what it meets,
    // and tells of the touch a step later, by when a glancing one has slid on along it. Not
    // where the world says they touched either: hit fast, it says a point well behind the nose.
    const way = unit(rocket.velocity) ?? unit(body.velocity) ?? { x: 0, y: 0, z: 1 };
    const nose = add(
      rocket.position,
      rotate(rocket.orientation, { x: 0, y: 0, z: 1 }),
      rocket.reach,
    );

    return bursts({
      id: rocket.id,
      at: add(nose, way, -ROCKET.standOff),
      weapon: rocket.weapon,
      by: rocket.by,
      struck: hit.touched.kind === 'mover' ? hit.touched.id : null,
    });
  }
  if (flown >= launcher.range) {
    return bursts({
      id: rocket.id,
      at: body.position,
      weapon: rocket.weapon,
      by: rocket.by,
      struck: null,
    });
  }

  return { fate: fliesOn(null), hit: null, knocks: [] };
}

export interface SettleRocketsParams {
  /** What the world's step did. */
  stepped: BodiesStep;
  /** The physics engine's world: it lets go of every rocket that ended. */
  port: BodiesPort;
  dt: number;
  definitions: RocketDefinitions;
}

/**
 * The rockets after a step, those that burst in it, and the ids of every one that ended; whom the
 * duds hit as they became duds, and the knocks of duds to be heard.
 */
export interface RocketsStep extends Ended<Rocket> {
  hits: DudHit[];
  knocks: Knock[];
}

/**
 * After the world steps: each rocket as it left it, bursting where its nose touched something
 * (the one it touched if a mover: `Burst.struck`), or where its range ran out; a dud if it touched
 * it before its fuze armed (whom it hit: `RocketsStep.hits`), gone once a dud's time is up; gone
 * if it fell past the map or its weapon fires no rockets. Each that ended is taken out of the world at once:
 * it bursts once at most.
 */
export function settleRockets(
  state: Rockets,
  { stepped, port, dt, definitions }: SettleRocketsParams,
): RocketsStep {
  const bodies = new Map<number, BodyState>(stepped.bodies.map((body) => [body.id, body]));
  const touches = touchesById(stepped.touches);
  const fates = state.flying.map((rocket) => {
    const id = rocketBody(rocket.id);

    return flyBody(rocket, {
      definition: definitions[rocket.weapon],
      body: bodies.get(id),
      touches: touches.get(id) ?? [],
      dt,
    });
  });
  const ended = endFlight(
    state,
    fates.map(({ fate }) => fate),
  );
  for (const id of ended.ended) {
    port.remove(rocketBody(id));
  }

  return {
    ...ended,
    hits: fates.flatMap(({ hit }) => (hit ? [hit] : [])),
    knocks: fates.flatMap(({ knocks }) => knocks),
  };
}

export interface StepRocketsParams extends FlyRocketsParams {
  /** The player and the enemies up, where the step has them now: what a rocket can hit. */
  movers: readonly Mover[];
}

/**
 * One fixed step of the rockets alone, the world stepped here (`lib/projectiles.ts` steps it once
 * for the rockets and the grenades together): sent, stepped, settled.
 */
export function stepRockets(state: Rockets, params: StepRocketsParams): RocketsStep {
  const { port, movers } = params;
  sendRockets(state, params);
  port.place(movers);

  return settleRockets(state, { ...params, stepped: port.step() });
}

/**
 * The pieces a cut rocket leaves, the half with the motor still burning: the piece furthest back
 * along its flight (`direction`, the way its nose went) is pushed on along its own axis for
 * `ROCKET.burn` seconds. Nothing bursts: the rest fall as they are.
 */
export function motorBurns(specs: readonly FragmentSpec[], direction: Vec3): FragmentSpec[] {
  const lasting = specs.map((spec, index) => ({ spec, index })).filter(({ spec }) => !spec.burning);

  if (lasting.length < 2) {
    return [...specs];
  }

  const motor = lasting.reduce((back, each) =>
    dot(each.spec.position, direction) < dot(back.spec.position, direction) ? each : back,
  ).index;

  return specs.map((spec, index) =>
    index === motor
      ? {
          ...spec,
          // Its nose was along +z in its own frame, and its pieces keep that frame.
          thrust: { along: { x: 0, y: 0, z: 1 }, acceleration: ROCKET.thrust, for: ROCKET.burn },
        }
      : spec,
  );
}

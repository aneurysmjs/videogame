import { type CameraSettings, orbitOf } from '@/modules/game/lib/camera';
import { STEP } from '@/modules/game/lib/clock';
import type { ControlIntent } from '@/modules/game/lib/controls';
import { chestOf, type Enemy, isUp } from '@/modules/game/lib/enemies';
import { type Carried, inHand, WEAPON_KEYS, type WeaponKey } from '@/modules/game/lib/inventory';
import type { Vec3 } from '@/modules/game/lib/level';
import { tiltWithin } from '@/modules/game/lib/mouse';
import { findPath, isWalkable, type NavGrid } from '@/modules/game/lib/navigation';
import {
  cameraYawBehind,
  headingFromCameraYaw,
  type Orbit,
  orbitOffset,
  wrapAngle,
} from '@/modules/game/lib/orbit';
import { sightPivot, sightPlace, turnToward } from '@/modules/game/lib/scope';
import type { Trigger } from '@/modules/game/lib/shooting';
import type { AimRay, GameInput } from '@/modules/game/lib/step/input';
import { launcherWait } from '@/modules/game/lib/step/readouts';
import type { GameSetup } from '@/modules/game/lib/step/setup';
import type { GameState } from '@/modules/game/lib/step/state';
import {
  type CarriedWeapon,
  weaponCategory,
  type WeaponCategory,
} from '@/modules/game/lib/weaponRegistry';
import { type BenchPlan, stageAt } from '@/modules/studio/lib/bench';

/**
 * Who plays a benchmark's run: a script in place of the keyboard and the mouse, as a pure
 * function of the game as the last step left it. It walks a way round the level, looks where a
 * player would, and fires each weapon she carries as its kind is fired, stage by stage
 * (`BenchStage`). It reads no clock and rolls nothing, so the same game gets the same answers:
 * with a frame a step (`lib/bench.ts`), a run is the same run every time.
 *
 * It names no content: the weapon on each key is told by what it fires (`weaponCategory`), an
 * enemy by where it stands. So it plays any character, any level and any loadout.
 */

/** How many places a way round the level goes through. */
export const ROUTE_PLACES = 8;

/** How far out the way round is, as a share of the level's half width. */
const ROUTE_REACH = 0.45;

/** How far from a place a walkable one is looked for, in metres, and how finely. */
const NEAR = { reach: 8, step: 0.5, turns: 16 } as const;

/** `point` if someone can stand there, else the nearest place round it that someone can. */
export function standable(grid: NavGrid, point: Vec3): Vec3 {
  if (isWalkable(grid, point)) {
    return point;
  }

  for (let out = NEAR.step; out <= NEAR.reach; out += NEAR.step) {
    for (let turn = 0; turn < NEAR.turns; turn++) {
      const angle = (turn / NEAR.turns) * Math.PI * 2;
      const near = { x: point.x + Math.sin(angle) * out, y: 0, z: point.z + Math.cos(angle) * out };
      if (isWalkable(grid, near)) {
        return near;
      }
    }
  }

  return point;
}

/**
 * The places a way round a level goes through: `count` of them, evenly round its middle, each
 * where someone can stand (`grid`: the enemies' own, `GameSetup.world.grid`). `halfExtent` is the
 * level's.
 */
export function routePlaces(
  grid: NavGrid,
  halfExtent: number,
  count: number = ROUTE_PLACES,
): Vec3[] {
  const reach = halfExtent * ROUTE_REACH;

  return Array.from({ length: count }, (_, place) => {
    const angle = (place / count) * Math.PI * 2;

    return standable(grid, { x: Math.sin(angle) * reach, y: 0, z: Math.cos(angle) * reach });
  });
}

/** The place of `places` nearest `point`, by its index. */
export function nearestPlace(places: readonly Vec3[], point: Vec3): number {
  let nearest = 0;
  for (let place = 1; place < places.length; place++) {
    if (flat(places[place], point) < flat(places[nearest], point)) {
      nearest = place;
    }
  }

  return nearest;
}

export interface RouteParams {
  /** Where she starts. */
  from: Vec3;
  /** The places to go through (`routePlaces`), and the one she goes to first. */
  places: readonly Vec3[];
  first: number;
}

/**
 * The way round, point by point: from `from` to the place `first`, then through every place in
 * order and round again, each leg the way the enemies would walk it (`findPath`: round the
 * blocks), or straight there where they find none. Walked as a loop: its last point leads back to
 * the place `first`.
 */
export function routeRound(grid: NavGrid, { from, places, first }: RouteParams): Vec3[] {
  const route: Vec3[] = [];
  let at = from;

  for (let leg = 0; leg <= places.length; leg++) {
    const to = places[(first + leg) % places.length];
    route.push(...(findPath(grid, at, to) ?? [to]));
    at = to;
  }

  return route;
}

/** What a bot is made with, once a player. */
export interface BotScript {
  plan: BenchPlan;
  /** The way she walks (`routeRound`), and where on it the loop begins again: after the first leg. */
  route: readonly Vec3[];
  /** How the camera is set up (`content.camera.settings`). */
  lens: CameraSettings;
  /** Steps her script runs behind the run's: with several players, each fires in her turn. */
  delay: number;
}

/** What a bot keeps from one step to the next. */
export interface BotMemory {
  /** The point of her route she is walking to, and the steps she has been at it. */
  leg: number;
  legSteps: number;
  /** How the camera is turned. */
  orbit: Orbit;
  /** Which of the heavy stage's weapons she is on, counted from 0. */
  act: number;
  /** What she has done with it: shots fired, and steps its trigger has been held. */
  fired: number;
  held: number;
  /** She let go of a charge with it, and waits for it to be sent. */
  sent: boolean;
  /** Whether the trigger was held in the last step, and the right button. */
  fire: boolean;
  scope: boolean;
}

/** What a bot keeps of the heavy stage's weapon she is on. */
type Act = Pick<BotMemory, 'act' | 'fired' | 'held' | 'sent'>;

/** What a bot asks of one step. */
export interface BotDecision {
  intent: ControlIntent;
  orbit: Orbit;
  /** The trigger held. */
  fire: boolean;
  /** The right button held: she looks through a scope, where the weapon has one. */
  scope: boolean;
  /** The weapon key pressed, if any. */
  pick: WeaponKey | null;
  /** The run key held. */
  run: boolean;
}

/** A bot's turn: what it asks of the step, and what it keeps for the next. */
export interface BotTurn {
  memory: BotMemory;
  decision: BotDecision;
}

/** What a bot sees of a step. */
export interface BotView {
  /** The step about to run, counted from the run's first, 0. */
  step: number;
  /** The game as the last step left it, and what it is played on. */
  state: GameState;
  setup: GameSetup;
  script: BotScript;
}

/** A bot as a run begins: at the start of her route, the camera behind her at its normal view. */
export function startBot(lens: CameraSettings, facing: number): BotMemory {
  return {
    leg: 0,
    legSteps: 0,
    orbit: orbitOf(lens, cameraYawBehind(facing)),
    act: 0,
    fired: 0,
    held: 0,
    sent: false,
    fire: false,
    scope: false,
  };
}

const BOT = {
  /** Metres from a point of her route at which she goes on to the next. */
  reached: 0.8,
  /** Steps she walks at one point before going on to the next anyway (something is in her way). */
  patience: 180,
  /** Radians a step the camera turns at most: a quick hand on the mouse, not a jump cut. */
  turn: 4 * STEP,
  /** Radians the camera may be off what she aims at for her to fire. */
  onTarget: 0.06,
  /** Metres ahead of her she aims with no enemy up, and how high: at a chest's height. */
  ahead: 14,
  chest: 1.2,
  /** Steps her gun fires, then rests, over and over: a burst and a breath. */
  burst: 90,
  rest: 30,
  /** The share of the firefight she holds her fire for at its start: the enemies fire first. */
  holdFire: 0.25,
  /** Steps between two jumps on the move, and the one she jumps on. */
  jumpEvery: 180,
  jumpAt: 90,
  /** Rockets she fires in the heavy stage, each time round. */
  rockets: 2,
  /** Metres her laser sweeps to each side of what it cuts, and the steps a sweep takes. */
  sweep: 0.7,
  sweepSteps: 50,
  /** Steps she keeps her laser's trigger held, each time round. */
  beam: 240,
  /** Steps she holds a charge at the least. */
  shortestCharge: 6,
} as const;

/** What the heavy stage fires, in order and round again: each only if she carries one. */
const HEAVY: readonly WeaponCategory[] = ['rockets', 'grenades', 'beam'];

function flat(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

/** The key of the first weapon of `carried` that fires one of `categories`, or `null`. */
function keyFiring(
  carried: Carried<CarriedWeapon>,
  categories: readonly WeaponCategory[],
): WeaponKey | null {
  const slot = carried.findIndex(({ weapon }) => categories.includes(weaponCategory(weapon)));

  return slot < 0 ? null : (WEAPON_KEYS[slot] ?? null);
}

/** The enemy on its feet nearest `feet`, or `null`. */
function nearestUp(enemies: readonly Enemy[], feet: Vec3): Enemy | null {
  let nearest: Enemy | null = null;
  for (const enemy of enemies) {
    if (isUp(enemy) && (!nearest || flat(enemy.position, feet) < flat(nearest.position, feet))) {
      nearest = enemy;
    }
  }

  return nearest;
}

/** Where she is on her route, and which way it goes from her: a unit vector over the floor. */
interface Walked {
  leg: number;
  legSteps: number;
  toward: Vec3;
}

/** Her route a step on: the next point once this one is reached, or has taken too long. */
function walk(memory: BotMemory, feet: Vec3, route: readonly Vec3[]): Walked {
  const places = Math.max(1, route.length);
  let { leg, legSteps } = memory;
  if (
    route.length > 0 &&
    (flat(route[leg % places], feet) < BOT.reached || legSteps > BOT.patience)
  ) {
    leg = (leg + 1) % places;
    legSteps = 0;
  }

  const to = route[leg % places] ?? feet;
  const far = flat(to, feet);

  return {
    leg,
    legSteps: legSteps + 1,
    // With nowhere to go, the way she already looks.
    toward: far > 1e-6 ? { x: (to.x - feet.x) / far, y: 0, z: (to.z - feet.z) / far } : NOWHERE,
  };
}

const NOWHERE: Vec3 = { x: 0, y: 0, z: 0 };

/** What the camera is turned to: a point to put the crosshair on, or only a way to look. */
interface Aimed {
  point: Vec3;
  /** Metres to her right the weapon in her hand is held, and how far up its scope is. */
  side: number;
  share: number;
}

/** The orbit that puts the crosshair on `point`, for her standing at `feet`. */
function orbitOnto(orbit: Orbit, feet: Vec3, { lens, point, side, share }: Aimed & Lens): Orbit {
  let { yaw, pitch } = orbit;
  // Her shoulder moves with the camera's turn: twice round settles it.
  for (let pass = 0; pass < 2; pass++) {
    const pivot = sightPivot({ feet, yaw, lens, side, share });
    const turn = turnToward({ point, pivot, orbit: { ...orbit, yaw, pitch } });
    yaw = wrapAngle(yaw + turn.yaw);
    pitch += turn.pitch;
  }

  return { ...orbit, yaw, pitch: tiltWithin(pitch, lens) };
}

interface Lens {
  lens: CameraSettings;
}

/** `orbit` turned toward `wanted`, no further than a step allows. */
function turned(orbit: Orbit, wanted: Orbit): Orbit {
  const limit = (angle: number) => Math.min(BOT.turn, Math.max(-BOT.turn, angle));

  return {
    ...orbit,
    yaw: wrapAngle(orbit.yaw + limit(wrapAngle(wanted.yaw - orbit.yaw))),
    pitch: orbit.pitch + limit(wanted.pitch - orbit.pitch),
  };
}

/** How far `orbit` is from `wanted`, in radians: the turn and the tilt together. */
function offBy(orbit: Orbit, wanted: Orbit): number {
  return Math.abs(wrapAngle(wanted.yaw - orbit.yaw)) + Math.abs(wanted.pitch - orbit.pitch);
}

/** Her keys for walking `toward` (a unit vector over the floor) with the camera at `yaw`. */
function intentToward(toward: Vec3, yaw: number, jump: boolean): ControlIntent {
  const ahead = headingFromCameraYaw(yaw);
  const forward = toward.x * Math.sin(ahead) + toward.z * Math.cos(ahead);
  const strafe = -toward.x * Math.cos(ahead) + toward.z * Math.sin(ahead);

  return { forward, strafe, turn: 0, jump };
}

const STILL: ControlIntent = { forward: 0, strafe: 0, turn: 0, jump: false };

/** What a stage asks of a step, before it is turned into keys and a camera. */
interface Wanted {
  /** Where the crosshair goes: `null`, the way she walks, at the camera's normal tilt. */
  point: Vec3 | null;
  /** Looking all the way round instead: the radians to turn this step. */
  around: number;
  move: 'stand' | 'walk' | 'run';
  jump: boolean;
  /** The weapon she wants in her hands, if she carries one of its kind. */
  key: WeaponKey | null;
  /** Hold the trigger, once the weapon is up and the crosshair is where it should be. */
  fire: boolean;
  /** Hold the trigger whatever the crosshair is on (a charge being held). */
  holding: boolean;
  scope: boolean;
  act: Act;
}

/** Steps a charged salvo is held for its circle to reach `far` metres from her. */
function chargeSteps({ weapon }: CarriedWeapon, far: number): number {
  const salvo = weapon.salvo;
  if (!salvo) {
    return BOT.shortestCharge;
  }

  const reach = Math.max(1e-6, salvo.maxRange - salvo.minRange);
  const share = Math.min(1, Math.max(0, (far - salvo.minRange) / reach));

  return Math.max(BOT.shortestCharge, Math.round((salvo.chargeDuration * share) / STEP));
}

/**
 * One step of a bot: what it asks of the step about to run, from the game as the last one left
 * it, and what it keeps.
 */
export function botStep(memory: BotMemory, { step, state, setup, script }: BotView): BotTurn {
  const { plan, route, lens, delay } = script;
  const at = Math.max(0, step - delay);
  const { stage, from, to } = stageAt(plan, at);
  const into = at - from;
  const feet = state.player.position;
  const walked = walk(memory, feet, route);
  const foe = nearestUp(state.enemies, feet);
  const up = state.switching === null;
  const held = inHand(setup.carried, state.armed);
  const gun = keyFiring(setup.carried, ['hitscan', 'shots']);
  const jump = into % BOT.jumpEvery === BOT.jumpAt;
  /** What she aims at with no enemy up: a point ahead on her way. */
  const ahead = {
    x: feet.x + walked.toward.x * BOT.ahead,
    y: BOT.chest,
    z: feet.z + walked.toward.z * BOT.ahead,
  };
  const idle: Act = { act: 0, fired: 0, held: 0, sent: false };
  let wanted: Wanted = {
    point: null,
    around: 0,
    move: 'stand',
    jump: false,
    key: gun,
    fire: false,
    holding: false,
    scope: false,
    act: idle,
  };

  if (stage === 'warmup') {
    wanted = { ...wanted, around: (Math.PI * 2) / (to - from) };
  } else if (stage === 'patrol') {
    wanted = { ...wanted, move: into < (to - from) / 2 ? 'walk' : 'run', jump };
  } else if (stage === 'aftermath') {
    wanted = { ...wanted, move: 'run', jump };
  } else if (stage === 'firefight') {
    wanted = {
      ...wanted,
      point: foe ? chestOf(foe.position) : ahead,
      move: 'walk',
      fire: into >= (to - from) * BOT.holdFire && into % (BOT.burst + BOT.rest) < BOT.burst,
      scope: into >= (to - from) / 2,
    };
  } else {
    wanted = { ...wanted, ...heavy(memory, { state, setup, foe, ahead, into }) };
  }

  // The camera: all the way round, onto what she aims at, or the way she walks.
  const side = held.hold.side;
  const goal: Orbit = wanted.around
    ? { ...memory.orbit, yaw: wrapAngle(memory.orbit.yaw - wanted.around) }
    : wanted.point
      ? orbitOnto(memory.orbit, feet, {
          lens,
          point: wanted.point,
          side,
          share: memory.scope ? 1 : 0,
        })
      : {
          ...orbitOf(lens),
          yaw:
            walked.toward === NOWHERE
              ? memory.orbit.yaw
              : cameraYawBehind(Math.atan2(walked.toward.x, walked.toward.z)),
        };
  const orbit = wanted.around ? goal : turned(memory.orbit, goal);
  const ready = up && state.armed === wanted.key;
  const fire = ready && (wanted.holding || (wanted.fire && offBy(orbit, goal) <= BOT.onTarget));
  const pick = wanted.key !== null && wanted.key !== state.armed ? wanted.key : null;

  return {
    memory: {
      leg: walked.leg,
      legSteps: walked.legSteps,
      orbit,
      ...wanted.act,
      fire,
      scope: wanted.scope,
    },
    decision: {
      intent:
        wanted.move === 'stand' || walked.toward === NOWHERE
          ? STILL
          : intentToward(walked.toward, orbit.yaw, wanted.jump),
      orbit,
      fire,
      scope: wanted.scope,
      pick,
      run: wanted.move === 'run',
    },
  };
}

/** What the heavy stage reads of a step. */
interface HeavyView {
  state: GameState;
  setup: GameSetup;
  foe: Enemy | null;
  /** What she aims at with no enemy up. */
  ahead: Vec3;
  /** Steps into the stage. */
  into: number;
}

/**
 * The heavy stage: each weapon of `HEAVY` she carries, in order, and round again for as long as
 * the stage lasts. Two rockets, each as soon as her launcher can fire; one salvo, charged until
 * its circle reaches the enemy; then her laser, swept across the nearest enemy for a few seconds.
 * With none of them, her gun.
 */
function heavy(memory: BotMemory, { state, setup, foe, ahead, into }: HeavyView): Partial<Wanted> {
  const acts = HEAVY.filter((category) => keyFiring(setup.carried, [category]) !== null);
  const category = acts.length > 0 ? acts[memory.act % acts.length] : null;
  const key = category ? keyFiring(setup.carried, [category]) : null;
  const feet = state.player.position;
  const act: Act = { act: memory.act, fired: memory.fired, held: memory.held, sent: memory.sent };
  /** On to the next weapon, or to this one again when it is the only one. */
  const next: Act = { act: memory.act + 1, fired: 0, held: 0, sent: false };

  if (!category || key === null) {
    return { point: foe ? chestOf(foe.position) : ahead, fire: true, act };
  }

  /** Its trigger was down in the last step: what she asked for then was this weapon's. */
  const pulled = memory.fire && state.armed === key;

  if (category === 'rockets') {
    const point = foe ? chestOf(foe.position) : ahead;
    const fired = memory.fired + (pulled ? 1 : 0);
    if (fired >= BOT.rockets) {
      return { point, key, act: next };
    }

    return {
      point,
      key,
      // A press a rocket: let go of between two, and only once the launcher can fire again.
      fire: !memory.fire && launcherWait(setup, state) <= 0,
      act: { ...act, fired },
    };
  }

  if (category === 'grenades') {
    const point = foe ? foe.position : { ...ahead, y: 0 };
    if (memory.sent) {
      // Sent: on to the next once the last grenade has left.
      return { point, key, act: state.salvo.phase === 'idle' ? next : act };
    }
    if (memory.held === 0 && !pulled) {
      // The charge begins once the launcher is up and on what she aims at.
      return { point, key, fire: true, act };
    }

    // Held, it goes on whatever the crosshair does, until its circle is far enough: then let go.
    const held = memory.held + 1;
    const enough = held >= chargeSteps(inHand(setup.carried, key), flat(point, feet));

    return { point, key, holding: !enough, act: { ...act, held, sent: enough } };
  }

  // Her laser: across the enemy and back, so its beam cuts through.
  const middle = foe ? chestOf(foe.position) : ahead;
  const swing = Math.sin((into / BOT.sweepSteps) * Math.PI * 2) * BOT.sweep;
  const away = flat(middle, feet) || 1;
  const point = {
    x: middle.x + ((middle.z - feet.z) / away) * swing,
    y: middle.y,
    z: middle.z - ((middle.x - feet.x) / away) * swing,
  };
  const held = memory.held + (pulled ? 1 : 0);

  return { point, key, holding: true, act: held >= BOT.beam ? next : { ...act, held } };
}

/** What a player's aim is worked out from, with no camera of her own. */
export interface BotAimParams {
  /** How her camera would be turned. */
  orbit: Orbit;
  /** Where she stands. */
  feet: Vec3;
  lens: CameraSettings;
  /** Metres to her right the weapon in her hand is held, and how far up its scope is. */
  side: number;
  share: number;
}

/**
 * The ray through the crosshair of a camera turned as `orbit` behind her standing at `feet`: what
 * a player with no camera of her own aims along (the benchmark's other players, and its tests),
 * as the game's camera has it once it has caught up with her and no block brings it in.
 */
export function botAim({ orbit, feet, lens, side, share }: BotAimParams): AimRay {
  const pivot = sightPivot({ feet, yaw: orbit.yaw, lens, side, share });
  // A unit vector from the point it turns about toward the camera, which looks the other way.
  const back = orbitOffset({ ...orbit, distance: 1 });
  const distance = orbit.distance * sightPlace(share, { lens, side }).keep;

  return {
    origin: {
      x: pivot.x + back.x * distance,
      y: pivot.y + back.y * distance,
      z: pivot.z + back.z * distance,
    },
    direction: { x: -back.x, y: -back.y, z: -back.z },
    near: distance,
  };
}

/**
 * The trigger a step is given: held as the bot asks now, pressed or let go of since the step
 * before (`before`: her memory as that step left it).
 */
export function botTrigger(
  before: Pick<BotMemory, 'fire'>,
  { fire }: Pick<BotDecision, 'fire'>,
): Trigger {
  return { held: fire, pressed: fire && !before.fire, released: !fire && before.fire };
}

/** What `botInput` turns into a step's input. */
export interface BotInputParams {
  /** Her memory as the step before left it, and what she asks of this one. */
  before: BotMemory;
  decision: BotDecision;
  /** Where she stands, the camera's settings, and how far to her right her weapon is held. */
  feet: Vec3;
  lens: CameraSettings;
  side: number;
}

/**
 * What a bot asks of a step, as the step takes it (`GameInput`), for a player with no camera of
 * her own: her aim is `botAim`'s. The game's own player is read through its controls instead
 * (`engine/benchControls.ts`), her aim the real camera's.
 */
export function botInput({ before, decision, feet, lens, side }: BotInputParams): GameInput {
  return {
    intent: decision.intent,
    cameraYaw: decision.orbit.yaw,
    trigger: botTrigger(before, decision),
    aim: botAim({ orbit: decision.orbit, feet, lens, side, share: before.scope ? 1 : 0 }),
    pick: decision.pick,
    swap: false,
    reload: false,
    run: decision.run,
  };
}

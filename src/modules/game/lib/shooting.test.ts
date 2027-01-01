import { describe, expect, it } from 'vitest';
import type { Target } from '@/modules/game/lib/enemies';
import { intervalOf, pullTrigger } from '@/modules/game/lib/fire';
import { TEST_GUN, TEST_HITSCAN, TEST_PLAYER_HOLD } from '@/modules/game/lib/fixtures';
import type { Level, Vec3 } from '@/modules/game/lib/level';
import {
  aimPoint,
  EMPTY_FLIGHT,
  EMPTY_SHOTS,
  type Shots,
  muzzleFor,
  type Shot,
  SHOOTING,
  shotLifetime,
  fireShot,
  type FireShotParams,
  flyShots,
  type ShotFired,
  type Trigger,
} from '@/modules/game/lib/shooting';
import type { WeaponTuning } from '@/modules/game/lib/weapon';
import {
  ask,
  canFire,
  fire,
  READY_WEAPON,
  update,
  type WeaponContext,
  type WeaponState,
} from '@/modules/game/lib/weaponState';

interface StepShootingParams extends FireShotParams {
  /** The shot fired in this step, or `null`. */
  shot: Shot | null;
  dt: number;
}

/** A step of a gun, as the game takes it: what is in flight goes on, then `shot` is fired. */
function stepShooting(shots: Shots, { shot, ...params }: StepShootingParams): ShotFired {
  const flown = flyShots(shots, params);
  const fired = shot && fireShot(flown.state, shot, params);

  return fired ? { ...fired, hits: [...flown.hits, ...fired.hits] } : { ...flown, fired: null };
}

const DT = 1 / 60;
/** The weapon she fires: how fast its shots fly, and how often. */
const GUN = TEST_GUN.tuning;
const INTERVAL = intervalOf(TEST_GUN.fire);
const RELEASED: Trigger = { held: false, pressed: false };
const CLICK: Trigger = { held: false, pressed: true };
const HELD: Trigger = { held: true, pressed: false };

const open: Level = { halfExtent: 30, spawn: { x: 0, y: 0, z: 0 }, blocks: [], enemies: [] };
const walled: Level = {
  ...open,
  blocks: [
    { min: { x: -5, y: 0, z: -10 }, max: { x: 5, y: 5, z: -9 }, kind: 'block', color: '#000' },
  ],
};

/** Level, at chest height, straight down -z. */
const forward: Shot = { origin: { x: 0, y: 1.25, z: 0 }, target: { x: 0, y: 1.25, z: -50 } };

/** Her gun as its lifecycle reads it: in her hand, no magazine, waiting its interval. */
const IN_HAND: WeaponContext = {
  magazine: null,
  interval: INTERVAL,
  held: true,
  sending: false,
  switching: null,
};

/** What the game keeps of her gun's shooting: her shots in flight, and the gun's own record. */
interface Shooting {
  flight: Shots;
  gun: WeaponState;
}

/** Nothing in flight, and the gun ready. */
const START: Shooting = { flight: EMPTY_SHOTS, gun: READY_WEAPON };

interface ShootParams {
  trigger: Trigger;
  level: Level;
  shot?: Shot | null;
  weapon?: WeaponTuning;
  targets?: readonly Target[];
}

/** A step of shooting: what it left, the shot's direction if it fired, and the targets hit. */
interface ShootingStepped {
  state: Shooting;
  fired: Vec3 | null;
  hits: number[];
}

/**
 * One step of her gun as the game's step takes it: time passes for it (`update`), the trigger is
 * read through its mode and what it asks is kept (`pullTrigger`, `ask`), its lifecycle says
 * whether it may fire (`canFire`), `stepShooting` fires the shot it is given, and its lifecycle is
 * told when it fired (`fire`).
 */
function shoot(
  { flight, gun }: Shooting,
  { trigger, level, shot = forward, weapon = GUN, targets = [] }: ShootParams,
): ShootingStepped {
  const was = update({ gun }, { magazines: {}, heats: {}, handlings: {}, beam: null, dt: DT })
    .weapons.gun;
  const pulled = pullTrigger({ fire: TEST_GUN.fire, trigger, pending: was.pending });
  const kept = ask(was, pulled.pending, IN_HAND);
  const step = stepShooting(flight, {
    shot: pulled.wants && canFire(kept, IN_HAND) ? shot : null,
    level,
    dt: DT,
    weapon,
    targets,
  });
  const after = step.fired ? fire(kept, IN_HAND) : kept;

  return { state: { flight: step.state, gun: after }, fired: step.fired, hits: step.hits };
}

interface RunParams {
  trigger: Trigger;
  level: Level;
  steps: number;
  shot?: Shot | null;
}

function run(state: Shooting, { trigger, level, steps, shot = forward }: RunParams) {
  let next = state;
  let fired = 0;
  for (let i = 0; i < steps; i++) {
    const result = shoot(next, { trigger, shot, level });
    next = result.state;
    fired += result.fired ? 1 : 0;
  }
  return { state: next, fired };
}

describe('firing', () => {
  it('fires once for a click, toward the target, at projectile speed', () => {
    const { state, fired } = shoot(START, { trigger: CLICK, level: open });

    expect(fired).toEqual({ x: 0, y: 0, z: -1 });
    expect(state.flight.projectiles).toHaveLength(1);
    expect(state.flight.projectiles[0].velocity.z).toBeCloseTo(-GUN.speed);
    expect(run(state, { trigger: RELEASED, level: open, steps: 30 }).fired).toBe(0);
  });

  it('fires repeatedly while held, once per fire interval', () => {
    // One second of holding: a shot at t=0, then one every fireInterval.
    const { fired } = run(START, { trigger: HELD, level: open, steps: 60 });
    const expected = Math.floor(1 / INTERVAL) + 1;

    expect(Math.abs(fired - expected)).toBeLessThanOrEqual(1);
  });

  it('does not lose a click made while cooling down: it fires when ready', () => {
    const first = shoot(START, { trigger: CLICK, level: open }).state;
    const second = shoot(first, { trigger: CLICK, level: open });

    expect(second.fired).toBeNull();
    expect(second.state.gun.pending).toBe(1);

    const { fired } = run(second.state, {
      trigger: RELEASED,
      level: open,
      steps: Math.ceil(INTERVAL / DT),
    });
    expect(fired).toBe(1);
  });

  it('does not fire without a shot to take', () => {
    expect(shoot(START, { trigger: CLICK, shot: null, level: open }).fired).toBeNull();
  });

  it('fires the shot it is given, and nothing without one: when is not its own', () => {
    const fired = stepShooting(EMPTY_SHOTS, { shot: forward, level: open, dt: DT, weapon: GUN });
    const none = stepShooting(EMPTY_SHOTS, { shot: null, level: open, dt: DT, weapon: GUN });

    expect(fired.fired).toEqual({ x: 0, y: 0, z: -1 });
    expect(fired.state.projectiles).toHaveLength(1);
    expect(none.fired).toBeNull();
    expect(none.state.projectiles).toHaveLength(0);
  });

  it('fires no shot that points nowhere', () => {
    const nowhere: Shot = { origin: forward.origin, target: forward.origin };
    const step = stepShooting(EMPTY_SHOTS, { shot: nowhere, level: open, dt: DT, weapon: GUN });

    expect(step.fired).toBeNull();
    expect(step.state.projectiles).toHaveLength(0);
  });

  it('keeps a click till its lifecycle says it may fire: reloading, say', () => {
    const reloading: WeaponState = { ...READY_WEAPON, magazine: { rounds: 0, loading: 0 } };
    const context: WeaponContext = { ...IN_HAND, magazine: { rounds: 3, reload: 1 } };
    const pulled = pullTrigger({ fire: TEST_GUN.fire, trigger: CLICK, pending: 0 });
    const kept = ask(reloading, pulled.pending, context);

    expect(pulled.wants).toBe(true);
    expect(canFire(kept, context)).toBe(false);
    expect(kept).toEqual({ ...reloading, pending: 1 });
  });
});

describe('projectiles', () => {
  it('fly in a straight line', () => {
    const { state } = run(START, { trigger: CLICK, level: open, steps: 11 });
    const [projectile] = state.flight.projectiles;

    // Fired on the first step, then moved for ten.
    expect(projectile.position.z).toBeCloseTo(-GUN.speed * 10 * DT);
    expect(projectile.position.y).toBeCloseTo(1.25);
  });

  it('stop at a block, leaving an impact where they hit it', () => {
    const fired = shoot(START, { trigger: CLICK, level: walled });
    const { flight } = run(fired.state, { trigger: RELEASED, level: walled, steps: 15 }).state;

    expect(flight.projectiles).toHaveLength(0);
    expect(flight.impacts).toHaveLength(1);
    expect(flight.impacts[0].position.z).toBeCloseTo(-9);
    expect(flight.impacts[0].position.y).toBeCloseTo(1.25);
  });

  it('stop at the floor', () => {
    const down: Shot = { origin: { x: 0, y: 1, z: 0 }, target: { x: 0, y: 0, z: -2 } };
    const fired = shoot(START, { trigger: CLICK, shot: down, level: open });
    const { flight } = run(fired.state, { trigger: RELEASED, level: open, steps: 5 }).state;

    expect(flight.impacts).toHaveLength(1);
    expect(flight.impacts[0].position.y).toBeCloseTo(0);
    expect(flight.impacts[0].position.z).toBeCloseTo(-2);
  });

  it('cannot pass through a thin block, however fast', () => {
    const thin: Level = {
      ...open,
      blocks: [
        {
          min: { x: -5, y: 0, z: -3.02 },
          max: { x: 5, y: 5, z: -3 },
          kind: 'block',
          color: '#000',
        },
      ],
    };
    const fired = shoot(START, { trigger: CLICK, level: thin });
    const { flight } = run(fired.state, { trigger: RELEASED, level: thin, steps: 10 }).state;

    expect(flight.impacts).toHaveLength(1);
    expect(flight.impacts[0].position.z).toBeCloseTo(-3);
  });

  it('fly as fast as her weapon sends them, and as far whatever its speed', () => {
    const slow = { ...GUN, speed: GUN.speed / 2 };
    const fired = shoot(START, { trigger: CLICK, level: open, weapon: slow });

    expect(fired.state.flight.projectiles[0].velocity.z).toBeCloseTo(-slow.speed);
    // Half as fast, twice as long: the same reach.
    expect(shotLifetime(slow)).toBeCloseTo(2 * shotLifetime(GUN));
    expect(shotLifetime(slow) * slow.speed).toBeCloseTo(SHOOTING.reach);
  });

  it('disappear after their lifetime when they hit nothing', () => {
    const up: Shot = { origin: { x: 0, y: 1, z: 0 }, target: { x: 0, y: 50, z: -50 } };
    const fired = shoot(START, { trigger: CLICK, shot: up, level: open });
    const { flight } = run(fired.state, {
      trigger: RELEASED,
      level: open,
      steps: Math.ceil(shotLifetime(GUN) / DT) + 1,
    }).state;

    expect(flight.projectiles).toHaveLength(0);
    expect(flight.impacts).toHaveLength(0);
  });

  it('impacts fade out after their lifetime', () => {
    const fired = shoot(START, { trigger: CLICK, level: walled });
    const hit = run(fired.state, { trigger: RELEASED, level: walled, steps: 15 }).state;
    const later = run(hit, {
      trigger: RELEASED,
      level: walled,
      steps: Math.ceil(SHOOTING.impactLifetime / DT) + 1,
    }).state;

    expect(hit.flight.impacts).toHaveLength(1);
    expect(later.flight.impacts).toHaveLength(0);
  });
});

describe('aimPoint', () => {
  const camera = { x: 0, y: 5, z: 10 };

  it('finds the first block along the ray', () => {
    const target = aimPoint({
      origin: camera,
      direction: { x: 0, y: 0, z: -1 },
      level: walled,
      minDistance: 5,
    });

    expect(target.z).toBeCloseTo(-9);
  });

  it('finds the floor when looking down', () => {
    const down = { x: 0, y: -Math.SQRT1_2, z: -Math.SQRT1_2 };
    const target = aimPoint({ origin: camera, direction: down, level: open, minDistance: 1 });

    expect(target.y).toBeCloseTo(0);
    expect(target.z).toBeCloseTo(5);
  });

  it('ignores anything closer than the character, so you never shoot backwards', () => {
    const down = { x: 0, y: -Math.SQRT1_2, z: -Math.SQRT1_2 };
    // The floor is hit ~7 units out; the character is 9 away, so that hit is behind it.
    const target = aimPoint({ origin: camera, direction: down, level: open, minDistance: 9 });

    expect(target.z).toBeLessThan(5);
  });

  it('aims at the maximum range into open sky', () => {
    const target = aimPoint({
      origin: camera,
      direction: { x: 0, y: 0, z: -1 },
      level: open,
      minDistance: 5,
    });

    expect(target.z).toBeCloseTo(camera.z - SHOOTING.maxRange);
  });
});

describe('muzzleFor', () => {
  const hold = TEST_PLAYER_HOLD;

  it('is the end of the weapon, held to the right in front of where the shot goes', () => {
    // Shooting along +x, level with where the weapon is held: the right is +z.
    const muzzle = muzzleFor(
      { x: 1, y: 2, z: 3 },
      { x: 11, y: 2 + hold.height, z: 3 + hold.side },
      hold,
    );

    expect(muzzle.x).toBeCloseTo(1 + hold.forward + hold.length);
    expect(muzzle.y).toBeCloseTo(2 + hold.height);
    expect(muzzle.z).toBeCloseTo(3 + hold.side);
  });

  it('comes down as the weapon is pointed down, and stays its length from where it is held', () => {
    const feet = { x: 0, y: 0, z: 0 };
    const level = muzzleFor(feet, { x: 0, y: hold.height, z: 30 }, hold);
    const down = muzzleFor(feet, { x: 0, y: 0, z: 1 }, hold);
    const held = { x: -hold.side, y: hold.height, z: hold.forward };

    expect(down.y).toBeLessThan(level.y - 0.2);
    expect(down.z).toBeLessThan(level.z);
    for (const muzzle of [level, down]) {
      expect(Math.hypot(muzzle.x - held.x, muzzle.y - held.y, muzzle.z - held.z)).toBeCloseTo(
        hold.length,
      );
    }
  });

  it('is somewhere for a target straight overhead', () => {
    const muzzle = muzzleFor({ x: 0, y: 0, z: 0 }, { x: 0, y: 40, z: 0 }, hold);

    expect(muzzle.y).toBeGreaterThan(hold.height);
  });
});

describe('targets', () => {
  /** A target 1 wide, standing across the line of fire 5 units ahead. */
  const target = { id: 4, min: { x: -0.5, y: 0, z: -5.5 }, max: { x: 0.5, y: 1.5, z: -4.5 } };

  it('a projectile that reaches a target hits it: reported once, with an impact on it', () => {
    let state = shoot(START, { trigger: CLICK, level: open }).state;
    const hits: number[] = [];

    for (let i = 0; i < 10; i++) {
      const result = shoot(state, {
        trigger: RELEASED,
        shot: null,
        level: open,
        targets: [target],
      });
      state = result.state;
      hits.push(...result.hits);
    }

    expect(hits).toEqual([4]);
    expect(state.flight.projectiles).toEqual([]);
    expect(state.flight.impacts[0].position.z).toBeCloseTo(-4.5);
  });

  it('a block in front of the target shields it', () => {
    const shielded: Level = {
      ...open,
      blocks: [
        { min: { x: -5, y: 0, z: -3 }, max: { x: 5, y: 5, z: -2.5 }, kind: 'block', color: '#000' },
      ],
    };
    let state = shoot(START, { trigger: CLICK, level: shielded }).state;
    const hits: number[] = [];

    for (let i = 0; i < 10; i++) {
      const result = shoot(state, {
        trigger: RELEASED,
        shot: null,
        level: shielded,
        targets: [target],
      });
      state = result.state;
      hits.push(...result.hits);
    }

    expect(hits).toEqual([]);
  });

  it('aimPoint lands on a target in front of the floor', () => {
    const down = { x: 0, y: -0.2, z: -1 };
    const length = Math.hypot(down.y, down.z);
    const direction = { x: 0, y: down.y / length, z: down.z / length };
    const point = aimPoint({
      origin: { x: 0, y: 1.25, z: 0 },
      direction,
      level: open,
      minDistance: 0,
      targets: [target],
    });

    expect(point.z).toBeCloseTo(-4.5);
  });
});

describe('her hitscan gun', () => {
  /** Someone 1 m across, 10 m ahead down -z (`at` metres, if given). */
  const someone = (id: number, at = 10): Target => ({
    id,
    min: { x: -0.5, y: 0, z: -at - 0.5 },
    max: { x: 0.5, y: 2, z: -at + 0.5 },
  });
  /** Fire `shot` at once, from nothing fired before. */
  const scan = (shot: Shot, { level = open, targets = [] as Target[] } = {}) =>
    stepShooting(EMPTY_SHOTS, { shot, level, dt: DT, weapon: GUN, hitscan: TEST_HITSCAN, targets });

  it('hits the first one on its line in the step it fires, and leaves a tracer from the muzzle to the hit', () => {
    const step = scan(forward, { targets: [someone(8, 20), someone(7)] });
    const hit = { x: 0, y: 1.25, z: -9.5 };

    expect(step.fired).toEqual({ x: 0, y: 0, z: -1 });
    expect(step.hits).toEqual([7]);
    // Nothing flies.
    expect(step.state.projectiles).toEqual([]);
    expect(step.state.tracers).toEqual([{ id: 1, from: forward.origin, to: hit, age: 0 }]);
    expect(step.state.impacts).toEqual([{ id: 2, position: hit, age: 0 }]);
  });

  it('is stopped by a block in front of them: it hits the block', () => {
    const step = scan(forward, { level: walled, targets: [someone(7, 15)] });

    expect(step.hits).toEqual([]);
    expect(step.state.impacts.map(({ position }) => position)).toEqual([{ x: 0, y: 1.25, z: -9 }]);
  });

  it('reaches no further than its range: past it, it hits nothing, and its tracer ends there', () => {
    const step = scan(forward, { targets: [someone(7, TEST_HITSCAN.range + 5)] });

    expect(step.fired).not.toBeNull();
    expect(step.hits).toEqual([]);
    expect(step.state.impacts).toEqual([]);
    expect(step.state.tracers[0].to).toEqual({ x: 0, y: 1.25, z: -TEST_HITSCAN.range });
  });

  it('hits the wall a muzzle is in, at the muzzle: she cannot fire through a wall she stands against', () => {
    const inWall: Shot = { origin: { x: 0, y: 1.25, z: -9.5 }, target: forward.target };
    const step = scan(inWall, { level: walled, targets: [someone(7, 15)] });

    expect(step.hits).toEqual([]);
    expect(step.state.impacts.map(({ position }) => position)).toEqual([inWall.origin]);
  });

  it('keeps its tracer to be drawn only: it ages, and is gone after `tracerLifetime`', () => {
    let state = scan(forward, { targets: [someone(7)] }).state;
    const kept: number[] = [];

    for (let step = 1; step <= 10; step++) {
      const next = stepShooting(state, {
        shot: null,
        level: open,
        dt: DT,
        weapon: GUN,
        hitscan: TEST_HITSCAN,
        targets: [someone(7)],
      });
      // Its hit was the step it was fired in, once.
      expect(next.hits).toEqual([]);
      state = next.state;
      kept.push(state.tracers.length);
    }

    const steps = kept.filter((count) => count > 0).length;
    expect(steps * DT).toBeLessThan(SHOOTING.tracerLifetime);
    expect((steps + 1) * DT).toBeGreaterThanOrEqual(SHOOTING.tracerLifetime);
    // Its impact is drawn as a flying shot's is, for as long.
    expect(state.impacts).toHaveLength(1);
  });

  it('fires no shot that points nowhere', () => {
    const step = scan({ origin: forward.origin, target: forward.origin });

    expect(step.fired).toBeNull();
    expect(step.state).toEqual(EMPTY_SHOTS);
  });

  it('is a gun whose shots fly without one, and leaves no tracer', () => {
    const step = stepShooting(EMPTY_SHOTS, {
      shot: forward,
      level: open,
      dt: DT,
      weapon: GUN,
      hitscan: null,
      targets: [someone(7)],
    });

    expect(step.hits).toEqual([]);
    expect(step.state.projectiles).toHaveLength(1);
    expect(step.state.tracers).toEqual([]);
  });
});

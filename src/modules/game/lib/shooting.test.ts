import { describe, expect, it } from 'vitest';
import { intervalOf } from '@/modules/game/lib/fire';
import { TEST_GUN, TEST_PLAYER_HOLD } from '@/modules/game/lib/fixtures';
import type { Level } from '@/modules/game/lib/level';
import {
  aimPoint,
  INITIAL_SHOOTING,
  muzzleFor,
  type Shot,
  SHOOTING,
  type ShootingState,
  shotLifetime,
  stepShooting,
  type Trigger,
} from '@/modules/game/lib/shooting';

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

interface RunParams {
  trigger: Trigger;
  level: Level;
  steps: number;
  shot?: Shot | null;
}

function run(state: ShootingState, { trigger, level, steps, shot = forward }: RunParams) {
  let next = state;
  let fired = 0;
  for (let i = 0; i < steps; i++) {
    const result = stepShooting(next, {
      trigger,
      shot,
      level,
      dt: DT,
      weapon: GUN,
      interval: INTERVAL,
    });
    next = result.state;
    fired += result.fired ? 1 : 0;
  }
  return { state: next, fired };
}

describe('firing', () => {
  it('fires once for a click, toward the target, at projectile speed', () => {
    const { state, fired } = stepShooting(INITIAL_SHOOTING, {
      trigger: CLICK,
      shot: forward,
      level: open,
      dt: DT,
      weapon: GUN,
      interval: INTERVAL,
    });

    expect(fired).toEqual({ x: 0, y: 0, z: -1 });
    expect(state.projectiles).toHaveLength(1);
    expect(state.projectiles[0].velocity.z).toBeCloseTo(-GUN.speed);
    expect(run(state, { trigger: RELEASED, level: open, steps: 30 }).fired).toBe(0);
  });

  it('fires repeatedly while held, once per fire interval', () => {
    // One second of holding: a shot at t=0, then one every fireInterval.
    const { fired } = run(INITIAL_SHOOTING, { trigger: HELD, level: open, steps: 60 });
    const expected = Math.floor(1 / INTERVAL) + 1;

    expect(Math.abs(fired - expected)).toBeLessThanOrEqual(1);
  });

  it('does not lose a click made while cooling down: it fires when ready', () => {
    const first = stepShooting(INITIAL_SHOOTING, {
      trigger: CLICK,
      shot: forward,
      level: open,
      dt: DT,
      weapon: GUN,
      interval: INTERVAL,
    }).state;
    const second = stepShooting(first, {
      trigger: CLICK,
      shot: forward,
      level: open,
      dt: DT,
      weapon: GUN,
      interval: INTERVAL,
    });

    expect(second.fired).toBeNull();
    expect(second.state.pending).toBe(true);

    const { fired } = run(second.state, {
      trigger: RELEASED,
      level: open,
      steps: Math.ceil(INTERVAL / DT),
    });
    expect(fired).toBe(1);
  });

  it('does not fire without a shot to take', () => {
    expect(
      stepShooting(INITIAL_SHOOTING, {
        trigger: CLICK,
        shot: null,
        level: open,
        dt: DT,
        weapon: GUN,
        interval: INTERVAL,
      }).fired,
    ).toBeNull();
  });
});

describe('projectiles', () => {
  it('fly in a straight line', () => {
    const { state } = run(INITIAL_SHOOTING, { trigger: CLICK, level: open, steps: 11 });
    const [projectile] = state.projectiles;

    // Fired on the first step, then moved for ten.
    expect(projectile.position.z).toBeCloseTo(-GUN.speed * 10 * DT);
    expect(projectile.position.y).toBeCloseTo(1.25);
  });

  it('stop at a block, leaving an impact where they hit it', () => {
    const fired = stepShooting(INITIAL_SHOOTING, {
      trigger: CLICK,
      shot: forward,
      level: walled,
      dt: DT,
      weapon: GUN,
      interval: INTERVAL,
    });
    const { state } = run(fired.state, { trigger: RELEASED, level: walled, steps: 15 });

    expect(state.projectiles).toHaveLength(0);
    expect(state.impacts).toHaveLength(1);
    expect(state.impacts[0].position.z).toBeCloseTo(-9);
    expect(state.impacts[0].position.y).toBeCloseTo(1.25);
  });

  it('stop at the floor', () => {
    const down: Shot = { origin: { x: 0, y: 1, z: 0 }, target: { x: 0, y: 0, z: -2 } };
    const fired = stepShooting(INITIAL_SHOOTING, {
      trigger: CLICK,
      shot: down,
      level: open,
      dt: DT,
      weapon: GUN,
      interval: INTERVAL,
    });
    const { state } = run(fired.state, { trigger: RELEASED, level: open, steps: 5 });

    expect(state.impacts).toHaveLength(1);
    expect(state.impacts[0].position.y).toBeCloseTo(0);
    expect(state.impacts[0].position.z).toBeCloseTo(-2);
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
    const fired = stepShooting(INITIAL_SHOOTING, {
      trigger: CLICK,
      shot: forward,
      level: thin,
      dt: DT,
      weapon: GUN,
      interval: INTERVAL,
    });
    const { state } = run(fired.state, { trigger: RELEASED, level: thin, steps: 10 });

    expect(state.impacts).toHaveLength(1);
    expect(state.impacts[0].position.z).toBeCloseTo(-3);
  });

  it('fly as fast as her weapon sends them, and as far whatever its speed', () => {
    const slow = { ...GUN, speed: GUN.speed / 2 };
    const fired = stepShooting(INITIAL_SHOOTING, {
      trigger: CLICK,
      shot: forward,
      level: open,
      dt: DT,
      weapon: slow,
      interval: INTERVAL,
    });

    expect(fired.state.projectiles[0].velocity.z).toBeCloseTo(-slow.speed);
    // Half as fast, twice as long: the same reach.
    expect(shotLifetime(slow)).toBeCloseTo(2 * shotLifetime(GUN));
    expect(shotLifetime(slow) * slow.speed).toBeCloseTo(SHOOTING.reach);
  });

  it('disappear after their lifetime when they hit nothing', () => {
    const up: Shot = { origin: { x: 0, y: 1, z: 0 }, target: { x: 0, y: 50, z: -50 } };
    const fired = stepShooting(INITIAL_SHOOTING, {
      trigger: CLICK,
      shot: up,
      level: open,
      dt: DT,
      weapon: GUN,
      interval: INTERVAL,
    });
    const { state } = run(fired.state, {
      trigger: RELEASED,
      level: open,
      steps: Math.ceil(shotLifetime(GUN) / DT) + 1,
    });

    expect(state.projectiles).toHaveLength(0);
    expect(state.impacts).toHaveLength(0);
  });

  it('impacts fade out after their lifetime', () => {
    const fired = stepShooting(INITIAL_SHOOTING, {
      trigger: CLICK,
      shot: forward,
      level: walled,
      dt: DT,
      weapon: GUN,
      interval: INTERVAL,
    });
    const hit = run(fired.state, { trigger: RELEASED, level: walled, steps: 15 }).state;
    const later = run(hit, {
      trigger: RELEASED,
      level: walled,
      steps: Math.ceil(SHOOTING.impactLifetime / DT) + 1,
    }).state;

    expect(hit.impacts).toHaveLength(1);
    expect(later.impacts).toHaveLength(0);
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
    let state = stepShooting(INITIAL_SHOOTING, {
      trigger: CLICK,
      shot: forward,
      level: open,
      dt: DT,
      weapon: GUN,
      interval: INTERVAL,
    }).state;
    const hits: number[] = [];

    for (let i = 0; i < 10; i++) {
      const result = stepShooting(state, {
        trigger: RELEASED,
        shot: null,
        level: open,
        dt: DT,
        weapon: GUN,
        interval: INTERVAL,
        targets: [target],
      });
      state = result.state;
      hits.push(...result.hits);
    }

    expect(hits).toEqual([4]);
    expect(state.projectiles).toEqual([]);
    expect(state.impacts[0].position.z).toBeCloseTo(-4.5);
  });

  it('a block in front of the target shields it', () => {
    const shielded: Level = {
      ...open,
      blocks: [
        { min: { x: -5, y: 0, z: -3 }, max: { x: 5, y: 5, z: -2.5 }, kind: 'block', color: '#000' },
      ],
    };
    let state = stepShooting(INITIAL_SHOOTING, {
      trigger: CLICK,
      shot: forward,
      level: shielded,
      dt: DT,
      weapon: GUN,
      interval: INTERVAL,
    }).state;
    const hits: number[] = [];

    for (let i = 0; i < 10; i++) {
      const result = stepShooting(state, {
        trigger: RELEASED,
        shot: null,
        level: shielded,
        dt: DT,
        weapon: GUN,
        interval: INTERVAL,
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

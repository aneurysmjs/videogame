import { describe, expect, it } from 'vitest';
import { dot, length, sub } from '@/modules/game/lib/vec3';
import {
  aimWeapon,
  carryWeapon,
  easePose,
  enemyStance,
  holdWeapon,
  muzzleOf,
  NOT_RELOADING,
  reloadPose,
  WEAPON,
} from '@/modules/game/lib/weapon';

const hold = { side: 0.2, height: 1.3, forward: 0.1, length: 0.5 };
const feet = { x: 4, y: 0, z: -2 };

describe('aimWeapon', () => {
  it('holds the weapon to the right, above the feet and in front, whichever way it faces', () => {
    // Facing +z, the right is -x.
    expect(aimWeapon({ feet, facing: 0, target: { x: 4, y: 1.3, z: 50 }, hold }).pivot).toEqual({
      x: 4 - 0.2,
      y: 1.3,
      z: -2 + 0.1,
    });

    // Facing +x, the right is +z.
    const turned = aimWeapon({ feet, facing: Math.PI / 2, target: { x: 50, y: 1.3, z: -2 }, hold });
    expect(turned.pivot.x).toBeCloseTo(4 + 0.1);
    expect(turned.pivot.z).toBeCloseTo(-2 + 0.2);
  });

  it('points from where it is held straight at the target, the muzzle its length along', () => {
    const target = { x: 9, y: 0.4, z: 7 };
    const pose = aimWeapon({ feet, facing: 0.6, target, hold });
    const muzzle = muzzleOf(pose, hold);
    const toTarget = sub(target, pose.pivot);

    expect(length(pose.direction)).toBeCloseTo(1);
    expect(dot(pose.direction, toTarget)).toBeCloseTo(length(toTarget));
    expect(length(sub(muzzle, pose.pivot))).toBeCloseTo(0.5);
    // The muzzle is on the way to the target.
    expect(length(sub(target, muzzle))).toBeCloseTo(length(toTarget) - 0.5);
  });

  it('points level ahead at a target right where it is held', () => {
    const { pivot } = aimWeapon({ feet, facing: 0, target: feet, hold });

    expect(aimWeapon({ feet, facing: 0, target: pivot, hold }).direction).toEqual({
      x: 0,
      y: 0,
      z: 1,
    });
  });
});

describe('carryWeapon', () => {
  it('lets the muzzle down and across the body, held where it is aimed from', () => {
    const carried = carryWeapon(hold, WEAPON.lowered);
    const level = carryWeapon(hold, { drop: 0, across: 0 });

    expect(carried.pivot).toEqual({ x: -0.2, y: 1.3, z: 0.1 });
    expect(level.direction.x).toBeCloseTo(0);
    expect(level.direction.y).toBeCloseTo(0);
    expect(level.direction.z).toBeCloseTo(1);
    expect(muzzleOf(carried, hold).y).toBeLessThan(muzzleOf(level, hold).y - 0.2);
    // Held on the right (-x), the muzzle comes in toward the middle.
    expect(muzzleOf(carried, hold).x).toBeGreaterThan(-0.2);
    expect(length(carried.direction)).toBeCloseTo(1);
  });
});

describe('holdWeapon', () => {
  it('carries the weapon as the stance says, whatever there is to aim at', () => {
    const target = { x: 0, y: 1, z: 10 };

    expect(holdWeapon({ hold, stance: 'lowered', target })).toEqual(
      carryWeapon(hold, WEAPON.lowered),
    );
    expect(holdWeapon({ hold, stance: 'ready', target: null })).toEqual(
      carryWeapon(hold, WEAPON.ready),
    );
  });

  it('aims at the target, exactly as the rules have the weapon', () => {
    const target = { x: 2, y: 1.1, z: 9 };

    expect(holdWeapon({ hold, stance: 'aimed', target })).toEqual(
      aimWeapon({ feet: { x: 0, y: 0, z: 0 }, facing: 0, target, hold }),
    );
    // The player's comes round with the aim, as `muzzleFor` has it.
    expect(holdWeapon({ hold, stance: 'aimed', target, swings: true })).toEqual(
      aimWeapon({ feet: { x: 0, y: 0, z: 0 }, facing: Math.atan2(2, 9), target, hold }),
    );
  });

  it('points level ahead with nothing to aim at', () => {
    expect(holdWeapon({ hold, stance: 'aimed', target: null }).direction.z).toBeCloseTo(1);
  });

  it('aims no further round than it can turn', () => {
    const behind = holdWeapon({ hold, stance: 'aimed', target: { x: 3, y: 1.3, z: -8 } });
    const turn = Math.atan2(behind.direction.x, behind.direction.z);

    expect(turn).toBeCloseTo(WEAPON.aimTurn);
    expect(length(behind.direction)).toBeCloseTo(1);
  });
});

describe('enemyStance', () => {
  it('has the weapon up in a fight, nearly up on a search, down on patrol', () => {
    expect(enemyStance({ mood: 'chase' })).toBe('aimed');
    expect(enemyStance({ mood: 'search' })).toBe('ready');
    expect(enemyStance({ mood: 'patrol' })).toBe('lowered');
  });
});

describe('easePose', () => {
  it('goes from one pose to the other, pointing somewhere all the way', () => {
    const from = carryWeapon(hold, WEAPON.lowered);
    const to = holdWeapon({ hold, stance: 'aimed', target: { x: -4, y: 2, z: 6 } });

    expect(easePose(from, to, 0)).toBe(from);
    expect(easePose(from, to, 1)).toBe(to);
    expect(easePose(from, to, 5)).toBe(to);

    const half = easePose(from, to, 0.5);
    expect(length(half.direction)).toBeCloseTo(1);
    expect(half.direction.y).toBeGreaterThan(from.direction.y);
    expect(half.direction.y).toBeLessThan(to.direction.y);
  });

  it('takes the new direction outright when the two are opposite', () => {
    const ahead = { pivot: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 1 } };
    const back = { pivot: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -1 } };

    expect(easePose(ahead, back, 0.5).direction).toEqual(back.direction);
  });
});

describe('reloadPose', () => {
  it('is no reload when not reloading', () => {
    expect(reloadPose(null)).toBe(NOT_RELOADING);
  });

  it('starts and ends where the weapon was held, so nothing jumps either side of a reload', () => {
    expect(reloadPose(0).lowered).toBeCloseTo(0);
    expect(reloadPose(0).loading).toBeCloseTo(0);
    expect(reloadPose(1).lowered).toBeCloseTo(0);
    expect(reloadPose(1).loading).toBeCloseTo(0);
  });

  it('lets the weapon down while the left hand is at the breech, pushing a round in', () => {
    const middle = [0.35, 0.45, 0.5, 0.55, 0.65].map(reloadPose);

    expect(middle.every(({ lowered }) => lowered === 1)).toBe(true);
    expect(middle.every(({ loading }) => loading > 0.65 && loading <= 1)).toBe(true);
    // It pushes: the hand moves in the middle of it.
    expect(new Set(middle.map(({ loading }) => loading.toFixed(2))).size).toBeGreaterThan(1);
  });

  it('moves smoothly: no step from one sixtieth of it to the next', () => {
    for (let n = 0; n < 150; n++) {
      const now = reloadPose(n / 150);
      const next = reloadPose((n + 1) / 150);

      expect(Math.abs(next.lowered - now.lowered)).toBeLessThan(0.1);
      expect(Math.abs(next.loading - now.loading)).toBeLessThan(0.1);
    }
  });
});

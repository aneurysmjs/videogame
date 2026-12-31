import { describe, expect, it } from 'vitest';
import { STEP } from '@/modules/game/lib/clock';
import { block, type Box, type Vec3 } from '@/modules/game/lib/level';
import type { Trigger } from '@/modules/game/lib/shooting';
import {
  cookedShare,
  landingOf,
  type LandingOfParams,
  lofted,
  stepThrow,
  type StepThrowParams,
  THROW,
  throwFrom,
  throwVelocity,
} from '@/modules/game/lib/throw';
import type { Hold } from '@/modules/game/lib/weapon';

const PRESS: Trigger = { held: true, pressed: true, released: false };
const HOLD: Trigger = { held: true, pressed: false, released: false };
const LET_GO: Trigger = { held: false, pressed: false, released: true };
const TAKEN: Trigger = { held: false, pressed: false, released: false };

/** Nothing aimed, and nothing thrown. */
const NOTHING = { held: null, thrown: null, bursts: false };

const step = (before: number | null, trigger: Trigger, more: Partial<StepThrowParams> = {}) =>
  stepThrow(before, { cook: false, fuse: 2, able: true, dt: STEP, ...more, trigger });

describe('stepThrow', () => {
  it('aims from a press, for as long as it is held', () => {
    expect(step(null, PRESS)).toEqual({ held: 0, thrown: null, bursts: false });
    expect(step(5, HOLD)).toEqual({ held: 5 + STEP, thrown: null, bursts: false });
  });

  it('throws as it is let go of, its fuse whole, however long it was held', () => {
    expect(step(5, LET_GO)).toEqual({ held: null, thrown: 2, bursts: false });
  });

  it('is called off by a button taken away: not held, and not let go of', () => {
    expect(step(1, TAKEN)).toEqual(NOTHING);
  });

  it('does nothing while it may not fire, and drops one that was aimed', () => {
    for (const trigger of [PRESS, HOLD, LET_GO]) {
      expect(step(null, trigger, { able: false })).toEqual(NOTHING);
      expect(step(1, trigger, { able: false })).toEqual(NOTHING);
    }
  });

  it('begins none from a trigger held through a wait, nor from one let go of', () => {
    expect(step(null, HOLD)).toEqual(NOTHING);
    expect(step(null, LET_GO)).toEqual(NOTHING);
  });

  it('throws one pressed and let go of within a step', () => {
    expect(step(null, { held: false, pressed: true, released: true }).thrown).toBe(2);
  });

  it('cooking, leaves with what is left of its fuse', () => {
    expect(step(0.5 - STEP, LET_GO, { cook: true }).thrown).toBeCloseTo(1.5, 9);
  });

  it('cooking, bursts in her hand once, the step its fuse runs out in', () => {
    let held: number | null = null;
    const burst: number[] = [];

    for (let n = 0; n < 300; n++) {
      const now = step(held, n === 0 ? PRESS : HOLD, { cook: true });
      held = now.held;
      if (now.bursts) {
        burst.push(n);
      }
    }

    // Two seconds from the press, as one thrown in that step would: its 120th step.
    expect(burst).toEqual([119]);
  });
});

describe('cookedShare', () => {
  it('is how much of the fuse is burnt, and none for one that does not cook', () => {
    expect(cookedShare(0.5, { cook: true, fuse: 2 })).toBe(0.25);
    expect(cookedShare(9, { cook: true, fuse: 2 })).toBe(1);
    expect(cookedShare(0.5, { cook: false, fuse: 2 })).toBe(0);
  });
});

describe('lofted', () => {
  const pitch = ({ x, y, z }: Vec3) => (Math.atan2(y, Math.hypot(x, z)) * 180) / Math.PI;

  it('turns the crosshair’s line up, the same way over the floor, a unit vector still', () => {
    const up = lofted({ x: 0.6, y: 0, z: -0.8 }, 20);

    expect(pitch(up)).toBeCloseTo(20, 9);
    expect(Math.hypot(up.x, up.y, up.z)).toBeCloseTo(1, 12);
    expect(up.x / up.z).toBeCloseTo(0.6 / -0.8, 12);
  });

  it('never goes over her head and back', () => {
    const steep = lofted({ x: 0, y: Math.sin(1.4), z: -Math.cos(1.4) }, 60);

    expect(pitch(steep)).toBeCloseTo(THROW.steepest, 9);
    expect(steep.z).toBeLessThan(0);
  });

  it('leaves straight up and straight down as they are', () => {
    expect(lofted({ x: 0, y: 1, z: 0 }, 20)).toEqual({ x: 0, y: 1, z: 0 });
    expect(lofted({ x: 0, y: -1, z: 0 }, 20)).toEqual({ x: 0, y: -1, z: 0 });
  });
});

describe('throwVelocity', () => {
  it('is its speed along the throw, and its share of her going over the floor, never her fall', () => {
    expect(
      throwVelocity({
        direction: { x: 0, y: 0, z: -1 },
        speed: 16,
        going: { x: 6, y: -9, z: 2 },
        inherit: 0.5,
      }),
    ).toEqual({ x: 3, y: 0, z: -15 });
  });
});

describe('throwFrom', () => {
  const hold: Hold = { height: 1.3, side: 0.2, forward: 0.1, length: 0.4 };
  const params = {
    feet: { x: 0, y: 0, z: 0 },
    hold,
    direction: { x: 0, y: 0, z: -1 },
    radius: 0.08,
  };

  it('is where the grenade is drawn in her hand, held along the throw', () => {
    const { from, aim } = throwFrom({ ...params, blocks: [] });

    expect(from.z).toBeLessThan(-hold.length);
    expect(aim.z).toBeLessThan(from.z);
  });

  it('stays on her side of a wall she is up against', () => {
    const face = -0.35;
    const wall: Box = { min: { x: -5, y: 0, z: -2 }, max: { x: 5, y: 3, z: face } };

    expect(throwFrom({ ...params, blocks: [wall] }).from.z).toBeGreaterThanOrEqual(face + 0.079);
  });
});

describe('landingOf', () => {
  const params: LandingOfParams = {
    from: { x: 0, y: 1.3, z: 0 },
    velocity: { x: 0, y: 4, z: -15 },
    gravity: 25,
    radius: 0.08,
    seconds: 2,
    level: { halfExtent: 30, blocks: [] },
    targets: [],
  };
  const end = (more: Partial<LandingOfParams>) => landingOf({ ...params, ...more }).points.at(-1)!;

  it('ends with the ball on the floor, its middle its radius over it, when gravity has it there', () => {
    const { points, seconds } = landingOf(params);
    const exact = (4 + Math.sqrt(16 + 2 * 25 * (1.3 - 0.08))) / 25;

    expect(points.at(-1)!.y).toBeCloseTo(0.08, 6);
    expect(seconds).toBeCloseTo(exact, 2);
    expect(points.at(-1)!.z).toBeCloseTo(-15 * exact, 1);
  });

  it('ends at a block, someone, or the map’s edge, the ball’s side against it', () => {
    const box = block({ x: 0, z: -5.5, width: 2, depth: 1, height: 4, color: '#888888' });

    expect(end({ level: { halfExtent: 30, blocks: [box] } }).z).toBeCloseTo(-4.92, 6);
    expect(end({ targets: [box] }).z).toBeCloseTo(-4.92, 6);
    expect(end({ level: { halfExtent: 5, blocks: [] } }).z).toBeCloseTo(-4.92, 6);
  });

  it('goes no further than its fuse lasts', () => {
    const { points, seconds } = landingOf({ ...params, seconds: 0.2 });

    expect(seconds).toBeCloseTo(0.2, 9);
    expect(points.at(-1)!.z).toBeCloseTo(-3, 9);
  });
});

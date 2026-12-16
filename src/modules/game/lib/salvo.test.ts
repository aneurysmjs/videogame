import { describe, expect, it } from 'vitest';
import { STEP } from '@/modules/game/lib/clock';
import { TEST_SALVO } from '@/modules/game/lib/fixtures';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import {
  chargeShare,
  type FiringSalvo,
  type Ground,
  impactPoints,
  NO_SALVO,
  pointsAlong,
  rangeAt,
  type Salvo,
  SALVO,
  type SalvoStep,
  type SightLine,
  stepSalvo,
  type StepSalvoParams,
  targetAhead,
  type Targeting,
  targetingBetween,
} from '@/modules/game/lib/salvo';
import type { Trigger } from '@/modules/game/lib/shooting';
import { unit } from '@/modules/game/lib/vec3';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const across = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);

const FEET = vec(0, 0, 6);
const OPEN: Ground = { halfExtent: 30, blocks: [] };
/** A barricade's height of block, right across the way 9 to 11 m ahead of her. */
const STEP_UP: Box = { min: vec(-30, 0, -5), max: vec(30, 1, -3) };

/** The camera behind her and over her right shoulder, looking −z, `down` radians down. */
const sightDown = (down: number): SightLine => ({
  origin: vec(0.6, 2.5, 9),
  direction: unit(vec(0, -Math.tan(down), -1))!,
});
const SIGHT = sightDown(0.3);

const HELD: Trigger = { held: true, pressed: false };
const PULLED: Trigger = { held: true, pressed: true };
const LET_GO: Trigger = { held: false, pressed: false, released: true };
const TAKEN: Trigger = { held: false, pressed: false };

const params = (trigger: Trigger, more: Partial<StepSalvoParams> = {}): StepSalvoParams => ({
  tuning: TEST_SALVO,
  trigger,
  able: true,
  rested: true,
  rounds: TEST_SALVO.count,
  feet: FEET,
  sight: SIGHT,
  ground: OPEN,
  roll: [1, 1],
  dt: STEP,
  ...more,
});

/** A charge held `seconds`, from the pull of the trigger. */
function charged(seconds: number, more: Partial<StepSalvoParams> = {}): Salvo {
  let { salvo } = stepSalvo(NO_SALVO, params(PULLED, more));
  for (let n = 0; n < Math.round(seconds / STEP); n++) {
    ({ salvo } = stepSalvo(salvo, params(HELD, more)));
  }

  return salvo;
}

/** Every step of `salvo` from here until it is idle, the trigger as given. */
function playOn(salvo: Salvo, trigger: Trigger): SalvoStep[] {
  const steps: SalvoStep[] = [];
  let now = salvo;
  while (now.phase !== 'idle' && steps.length < 600) {
    const step = stepSalvo(now, params(trigger));
    steps.push(step);
    now = step.salvo;
  }

  return steps;
}

describe('the charge', () => {
  it('goes from the nearest to the furthest evenly, and never past it', () => {
    const { minRange, maxRange, chargeDuration } = TEST_SALVO;

    expect(rangeAt(0, TEST_SALVO)).toBe(minRange);
    expect(rangeAt(chargeDuration / 2, TEST_SALVO)).toBeCloseTo((minRange + maxRange) / 2);
    expect(rangeAt(chargeDuration, TEST_SALVO)).toBe(maxRange);
    expect(rangeAt(chargeDuration * 10, TEST_SALVO)).toBe(maxRange);
    expect(chargeShare(chargeDuration * 10, TEST_SALVO)).toBe(1);
  });

  it('stays at its nearest with the two tuned the wrong way round, and is whole with no time', () => {
    expect(rangeAt(5, { ...TEST_SALVO, minRange: 12, maxRange: 6 })).toBe(12);
    expect(chargeShare(0, { ...TEST_SALVO, chargeDuration: 0 })).toBe(1);
  });
});

describe('targetAhead', () => {
  it('is that far from her, under the crosshair, however high or low the camera looks', () => {
    for (const down of [-0.6, 0, 0.3, 0.9]) {
      for (const range of [4, 8, 18]) {
        const at = targetAhead({ feet: FEET, sight: sightDown(down), range, ground: OPEN });

        expect(across(at, FEET)).toBeCloseTo(range, 9);
        // The camera looks along x = 0.6: the circle is on the vertical line it sees in the middle.
        expect(at.x).toBeCloseTo(0.6, 9);
        expect(at.z).toBeLessThan(FEET.z);
        expect(at.y).toBe(0);
      }
    }
  });

  it('is on top of what stands there', () => {
    const at = targetAhead({
      feet: FEET,
      sight: SIGHT,
      range: 10,
      ground: { halfExtent: 30, blocks: [STEP_UP] },
    });

    expect(at.y).toBe(1);
  });

  it('is nearer, the same way, where the map ends first', () => {
    const ground: Ground = { halfExtent: 10, blocks: [] };
    const far = targetAhead({ feet: FEET, sight: SIGHT, range: 18, ground: OPEN });
    const at = targetAhead({ feet: FEET, sight: SIGHT, range: 18, ground });

    expect(at.z).toBeCloseTo(-(10 - SALVO.edge), 9);
    expect((at.x - FEET.x) / (at.z - FEET.z)).toBeCloseTo((far.x - FEET.x) / (far.z - FEET.z), 9);
  });
});

describe('impactPoints', () => {
  const center = vec(2, 0, -8);
  const base = { feet: FEET, center, radius: 3, roll: [7, 4], ground: OPEN };

  it('is every grenade’s own, all inside the circle, however many there are', () => {
    for (const count of [1, 3, 6, 30]) {
      const points = impactPoints({ ...base, count });

      expect(points).toHaveLength(count);
      for (const [n, point] of points.entries()) {
        expect(across(point, center)).toBeLessThanOrEqual(3);
        for (const other of points.slice(n + 1)) {
          expect(across(point, other)).toBeGreaterThan(0.3);
        }
      }
    }
  });

  it('covers the circle evenly: not all in the middle, nor all to one side', () => {
    for (let salvo = 0; salvo < 20; salvo++) {
      const points = impactPoints({ ...base, count: 6, roll: [7, salvo] });
      const out = points.map((point) => across(point, center));
      const mean = points.reduce((sum, { x, z }) => ({ x: sum.x + x / 6, z: sum.z + z / 6 }), {
        x: 0,
        z: 0,
      });

      // As many in the inner half of its area as in the outer.
      expect(out.filter((far) => far < 3 * Math.SQRT1_2)).toHaveLength(3);
      expect(Math.max(...out)).toBeGreaterThan(2.5);
      expect(Math.hypot(mean.x - center.x, mean.z - center.z)).toBeLessThan(0.75);
    }
  });

  it('is the same for the same roll, and turned for another', () => {
    const points = impactPoints({ ...base, count: 6 });

    expect(impactPoints({ ...base, count: 6 })).toEqual(points);
    expect(impactPoints({ ...base, count: 6, roll: [7, 5] })).not.toEqual(points);
  });

  it('sends the nearest to her first', () => {
    const away = impactPoints({ ...base, count: 12 }).map((point) => across(point, FEET));

    expect(away).toEqual([...away].sort((a, b) => a - b));
  });

  it('stays on the map, each on what stands under it', () => {
    const edge = 9;
    const points = impactPoints({
      ...base,
      center: vec(edge - SALVO.edge, 0, -4),
      count: 12,
      ground: { halfExtent: edge, blocks: [{ min: vec(-9, 0, -4), max: vec(9, 1, 9) }] },
    });

    expect(points.every(({ x }) => x <= edge - SALVO.edge)).toBe(true);
    expect(points.every(({ y, z }) => y === (z >= -4 ? 1 : 0))).toBe(true);
    expect(new Set(points.map(({ y }) => y)).size).toBe(2);
  });
});

describe('stepSalvo', () => {
  it('does nothing until the trigger is pulled', () => {
    expect(stepSalvo(NO_SALVO, params(TAKEN))).toEqual({
      salvo: NO_SALVO,
      target: null,
      fires: false,
    });
    // Let go of with nothing charged: a trigger held since another weapon was in her hand.
    expect(stepSalvo(NO_SALVO, params(LET_GO)).salvo).toBe(NO_SALVO);
  });

  it('charges while it is held, the circle going out, and fires nothing', () => {
    const half = charged(TEST_SALVO.chargeDuration / 2);
    const full = charged(TEST_SALVO.chargeDuration * 3);

    expect(charged(0)).toMatchObject({ phase: 'charging', elapsed: 0 });
    expect(half.phase === 'charging' && across(half.center, FEET)).toBeCloseTo(13, 6);
    expect(full.phase === 'charging' && across(full.center, FEET)).toBeCloseTo(
      TEST_SALVO.maxRange,
      9,
    );
    expect(stepSalvo(half, params(HELD))).toMatchObject({ fires: false });
  });

  it('follows her and where she looks as it charges', () => {
    const salvo = charged(0.5);
    const feet = vec(4, 0, 2);
    const sight: SightLine = { origin: vec(7, 2.5, 2.6), direction: vec(-1, 0, 0) };
    const { target } = stepSalvo(salvo, params(HELD, { feet, sight }));

    expect(target!.x).toBeLessThan(feet.x - TEST_SALVO.minRange);
    expect(target!.z).toBeCloseTo(2.6, 9);
  });

  it('is let go of early at the range it had reached, or at its nearest for a tap', () => {
    const early = stepSalvo(charged(0.3), params(LET_GO));
    const tap = stepSalvo(NO_SALVO, params({ held: false, pressed: true, released: true }));

    expect(early.fires).toBe(true);
    expect(early.salvo.phase === 'firing' && across(early.salvo.center, FEET)).toBeCloseTo(
      rangeAt(0.3, TEST_SALVO),
      6,
    );
    expect(tap.fires).toBe(true);
    expect(tap.salvo.phase === 'firing' && across(tap.salvo.center, FEET)).toBeCloseTo(
      TEST_SALVO.minRange,
      9,
    );
  });

  it('settles every impact as it is let go of, and sends a grenade to each, its gap apart', () => {
    const released = stepSalvo(charged(0.5), params(LET_GO));
    const firing = released.salvo as FiringSalvo;
    // Whatever she does from here: walked off, looking elsewhere.
    const steps = [released, ...playOn(firing, TAKEN)];
    const fired = steps.flatMap(({ fires, target }, n) => (fires ? [{ n, target }] : []));
    const gap = Math.round(TEST_SALVO.interval / STEP);

    expect(fired.map(({ target }) => target)).toEqual(firing.impacts);
    expect(fired.map(({ n }) => n)).toEqual(firing.impacts.map((_, n) => n * gap));
    // Idle in the very step the last leaves in.
    expect(steps.at(-1)).toMatchObject({ salvo: NO_SALVO, fires: true });
  });

  it('is one salvo however the trigger is worked while it goes', () => {
    const released = stepSalvo(charged(0.5), params(LET_GO));
    const firing = released.salvo as FiringSalvo;

    for (const trigger of [PULLED, HELD, LET_GO, TAKEN]) {
      const steps = playOn(firing, trigger);

      expect(steps.filter(({ fires }) => fires)).toHaveLength(TEST_SALVO.count - 1);
      expect(
        steps.every(({ salvo }) =>
          salvo.phase === 'idle' || salvo === NO_SALVO
            ? true
            : salvo.phase === 'firing' && salvo.impacts === firing.impacts,
        ),
      ).toBe(true);
    }
  });

  it('is called off, with nothing fired, by a trigger taken away', () => {
    expect(stepSalvo(charged(0.5), params(TAKEN))).toEqual({
      salvo: NO_SALVO,
      target: null,
      fires: false,
    });
  });

  it('begins no charge before the cooldown is over, and one as it ends, still held', () => {
    expect(stepSalvo(NO_SALVO, params(PULLED, { rested: false })).salvo).toBe(NO_SALVO);
    expect(stepSalvo(NO_SALVO, params(HELD, { rested: false })).salvo).toBe(NO_SALVO);
    expect(stepSalvo(NO_SALVO, params(HELD)).salvo.phase).toBe('charging');
  });

  it('sends no more than the rounds left, and drops it when the weapon can no longer fire', () => {
    const short = stepSalvo(charged(0.5), params(LET_GO, { rounds: 2 }));
    const firing = stepSalvo(charged(0.5), params(LET_GO)).salvo;

    expect(short.salvo.phase === 'firing' && short.salvo.impacts).toHaveLength(2);
    expect(stepSalvo(NO_SALVO, params(PULLED, { rounds: 0 })).salvo).toBe(NO_SALVO);
    expect(stepSalvo(charged(0.5), params(LET_GO, { able: false })).fires).toBe(false);
    expect(stepSalvo(firing, params(TAKEN, { able: false })).salvo).toBe(NO_SALVO);
  });
});

describe('a salvo as it is drawn', () => {
  const at = (x: number, charge: number, lob: boolean): Targeting => ({
    weapon: 'any',
    center: vec(x, 0, 0),
    radius: 2,
    charge,
    lob: lob ? { from: vec(x, 1, 0), velocity: vec(0, x, 0), gravity: 25, seconds: 3 } : null,
  });

  it('is between the last two steps', () => {
    const between = targetingBetween(at(0, 0.2, true), at(4, 0.4, true), 0.25);

    expect(between.center.x).toBe(1);
    expect(between.charge).toBeCloseTo(0.25);
    expect(between.lob).toEqual({
      from: vec(1, 1, 0),
      velocity: vec(0, 1, 0),
      gravity: 25,
      seconds: 3,
    });
  });

  it('is where it is as it appears, and has no arc once let go of', () => {
    const now = at(4, 0.4, true);

    expect(targetingBetween(null, now, 0.25)).toBe(now);
    expect(targetingBetween(now, at(4, 1, false), 0.25).lob).toBeNull();
  });

  it('has its dots evenly along the arc, round its corners', () => {
    const dots = pointsAlong([vec(0, 0, 0), vec(1, 0, 0), vec(1, 2, 0)], 0.75, 0.5);

    expect(dots).toEqual([vec(0.5, 0, 0), vec(1, 0.25, 0), vec(1, 1, 0), vec(1, 1.75, 0)]);
    expect(pointsAlong([vec(0, 0, 0)], 0.5, 0)).toEqual([]);
  });
});

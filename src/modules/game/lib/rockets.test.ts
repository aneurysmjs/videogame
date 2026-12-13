import { describe, expect, it } from 'vitest';
import type { Target } from '@/modules/game/lib/enemies';
import { TEST_ROCKETS } from '@/modules/game/lib/fixtures';
import type { FragmentSpec } from '@/modules/game/lib/fragments';
import type { Box, Colliders, Vec3 } from '@/modules/game/lib/level';
import { MOVEMENT } from '@/modules/game/lib/physics';
import {
  blastSafe,
  blastWounds,
  fireRocket,
  motorBurns,
  NO_ROCKETS,
  ROCKET,
  type Rockets,
  stepRockets,
} from '@/modules/game/lib/rockets';
import { UNTURNED, ZERO } from '@/modules/game/lib/vec3';

const DT = 1 / 60;
const SPEED = 18;
const OPEN: Colliders = { halfExtent: 60, blocks: [] };
const LAUNCHERS = { launcher: TEST_ROCKETS };

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** A box `size` across, its middle at `middle`. */
function boxAt(middle: Vec3, size = 1): Box {
  const half = size / 2;

  return {
    min: vec(middle.x - half, middle.y - half, middle.z - half),
    max: vec(middle.x + half, middle.y + half, middle.z + half),
  };
}

/** Someone to hit: a box 1 m across, its middle at `middle`. */
function targetAt(id: number, middle: Vec3): Target {
  return { id, ...boxAt(middle) };
}

/** One rocket fired along +x from (0, 1, 0), by enemy 7. */
function fired(): Rockets {
  return fireRocket(NO_ROCKETS, {
    shot: { origin: vec(0, 1, 0), target: vec(10, 1, 0) },
    speed: SPEED,
    weapon: 'launcher',
    by: 7,
    reach: 0.4,
  });
}

interface FlyParams {
  level?: Colliders;
  targets?: readonly Target[];
  steps: number;
}

/** The rockets flown `steps` steps, and every burst on the way. */
function fly(state: Rockets, { level = OPEN, targets = [], steps }: FlyParams) {
  let rockets = state;
  const bursts = [];

  for (let step = 0; step < steps; step++) {
    const flown = stepRockets(rockets, { level, dt: DT, targets, launchers: LAUNCHERS });
    rockets = flown.state;
    bursts.push(...flown.bursts);
  }

  return { rockets, bursts };
}

describe('fireRocket', () => {
  it('sends a rocket from the muzzle toward the target, at its weapon’s speed', () => {
    const [rocket] = fired().flying;

    expect(rocket.position).toEqual(vec(0, 1, 0));
    expect(rocket.velocity).toEqual(vec(SPEED, 0, 0));
    expect(rocket).toMatchObject({ flown: 0, weapon: 'launcher', by: 7, reach: 0.4 });
  });

  it('sends none at the point it leaves from', () => {
    const shot = { origin: vec(1, 1, 1), target: vec(1, 1, 1) };

    expect(
      fireRocket(NO_ROCKETS, { shot, speed: SPEED, weapon: 'launcher', by: 7, reach: 0.4 }),
    ).toBe(NO_ROCKETS);
  });
});

describe('stepRockets', () => {
  it('flies straight on at its speed, counting the metres', () => {
    const { rockets, bursts } = fly(fired(), { steps: 30 });
    const [rocket] = rockets.flying;

    expect(bursts).toEqual([]);
    expect(rocket.position.x).toBeCloseTo(SPEED * 0.5, 9);
    expect(rocket.flown).toBeCloseTo(SPEED * 0.5, 9);
  });

  it('bursts against a block, put back off it along its way', () => {
    const wall = { min: vec(5, 0, -2), max: vec(5.5, 3, 2) };
    const { rockets, bursts } = fly(fired(), { level: { ...OPEN, blocks: [wall] }, steps: 30 });

    expect(rockets.flying).toEqual([]);
    expect(bursts).toHaveLength(1);
    expect(bursts[0].at.x).toBeCloseTo(5 - ROCKET.standOff, 9);
    expect(bursts[0]).toMatchObject({ weapon: 'launcher', by: 7, struck: null });
    expect(rockets.blasts).toEqual([
      expect.objectContaining({ at: bursts[0].at, radius: TEST_ROCKETS.blastRadius }),
    ]);
  });

  it('bursts as its nose meets a block: no part of it is ever drawn in the block', () => {
    const wall = { min: vec(5, 0, -2), max: vec(5.5, 3, 2) };
    let rockets = fired();
    let furthest = 0;

    for (let step = 0; step < 30 && rockets.flying.length > 0; step++) {
      for (const rocket of rockets.flying) {
        furthest = Math.max(furthest, rocket.position.x + rocket.reach);
      }
      rockets = stepRockets(rockets, {
        level: { ...OPEN, blocks: [wall] },
        dt: DT,
        targets: [],
        launchers: LAUNCHERS,
      }).state;
    }

    expect(rockets.flying).toEqual([]);
    expect(furthest).toBeLessThanOrEqual(5);
    expect(furthest).toBeGreaterThan(5 - SPEED * DT);
  });

  it('bursts on the floor', () => {
    const down = fireRocket(NO_ROCKETS, {
      shot: { origin: vec(0, 1, 0), target: vec(2, 0, 0) },
      speed: SPEED,
      weapon: 'launcher',
      by: 7,
      reach: 0.4,
    });
    const { bursts } = fly(down, { steps: 20 });

    expect(bursts).toHaveLength(1);
    expect(bursts[0].at.x).toBeCloseTo(2 - ROCKET.standOff * (2 / Math.hypot(2, 1)), 6);
  });

  it('bursts on its own where its range runs out, not a step later', () => {
    const steps = Math.ceil(TEST_ROCKETS.range / SPEED / DT) + 2;
    const { bursts } = fly(fired(), { steps });

    expect(bursts).toHaveLength(1);
    expect(bursts[0].at.x).toBeCloseTo(TEST_ROCKETS.range, 6);
    expect(bursts[0].struck).toBeNull();
  });

  it('hits whoever is in its way square, but never the one who fired it', () => {
    const shooter = targetAt(7, vec(2, 1, 0));
    const victim = targetAt(3, vec(6, 1, 0));
    const { bursts } = fly(fired(), { targets: [shooter, victim], steps: 30 });

    expect(bursts).toHaveLength(1);
    expect(bursts[0].struck).toBe(3);
    expect(bursts[0].at.x).toBeCloseTo(5.5 - ROCKET.standOff, 9);
  });

  it('keeps a blast a moment to be drawn, then lets it go', () => {
    const wall = { min: vec(1, 0, -2), max: vec(1.5, 3, 2) };
    const burst = fly(fired(), { level: { ...OPEN, blocks: [wall] }, steps: 10 }).rockets;

    expect(burst.blasts).toHaveLength(1);
    expect(fly(burst, { steps: Math.ceil(ROCKET.blastLifetime / DT) }).rockets.blasts).toEqual([]);
  });
});

describe('blastWounds', () => {
  const at = vec(0, 1, 0);
  const wounds = (targets: readonly Target[], blocks: readonly Box[] = []) =>
    blastWounds({ at, launcher: TEST_ROCKETS, targets, blocks });

  it('takes all of its damage off whoever it bursts against, and throws them its hardest', () => {
    expect(wounds([targetAt(1, vec(0.3, 1, 0))])).toEqual([
      {
        id: 1,
        damage: TEST_ROCKETS.blastDamage,
        knock: vec(TEST_ROCKETS.knockback, MOVEMENT.knockLift, 0),
      },
    ]);
  });

  it('throws them away from it over the floor, and off it, as hard as it hurts them', () => {
    const { blastDamage, knockback } = TEST_ROCKETS;
    // Off to one side and behind, 3 m from the burst to their middle over the floor.
    const [wound] = wounds([targetAt(1, vec(-1.8, 1.5, 2.4))]);
    const share = wound.damage / blastDamage;

    expect(share).toBeGreaterThan(TEST_ROCKETS.edgeDamage);
    expect(share).toBeLessThan(1);
    expect(wound.knock.x).toBeCloseTo((-1.8 / 3) * knockback * share, 9);
    expect(wound.knock.z).toBeCloseTo((2.4 / 3) * knockback * share, 9);
    expect(wound.knock.y).toBeCloseTo(MOVEMENT.knockLift * share, 9);
  });

  it('throws one right over or under it only up, and nobody with no knockback', () => {
    const [over] = wounds([targetAt(1, vec(0, 2.2, 0))]);
    const [still] = blastWounds({
      at,
      launcher: { ...TEST_ROCKETS, knockback: 0 },
      targets: [targetAt(1, vec(0.3, 1, 0))],
      blocks: [],
    });

    expect(over.knock.x).toBe(0);
    expect(over.knock.z).toBe(0);
    expect(over.knock.y).toBeGreaterThan(0);
    expect(still.knock).toEqual(ZERO);
    expect(still.damage).toBe(TEST_ROCKETS.blastDamage);
  });

  it('takes less further out, evenly down to its edge’s share, measured to the nearest of them', () => {
    const { blastRadius: radius, blastDamage, edgeDamage } = TEST_ROCKETS;
    // Their near sides half way out, and right at the edge.
    const half = wounds([targetAt(1, vec(radius / 2 + 0.5, 1, 0))])[0];
    const edge = wounds([targetAt(2, vec(radius + 0.5, 1, 0))])[0];

    expect(half.damage).toBeCloseTo(blastDamage * (1 - (1 - edgeDamage) / 2), 9);
    expect(edge.damage).toBeCloseTo(blastDamage * edgeDamage, 9);
  });

  it('does not reach past its radius', () => {
    expect(wounds([targetAt(1, vec(TEST_ROCKETS.blastRadius + 0.6, 1, 0))])).toEqual([]);
  });

  it('is shielded by a block between it and their middle', () => {
    const wall = { min: vec(1, 0, -2), max: vec(1.2, 3, 2) };

    expect(wounds([targetAt(1, vec(2, 1, 0))], [wall])).toEqual([]);
    expect(wounds([targetAt(1, vec(2, 1, 0))])).toHaveLength(1);
  });
});

describe('blastSafe', () => {
  it('is whether every friend is out of the blast where it would burst', () => {
    const at = vec(0, 1, 0);
    const near = boxAt(vec(TEST_ROCKETS.blastRadius, 1, 0));
    const far = boxAt(vec(TEST_ROCKETS.blastRadius + 1, 1, 0));

    expect(blastSafe({ at, launcher: TEST_ROCKETS, friends: [far] })).toBe(true);
    expect(blastSafe({ at, launcher: TEST_ROCKETS, friends: [far, near] })).toBe(false);
    expect(blastSafe({ at, launcher: TEST_ROCKETS, friends: [] })).toBe(true);
  });
});

describe('motorBurns', () => {
  /** A piece at `x` along the way it flew (+x). */
  const piece = (x: number, burning = false): FragmentSpec => ({
    position: vec(x, 1, 0),
    orientation: UNTURNED,
    velocity: vec(SPEED, 0, 0),
    spin: ZERO,
    shape: { points: [], min: ZERO, max: ZERO, volume: 0.01, cuts: [] },
    ...(burning ? { burning } : {}),
  });

  it('gives the piece furthest back its motor, pushing along its own line', () => {
    const specs = motorBurns([piece(3), piece(2.5), piece(2.4, true)], vec(1, 0, 0));

    expect(specs[0].thrust).toBeUndefined();
    expect(specs[1].thrust).toEqual({
      along: vec(0, 0, 1),
      acceleration: ROCKET.thrust,
      for: ROCKET.burn,
    });
    // A crumb behind it burns away: it has no motor.
    expect(specs[2].thrust).toBeUndefined();
  });

  it('leaves the pieces as they are when the cut left one to speak of', () => {
    const specs = [piece(3), piece(2.4, true)];

    expect(motorBurns(specs, vec(1, 0, 0))).toEqual(specs);
  });
});

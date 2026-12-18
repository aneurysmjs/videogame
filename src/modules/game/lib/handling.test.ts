import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { STEP } from '@/modules/game/lib/clock';
import { TEST_HANDLING } from '@/modules/game/lib/fixtures';
import {
  aimTurnAt,
  climb,
  coneOf,
  type Handling,
  movingShare,
  recover,
  spreadPixels,
  spreadShot,
  turnAim,
} from '@/modules/game/lib/handling';
import type { Vec3 } from '@/modules/game/lib/level';
import type { Shot } from '@/modules/game/lib/shooting';
import { dot, length, sub, unit } from '@/modules/game/lib/vec3';

/** Degrees between two directions. */
function degreesBetween(a: Vec3, b: Vec3): number {
  const cos = dot(unit(a) ?? a, unit(b) ?? b);

  return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
}

/** A shot from her muzzle at head height, 20 m ahead along −z. */
const AHEAD: Shot = { origin: { x: 0, y: 1.5, z: 0 }, target: { x: 0, y: 1.5, z: -20 } };

describe('climb', () => {
  it('turns her aim up by its vertical kick, aside by a roll of its horizontal, and grows the spread', () => {
    const once = climb(null, { tuning: TEST_HANDLING, roll: [1, 2] });

    expect(once?.up).toBe(TEST_HANDLING.vertical);
    expect(Math.abs(once?.right ?? Infinity)).toBeLessThanOrEqual(TEST_HANDLING.horizontal);
    expect(once?.bloom).toBe(TEST_HANDLING.bloom);

    const twice = climb(once, { tuning: TEST_HANDLING, roll: [1, 3] });
    expect(twice?.up).toBe(2 * TEST_HANDLING.vertical);
    expect(twice?.bloom).toBe(2 * TEST_HANDLING.bloom);
  });

  it('grows the spread no further than its most, and keeps more left from before a retune', () => {
    let handling: Handling | null = null;
    for (let shot = 0; shot < 20; shot++) {
      handling = climb(handling, { tuning: TEST_HANDLING, roll: [shot] });
    }

    expect(handling?.bloom).toBe(TEST_HANDLING.maxBloom);
    expect(climb(handling, { tuning: { ...TEST_HANDLING, maxBloom: 1 }, roll: [0] })?.bloom).toBe(
      TEST_HANDLING.maxBloom,
    );
  });

  it('rolls the same kick from the same numbers, and kicks either way', () => {
    const rights = Array.from(
      { length: 40 },
      (_, n) => climb(null, { tuning: TEST_HANDLING, roll: [7, n] })?.right ?? 0,
    );

    expect(climb(null, { tuning: TEST_HANDLING, roll: [7, 3] })?.right).toBe(rights[3]);
    expect(rights.some((right) => right < 0)).toBe(true);
    expect(rights.some((right) => right > 0)).toBe(true);
  });

  it('leaves a weapon that neither kicks nor spreads more settled', () => {
    const still = { ...TEST_HANDLING, vertical: 0, horizontal: 0, bloom: 0 };

    expect(climb(null, { tuning: still, roll: [1] })).toBeNull();
  });
});

describe('recover', () => {
  it('brings the aim straight back and the spread down by its recovery a second', () => {
    const thrown: Handling = { up: 3, right: 4, bloom: 2 };
    const back = recover(thrown, { tuning: TEST_HANDLING, dt: 0.1 });
    const step = TEST_HANDLING.recovery * 0.1;

    expect(Math.hypot(back?.up ?? 0, back?.right ?? 0)).toBeCloseTo(5 - step);
    // Straight back: the way it was thrown off.
    expect((back?.up ?? 0) / (back?.right ?? 1)).toBeCloseTo(3 / 4);
    expect(back?.bloom).toBeCloseTo(2 - step);
  });

  it('is settled once both are back, and the very same settled one stays so', () => {
    let handling: Handling | null = { up: 1, right: -0.5, bloom: 2 };
    let steps = 0;
    while (handling !== null && steps < 1000) {
      handling = recover(handling, { tuning: TEST_HANDLING, dt: STEP });
      steps += 1;
    }

    // The larger, 2° of spread at 10° a second: 0.2 s, 12 steps.
    expect(steps).toBe(12);
    expect(recover(null, { tuning: TEST_HANDLING, dt: STEP })).toBeNull();
  });
});

describe('coneOf and movingShare', () => {
  it('is the spread at rest, then wider with firing, going and being in the air', () => {
    const still = coneOf({ tuning: TEST_HANDLING, handling: null, moving: 0, airborne: false });
    const fired = coneOf({
      tuning: TEST_HANDLING,
      handling: { up: 0, right: 0, bloom: 1.5 },
      moving: 0,
      airborne: false,
    });
    const running = coneOf({ tuning: TEST_HANDLING, handling: null, moving: 1, airborne: false });
    const jumping = coneOf({ tuning: TEST_HANDLING, handling: null, moving: 0, airborne: true });

    expect(still).toBe(TEST_HANDLING.spread);
    expect(fired).toBe(TEST_HANDLING.spread + 1.5);
    expect(running).toBe(TEST_HANDLING.spread + TEST_HANDLING.moving);
    expect(jumping).toBe(TEST_HANDLING.spread + TEST_HANDLING.jumping);
  });

  it('counts her speed over the floor as a share of her full speed, up to all of it', () => {
    expect(movingShare({ x: 3, y: -20, z: 0 }, 6)).toBe(0.5);
    expect(movingShare({ x: 30, y: 0, z: 40 }, 6)).toBe(1);
    expect(movingShare({ x: 0, y: 8, z: 0 }, 6)).toBe(0);
    expect(movingShare({ x: 1, y: 0, z: 0 }, 0)).toBe(0);
  });
});

describe('turnAim', () => {
  const along = unit({ x: 0.3, y: -0.2, z: -1 }) as Vec3;

  it('turns a ray up by its pitch and right by its yaw, and none for no turn', () => {
    expect(turnAim(along, { up: 0, right: 0 })).toBe(along);

    const up = turnAim(along, { up: 2, right: 0 });
    expect(degreesBetween(along, up)).toBeCloseTo(2);
    expect(up.y).toBeGreaterThan(along.y);

    const right = turnAim({ x: 0, y: 0, z: -1 }, { up: 0, right: 3 });
    expect(degreesBetween({ x: 0, y: 0, z: -1 }, right)).toBeCloseTo(3);
    // Looking along −z, her right is +x.
    expect(right.x).toBeGreaterThan(0);
  });

  it('comes back as it went: aimed down by its pitch first, the turned ray is where she aimed', () => {
    const down = turnAim(along, { up: -1.5, right: 0 });
    const turned = turnAim(down, { up: 1.5, right: 0 });

    expect(turned.x).toBeCloseTo(along.x, 12);
    expect(turned.y).toBeCloseTo(along.y, 12);
    expect(turned.z).toBeCloseTo(along.z, 12);
  });

  it('is where the view drawn turned so looks: a camera turned up, then right, as `seen` is', () => {
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(1, 2.5, 4);
    camera.lookAt(new THREE.Vector3(1, 2.5, 4).add(new THREE.Vector3(along.x, along.y, along.z)));
    camera.updateMatrixWorld();
    const turn = { up: 4, right: -2.5 };

    camera.rotateX((turn.up * Math.PI) / 180);
    camera.rotateY((-turn.right * Math.PI) / 180);
    camera.updateMatrixWorld();
    const looks = camera.getWorldDirection(new THREE.Vector3());
    const turned = turnAim(along, turn);

    expect(turned.x).toBeCloseTo(looks.x, 6);
    expect(turned.y).toBeCloseTo(looks.y, 6);
    expect(turned.z).toBeCloseTo(looks.z, 6);
  });
});

describe('spreadShot', () => {
  it('leaves a shot with no cone where it was', () => {
    expect(spreadShot(AHEAD, { cone: 0, roll: [1] })).toBe(AHEAD);
  });

  it('sends each shot within its cone, as far as its target was, over the whole of it', () => {
    const offs = Array.from({ length: 400 }, (_, n) => {
      const sent = spreadShot(AHEAD, { cone: 2, roll: [3, n] });

      expect(sent.origin).toBe(AHEAD.origin);
      expect(length(sub(sent.target, sent.origin))).toBeCloseTo(20);
      return {
        off: degreesBetween(sub(AHEAD.target, AHEAD.origin), sub(sent.target, sent.origin)),
        sent,
      };
    });

    expect(Math.max(...offs.map(({ off }) => off))).toBeLessThanOrEqual(2 + 1e-9);
    // Evenly over the disc: about a quarter of them within half its angle, and some near its edge.
    const inner = offs.filter(({ off }) => off < 1).length / offs.length;
    expect(inner).toBeGreaterThan(0.18);
    expect(inner).toBeLessThan(0.32);
    expect(offs.some(({ off }) => off > 1.9)).toBe(true);
    // Every side of the line: above, below, left and right.
    expect(offs.some(({ sent }) => sent.target.y > 1.6)).toBe(true);
    expect(offs.some(({ sent }) => sent.target.y < 1.4)).toBe(true);
    expect(offs.some(({ sent }) => sent.target.x > 0.1)).toBe(true);
    expect(offs.some(({ sent }) => sent.target.x < -0.1)).toBe(true);
  });

  it('sends the same shot from the same roll, and another from another', () => {
    const first = spreadShot(AHEAD, { cone: 2, roll: [5, 9] });

    expect(spreadShot(AHEAD, { cone: 2, roll: [5, 9] })).toEqual(first);
    expect(spreadShot(AHEAD, { cone: 2, roll: [6, 9] })).not.toEqual(first);
  });
});

describe('aimTurnAt and spreadPixels', () => {
  it('draws the turn between two steps', () => {
    expect(aimTurnAt(null, { up: 2, right: -1 }, 0.25)).toEqual({ up: 0.5, right: -0.25 });
    expect(aimTurnAt({ up: 2, right: 2 }, null, 1)).toEqual({ up: 0, right: 0 });
  });

  it('opens the crosshair to the cone as the view shows it: half the view at half its field', () => {
    expect(spreadPixels({ cone: 30, fieldOfView: 60, height: 800 })).toBeCloseTo(400);
    expect(spreadPixels({ cone: 0.5, fieldOfView: 60, height: 800 })).toBeCloseTo(
      (400 * Math.tan((0.5 * Math.PI) / 180)) / Math.tan(Math.PI / 6),
    );
    expect(spreadPixels({ cone: 0, fieldOfView: 60, height: 800 })).toBe(0);
  });
});

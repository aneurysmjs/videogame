import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createChargeLaserView } from '@/modules/game/engine/chargeLaser';
import { TEST_CHARGE, TEST_CHARGED_RIFLE, TEST_GUN } from '@/modules/game/lib/fixtures';
import type { Vec3 } from '@/modules/game/lib/level';
import type { Charging } from '@/modules/game/lib/step/state';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const MUZZLE = vec(0, 1.3, 5);
const STEP = 1 / 60;

/** Her charged rifle `share` charged, its laser to `end` (on something: `striking`). */
const charging = (share: number, end = vec(0, 1, -5), striking = true): Charging => ({
  weapon: TEST_CHARGED_RIFLE.id,
  share,
  laser: { origin: vec(0.2, 1.3, 5.4), end, striking },
  locked: null,
});

/** A view of the warning laser in a scene of its own, and what it drew. */
function drawnIn() {
  const scene = new THREE.Scene();
  const view = createChargeLaserView(scene, { weapons: [TEST_GUN, TEST_CHARGED_RIFLE] });
  const group = scene.children[0] as THREE.Group;
  const [core, glow, line, spot] = group.children as [
    THREE.Mesh,
    THREE.Mesh,
    THREE.Line,
    THREE.Mesh,
  ];

  return { scene, view, group, core, glow, line, spot };
}

describe('createChargeLaserView', () => {
  it('is drawn only while a weapon with a laser charges and its laser has a line', () => {
    const { view, group } = drawnIn();

    view.sync({ charging: null, muzzle: MUZZLE, elapsed: STEP });
    expect(group.visible).toBe(false);

    view.sync({ charging: charging(0.3), muzzle: MUZZLE, elapsed: STEP });
    expect(group.visible).toBe(true);

    // The step it fires: whole, its laser off.
    view.sync({ charging: { ...charging(1), laser: null }, muzzle: MUZZLE, elapsed: STEP });
    expect(group.visible).toBe(false);

    // A weapon whose charge shows no laser.
    view.sync({
      charging: { ...charging(0.3), weapon: TEST_GUN.id },
      muzzle: MUZZLE,
      elapsed: STEP,
    });
    expect(group.visible).toBe(false);
  });

  it('runs from her muzzle where the weapon is drawn to where the step ends it, as thick as its file says', () => {
    const { view, core, glow, line } = drawnIn();

    view.sync({ charging: charging(0.5, vec(0, 1.3, -5)), muzzle: MUZZLE, elapsed: STEP });

    // From the muzzle drawn, not the step's: 10 m along −z.
    expect(core.position.z).toBeCloseTo(0);
    expect(core.scale.y).toBeCloseTo(10);
    expect(core.scale.x).toBeCloseTo(TEST_CHARGE.laser!.width);
    expect(glow.scale.x).toBeGreaterThan(core.scale.x);
    const along = new THREE.Vector3(0, 1, 0).applyQuaternion(core.quaternion);
    expect(along.z).toBeCloseTo(-1);
    // Its line a pixel wide, end to end.
    const ends = line.geometry.attributes.position.array;
    expect([...ends]).toEqual([0, 1.3, 5, 0, 1.3, -5].map((each) => Math.fround(each)));
  });

  it('is in its laser’s colour, and brighter as the charge fills', () => {
    const { view, core } = drawnIn();
    const material = core.material as THREE.MeshBasicMaterial;

    view.sync({ charging: charging(0.1), muzzle: MUZZLE, elapsed: 0 });
    const dim = material.opacity;
    expect(`#${material.color.getHexString()}`).toBe(TEST_CHARGE.laser!.color);

    view.sync({ charging: charging(0.9), muzzle: MUZZLE, elapsed: 0 });
    expect(material.opacity).toBeGreaterThan(dim);
  });

  it('marks where it lands on something, and nothing in thin air', () => {
    const { view, spot } = drawnIn();

    view.sync({ charging: charging(0.5), muzzle: MUZZLE, elapsed: STEP });
    expect(spot.visible).toBe(true);

    view.sync({ charging: charging(0.5, vec(0, 1, -40), false), muzzle: MUZZLE, elapsed: STEP });
    expect(spot.visible).toBe(false);
  });

  it('leaves nothing in the scene after dispose', () => {
    const { scene, view } = drawnIn();

    expect(scene.children.length).toBeGreaterThan(0);
    view.dispose();
    expect(scene.children).toHaveLength(0);
  });
});

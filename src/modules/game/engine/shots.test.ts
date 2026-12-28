import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createCrowd, type Crowd } from '@/modules/game/engine/crowd';
import {
  BAR_COPIES,
  barsOf,
  createShotView,
  flashesOf,
  IMPACT_COPIES,
} from '@/modules/game/engine/shots';
import { drawnCopies } from '@/modules/game/engine/testCopies';
import { TEST_GUN, TEST_LAUNCHER } from '@/modules/game/lib/fixtures';
import {
  EMPTY_FLIGHT,
  type Flight,
  type Impact,
  type Projectile,
  SHOOTING,
} from '@/modules/game/lib/shooting';

const camera = new THREE.PerspectiveCamera();
const STYLE = TEST_GUN.shot;

/** A shot 5 m down -z, flying on down it at 40 m/s. */
const SHOT: Projectile = {
  id: 1,
  position: { x: 0, y: 1.3, z: -5 },
  velocity: { x: 0, y: 0, z: -40 },
  age: 0,
};

/** Where a shot landed, as it lands. */
const IMPACT: Impact = { id: 7, position: { x: 2, y: 0.5, z: -9 }, age: 0 };

/** A flight of `projectiles` and `impacts`. */
const flight = (projectiles: Projectile[], impacts: Impact[] = []): Flight => ({
  ...EMPTY_FLIGHT,
  projectiles,
  impacts,
});

/** What a frame draws, once every view has added its own: the bars, and the flashes. */
function shown(crowd: Crowd) {
  crowd.show(camera);

  return { bars: drawnCopies(barsOf(crowd)), flashes: drawnCopies(flashesOf(crowd)) };
}

describe('createShotView', () => {
  it('draws a shot in flight as a bar of its weapon’s size and colour, pointed along its flight', () => {
    const crowd = createCrowd(new THREE.Scene());
    const view = createShotView(crowd, STYLE);

    view.sync(flight([SHOT]), 0);
    const [bar] = shown(crowd).bars;

    expect(bar.position.toArray()).toEqual([0, 1.3, -5].map((n) => expect.closeTo(n)));
    expect(bar.scale.toArray()).toEqual(
      [STYLE.width, STYLE.width, STYLE.length].map((n) => expect.closeTo(n)),
    );
    expect(bar.hex).toBe(STYLE.color);
    // Its long side lies along its flight: the bar's +z, down the world's -z.
    const along = new THREE.Vector3(0, 0, 1).applyQuaternion(bar.quaternion);
    expect(along.z).toBeCloseTo(-1);
  });

  it('draws it where a mesh of its own was placed, to the last number', () => {
    const crowd = createCrowd(new THREE.Scene());
    const view = createShotView(crowd, STYLE);
    const turned: Projectile = { ...SHOT, velocity: { x: 12, y: -3, z: -40 } };
    // The shot as it was drawn before: a mesh in a scene, placed and pointed (`lookAt`).
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    scene.add(mesh);
    mesh.scale.set(STYLE.width, STYLE.width, STYLE.length);
    mesh.position.set(0 + 12 * 0.01, 1.3 - 3 * 0.01, -5 - 40 * 0.01);
    mesh.lookAt(mesh.position.clone().add(new THREE.Vector3(12, -3, -40)));
    scene.updateMatrixWorld();

    view.sync(flight([turned]), 0.01);
    const [bar] = shown(crowd).bars;

    // As the card is given both: 32-bit numbers.
    expect([...bar.place.elements]).toEqual([...new Float32Array(mesh.matrixWorld.elements)]);
  });

  it('draws it further along its flight by the time since the last step', () => {
    const crowd = createCrowd(new THREE.Scene());
    const view = createShotView(crowd, STYLE);

    view.sync(flight([SHOT]), 0.01);

    expect(shown(crowd).bars[0].position.z).toBeCloseTo(-5.4);
  });

  it('draws an impact as a flash of its weapon’s colour that grows and fades over its life', () => {
    const crowd = createCrowd(new THREE.Scene());
    const view = createShotView(crowd, STYLE);
    const flashAt = (age: number) => {
      view.sync(flight([], [{ ...IMPACT, age }]), 0);

      return shown(crowd).flashes[0];
    };

    const fresh = flashAt(0);
    expect(fresh.position.toArray()).toEqual([2, 0.5, -9]);
    expect(fresh.hex).toBe(STYLE.impactColor);
    expect(fresh.opacity).toBe(1);
    expect(fresh.scale.x).toBeCloseTo(STYLE.impactSize * 0.4);

    const half = flashAt(SHOOTING.impactLifetime / 2);
    expect(half.opacity).toBeCloseTo(0.5);
    expect(half.scale.x).toBeCloseTo(STYLE.impactSize);
    expect(half.scale.y).toBeCloseTo(STYLE.impactSize);

    // At the end of its life it has faded to nothing: there is nothing of it to draw.
    expect(flashAt(SHOOTING.impactLifetime)).toBeUndefined();
  });

  it('holds nothing from frame to frame: a shot or an impact the state let go of is not drawn', () => {
    const crowd = createCrowd(new THREE.Scene());
    const view = createShotView(crowd, STYLE);

    view.sync(flight([SHOT, { ...SHOT, id: 2 }], [IMPACT]), 0);
    expect(shown(crowd)).toMatchObject({ bars: { length: 2 }, flashes: { length: 1 } });

    view.sync(flight([{ ...SHOT, id: 2 }]), 0);
    expect(shown(crowd)).toMatchObject({ bars: { length: 1 }, flashes: { length: 0 } });

    view.sync(flight([]), 0);
    expect(shown(crowd)).toEqual({ bars: [], flashes: [] });
  });

  it('draws every weapon’s shots in one mesh and every impact in another, each in its own look', () => {
    const scene = new THREE.Scene();
    const crowd = createCrowd(scene);
    const gun = createShotView(crowd, STYLE);
    const launcher = createShotView(crowd, TEST_LAUNCHER.shot);

    gun.sync(flight([SHOT], [IMPACT]), 0);
    launcher.sync(flight([{ ...SHOT, id: 2 }], [{ ...IMPACT, id: 8 }]), 0);
    const { bars, flashes } = shown(crowd);

    expect(bars.map(({ hex }) => hex)).toEqual([STYLE.color, TEST_LAUNCHER.shot.color]);
    expect(bars[1].scale.x).toBeCloseTo(TEST_LAUNCHER.shot.width);
    expect(flashes.map(({ hex }) => hex).sort()).toEqual(
      [STYLE.impactColor, TEST_LAUNCHER.shot.impactColor].sort(),
    );
    // Two meshes for the lot, whoever fired and with what.
    expect(scene.children[0].children).toHaveLength(2);
  });

  it('makes no material as an impact lands: every flash is drawn with the game’s one', () => {
    const scene = new THREE.Scene();
    const crowd = createCrowd(scene);
    const view = createShotView(crowd, STYLE);
    const materials = () => {
      const found = new Set<THREE.Material>();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          found.add(object.material);
        }
      });

      return found;
    };
    const before = materials();

    view.sync(flight([], [IMPACT, { ...IMPACT, id: 8 }, { ...IMPACT, id: 9 }]), 0);
    crowd.show(camera);

    expect(materials()).toEqual(before);
    expect(flashesOf(crowd).mesh.material).toMatchObject({ transparent: true, depthWrite: false });
  });

  it('draws no more than the game’s copies hold: the shots and impacts past them are left out', () => {
    const crowd = createCrowd(new THREE.Scene());
    const view = createShotView(crowd, STYLE);
    const many = (count: number) => Array.from({ length: count }, (_, id) => id);

    view.sync(
      flight(
        many(BAR_COPIES + 5).map((id) => ({ ...SHOT, id })),
        many(IMPACT_COPIES + 5).map((id) => ({ ...IMPACT, id })),
      ),
      0,
    );
    const { bars, flashes } = shown(crowd);

    expect(bars).toHaveLength(BAR_COPIES);
    expect(flashes).toHaveLength(IMPACT_COPIES);
  });

  it('leaves nothing of its own behind, and may be let go of twice', () => {
    const scene = new THREE.Scene();
    const crowd = createCrowd(scene);
    const view = createShotView(crowd, STYLE);

    view.sync(flight([SHOT], [IMPACT]), 0);
    crowd.show(camera);
    view.dispose();
    view.dispose();

    expect(shown(crowd)).toEqual({ bars: [], flashes: [] });
    crowd.dispose();
    expect(scene.children).toEqual([]);
  });
});

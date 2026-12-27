import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sliceSolid } from '@/modules/game/engine/fragments';
import { GLOW } from '@/modules/game/engine/glow';
import { beamStyleOf, createLaserBeam } from '@/modules/game/engine/laserBeam';
import { createLightPool } from '@/modules/game/engine/lightPool';
import { TEST_LASER } from '@/modules/game/lib/fixtures';
import type { Vec3 } from '@/modules/game/lib/level';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** The game's pool with one light, a beam's, in `scene`. */
const poolIn = (scene: THREE.Scene) =>
  createLightPool(scene, { size: 1, beams: 1, flames: 0, blasts: 0 });
const EYE = vec(0, 2, 8);

describe('beamStyleOf', () => {
  it("is drawn as its laser's shot says: its colour, its sparks, its width", () => {
    const { color, impactColor, width } = TEST_LASER.shot;

    expect(beamStyleOf(TEST_LASER.shot)).toEqual({ color, sparkColor: impactColor, width });
  });
});

describe('createLaserBeam', () => {
  it('shows the beam only while there is one, with a light of the game’s where it lands', () => {
    const scene = new THREE.Scene();
    const lights = poolIn(scene);
    const [light] = lights.lights();
    const beam = createLaserBeam(scene, { lights });
    const drawn = scene.children.find((child) => child instanceof THREE.Group) as THREE.Group;

    beam.sync(null, 1 / 60);
    lights.light(EYE);
    expect(drawn.visible).toBe(false);
    expect(light.intensity).toBe(0);

    beam.sync({ origin: vec(0, 1, 0), end: vec(0, 1, -6), striking: true }, 1 / 60);
    lights.light(EYE);
    expect(drawn.visible).toBe(true);
    expect(light.intensity).toBeGreaterThan(0);
    expect(light.position.z).toBeGreaterThan(-6);

    // Into thin air: a beam, but nothing lit.
    beam.sync({ origin: vec(0, 1, 0), end: vec(0, 1, -18), striking: false }, 1 / 60);
    lights.light(EYE);
    expect(drawn.visible).toBe(true);
    expect(light.intensity).toBe(0);

    beam.sync(null, 1 / 60);
    lights.light(EYE);
    expect(drawn.visible).toBe(false);
    expect(light.intensity).toBe(0);
  });

  it('throws no light with no pool: it has none of its own', () => {
    const scene = new THREE.Scene();
    const beam = createLaserBeam(scene);

    beam.sync({ origin: vec(0, 1, 0), end: vec(0, 1, -6), striking: true }, 1 / 60);
    expect(scene.getObjectsByProperty('isPointLight', true)).toEqual([]);
    beam.dispose();
  });

  it('lays the beam from its origin to its end', () => {
    const scene = new THREE.Scene();
    const beam = createLaserBeam(scene);
    const drawn = scene.children.find((child) => child instanceof THREE.Group) as THREE.Group;

    beam.sync({ origin: vec(1, 1, 0), end: vec(1, 1, -6), striking: false }, 1 / 60);

    const [core] = drawn.children;
    expect(core.position.z).toBeCloseTo(-3);
    expect(core.scale.y).toBeCloseTo(6);
    // The bar's own +y lies along the beam.
    const along = new THREE.Vector3(0, 1, 0).applyQuaternion(core.quaternion);
    expect(along.z).toBeCloseTo(-1);
  });

  it('is drawn past the screen’s white where a bloom spreads its light, and as it always was without', () => {
    /** The colours of everything the beam is drawn with, in the order it was made. */
    const colours = (scene: THREE.Scene) => {
      const found: THREE.Color[] = [];
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshBasicMaterial) {
          found.push(object.material.color);
        }
      });

      return found;
    };
    const plain = new THREE.Scene();
    const asEver = new THREE.Scene();
    const glowing = new THREE.Scene();
    const plainLights = poolIn(plain);
    const glowingLights = poolIn(glowing);
    const beams = [
      createLaserBeam(plain, { lights: plainLights }),
      createLaserBeam(asEver, { glows: false }),
      createLaserBeam(glowing, { glows: true, lights: glowingLights }),
    ];

    expect(colours(plain).length).toBeGreaterThan(3);
    expect(colours(asEver)).toEqual(colours(plain));
    for (const [index, colour] of colours(glowing).entries()) {
      const { r, g, b } = colours(plain)[index];

      expect(colour.r).toBeCloseTo(r * GLOW.beam);
      expect(colour.g).toBeCloseTo(g * GLOW.beam);
      expect(colour.b).toBeCloseTo(b * GLOW.beam);
    }
    // The light it throws on what it strikes is the world's: no brighter for the bloom.
    const struck = { origin: vec(0, 1, 0), end: vec(0, 1, -6), striking: true };
    for (const [beam, lights] of [
      [beams[0], plainLights],
      [beams[2], glowingLights],
    ] as const) {
      beam.sync(struck, 0);
      lights.light(EYE);
    }
    const [lit] = glowingLights.lights();
    expect(lit.intensity).toBeGreaterThan(0);
    expect(lit.color).toEqual(plainLights.lights()[0].color);
    expect(lit.intensity).toBe(plainLights.lights()[0].intensity);
    for (const beam of beams) {
      beam.dispose();
    }
  });

  it('leaves nothing in the scene after dispose', () => {
    const scene = new THREE.Scene();
    const beam = createLaserBeam(scene);

    expect(scene.children.length).toBeGreaterThan(0);
    beam.dispose();
    expect(scene.children).toHaveLength(0);
  });
});

describe('createLaserBeam, bursting along a cut (R5)', () => {
  /** `geometry` at (2, 1, -3) and turned, cut a little above its middle. */
  function cutAcross(geometry: THREE.BufferGeometry) {
    const root = new THREE.Group();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    root.add(mesh);
    root.position.set(2, 1, -3);
    root.rotation.y = 0.6;
    root.updateMatrixWorld(true);
    const sliced = sliceSolid(
      { root, parts: [{ mesh, surfaces: [mesh.material as THREE.Material] }] },
      { point: vec(0, 0.1, 0), normal: vec(0, 1, 0) },
    )!;

    return { root, sliced };
  }

  /** Where each instance of `mesh` is drawn. */
  function placesOf(mesh: THREE.InstancedMesh): THREE.Vector3[] {
    const matrix = new THREE.Matrix4();
    return Array.from({ length: mesh.count }, (_, at) => {
      mesh.getMatrixAt(at, matrix);
      return new THREE.Vector3().setFromMatrixPosition(matrix);
    });
  }

  it('throws sparks off the whole edge, and lays a line along it that soon goes out', () => {
    const scene = new THREE.Scene();
    const beam = createLaserBeam(scene);
    const [sparks, lines] = scene.children.filter(
      (child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh,
    );
    const { root, sliced } = cutAcross(new THREE.BoxGeometry(1, 1, 1));
    const toBox = root.matrixWorld.clone().invert();
    const points = sliced.outline.reduce((sum, ring) => sum + ring.length / 3, 0);

    beam.burst(sliced);
    beam.sync(null, 1e-4);

    // A spark off each point of the cut's outline, and a piece of the line on to the next.
    expect(points).toBeGreaterThanOrEqual(4);
    expect(sparks.count).toBe(points);
    expect(lines.count).toBe(points);
    const sides = new Set<string>();
    for (const place of placesOf(lines)) {
      // Each piece of the line on the cut's edge, where it is in the world.
      const inBox = place.clone().applyMatrix4(toBox);
      expect(inBox.y).toBeCloseTo(0.1, 6);
      expect(Math.max(Math.abs(inBox.x), Math.abs(inBox.z))).toBeCloseTo(0.5, 2);
      sides.add(
        Math.abs(inBox.x) > Math.abs(inBox.z) ? `x${Math.sign(inBox.x)}` : `z${Math.sign(inBox.z)}`,
      );
    }
    // All round it.
    expect(sides.size).toBe(4);

    beam.sync(null, 0.2);
    expect(lines.count).toBe(0);
    expect(sparks.count).toBeGreaterThan(0);
    beam.sync(null, 0.4);
    expect(sparks.count).toBe(0);
    beam.dispose();
  });

  it('throws no more than its most off a long edge, from every few of its points', () => {
    const scene = new THREE.Scene();
    const beam = createLaserBeam(scene);
    const [sparks, lines] = scene.children.filter(
      (child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh,
    );
    const { sliced } = cutAcross(new THREE.SphereGeometry(0.5, 160, 80));
    const points = sliced.outline.reduce((sum, ring) => sum + ring.length / 3, 0);

    beam.burst(sliced);
    beam.sync(null, 1e-4);

    expect(points).toBeGreaterThan(96);
    expect(sparks.count).toBeLessThanOrEqual(96);
    expect(sparks.count).toBeGreaterThan(48);
    expect(lines.count).toBe(sparks.count);
    beam.dispose();
  });
});

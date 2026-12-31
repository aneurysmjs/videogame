import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it, vi } from 'vitest';
import { type PropShape, propShape } from '@/modules/game/engine/props';
import { createMuzzleFlash, createWeapon } from '@/modules/game/engine/weapon';
import { shippedTestWeapon } from '@/modules/game/infra/testModel';
import { TEST_WIELDERS } from '@/modules/game/lib/fixtures';
import { WEAPON } from '@/modules/game/lib/weapon';

const WIELDERS = Object.keys(TEST_WIELDERS);
const HOLDS = Object.fromEntries(WIELDERS.map((who) => [who, TEST_WIELDERS[who].hold]));
const WEAPON_DESIGNS = Object.fromEntries(WIELDERS.map((who) => [who, TEST_WIELDERS[who].design]));
/** Those who carry a rifle, drawn as one: the launcher is a tube. */
const RIFLES = WIELDERS.filter((who) => (WEAPON_DESIGNS[who].form ?? 'rifle') === 'rifle');

describe('createWeapon', () => {
  it.each(RIFLES)('draws %s a weapon that ends at its muzzle, held end at the origin', (who) => {
    const { length } = HOLDS[who];
    const weapon = createWeapon(WEAPON_DESIGNS[who], length);
    const box = new THREE.Box3().setFromObject(weapon.group);

    // The barrel runs along +z, as long as the hold: the muzzle is where the shots leave from.
    expect(box.max.z).toBeCloseTo(length);
    expect(box.min.z).toBeLessThan(0.02);
    expect(box.min.z).toBeGreaterThan(-0.05);
    // Narrow, and about as far to one side as to the other.
    expect(box.max.x).toBeCloseTo(-box.min.x);
    expect(box.max.x).toBeLessThan(0.05);
    weapon.dispose();
  });

  it('has a place for each hand: a grip under it, and a handguard further along', () => {
    const { length } = HOLDS.player;
    const weapon = createWeapon(WEAPON_DESIGNS.player, length);

    expect(weapon.grip.y).toBeLessThan(0);
    expect(weapon.grip.z).toBeGreaterThan(0);
    expect(weapon.support.z).toBeGreaterThan(weapon.grip.z + 0.1);
    expect(weapon.support.z).toBeLessThan(length);
    for (const half of [
      weapon.gripWidth,
      weapon.gripDepth,
      weapon.supportWidth,
      weapon.supportHeight,
    ]) {
      expect(half).toBeGreaterThan(0.01);
      expect(half).toBeLessThan(0.05);
    }
    weapon.dispose();
  });

  it('is cut a closed part at a time, and drawn as one mesh that casts its shadow and can fade', () => {
    const weapon = createWeapon(WEAPON_DESIGNS.enemyType1, HOLDS.enemyType1.length);
    const [drawn] = weapon.drawn;
    const triangles = (geometry: THREE.BufferGeometry) => (geometry.getIndex()?.count ?? 0) / 3;

    expect(weapon.meshes.length).toBeGreaterThan(4);
    for (const mesh of weapon.meshes) {
      // Not drawn: the laser cuts it, a part at a time.
      expect(mesh.visible).toBe(false);
      expect(mesh.parent).toBe(weapon.group);
      // Closed: every edge is shared by two triangles, so the laser can cut it.
      expect(openEdges(mesh.geometry)).toBe(0);
    }
    // Drawn once, every part's triangles in it: the body's in its first slot, the glow's in the
    // second.
    expect(weapon.drawn).toHaveLength(1);
    expect(drawn.parent).toBe(weapon.group);
    expect(drawn.castShadow).toBe(true);
    expect([drawn.material].flat()).toEqual(weapon.materials);
    expect(drawn.geometry.groups.map(({ materialIndex }) => materialIndex)).toEqual([0, 1]);
    expect(triangles(drawn.geometry)).toBe(
      weapon.meshes.reduce((sum, { geometry }) => sum + triangles(geometry), 0),
    );
    for (const material of weapon.materials) {
      expect(material.transparent).toBe(true);
    }
    weapon.dispose();
  });

  it.each(WIELDERS)("draws %s's weapon in two draw calls, its body and its glow", (who) => {
    const weapon = createWeapon(WEAPON_DESIGNS[who], HOLDS[who].length);

    // As three counts them: a call for each slot of each mesh it draws. It was one a part.
    expect(drawCallsOf(weapon.group)).toBe(2);
    weapon.dispose();
  });

  it('glows in the colour of its shots, whatever light or flash is on its body', () => {
    const weapon = createWeapon(WEAPON_DESIGNS.player, HOLDS.player.length);
    const [body, accent] = weapon.materials;

    expect(body).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(accent).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(`#${(accent as THREE.MeshBasicMaterial).color.getHexString()}`).toBe(
      WEAPON_DESIGNS.player.accent,
    );
    weapon.dispose();
  });

  it('draws a launcher as a tube on the shoulder, low-poly, ending at its muzzle', () => {
    const { hold, design } = TEST_WIELDERS.launcher;
    const tube = createWeapon(design, hold.length);
    const rifle = createWeapon({ ...design, form: 'rifle' }, hold.length);
    const box = new THREE.Box3().setFromObject(tube.group);
    const triangles = tube.meshes.reduce(
      (sum, { geometry }) => sum + (geometry.getIndex()?.count ?? 0) / 3,
      0,
    );

    expect(box.max.z).toBeCloseTo(hold.length);
    // It sticks out behind the shoulder, and is as wide as a rocket.
    expect(box.min.z).toBeLessThan(-0.15);
    expect(box.max.x - box.min.x).toBeGreaterThan(0.2);
    expect(new THREE.Box3().setFromObject(rifle.group).max.x).toBeLessThan(0.1);
    expect(triangles).toBeLessThan(300);
    for (const mesh of tube.meshes) {
      expect(openEdges(mesh.geometry)).toBe(0);
    }
    // A grip under it, and the left hand under the tube further along.
    expect(tube.grip.y).toBeLessThan(-design.bulk * 0.065);
    expect(tube.grip.z).toBeCloseTo(design.grip);
    expect(tube.support.z).toBeCloseTo(design.support);
    expect(tube.supportHeight).toBeCloseTo(design.bulk * 0.065);
    tube.dispose();
    rifle.dispose();
  });

  it.each(WIELDERS)('has %s steady it short of the muzzle', (who) => {
    expect(WEAPON_DESIGNS[who].grip).toBeLessThan(WEAPON_DESIGNS[who].support);
    expect(WEAPON_DESIGNS[who].support).toBeLessThan(HOLDS[who].length);
  });
});

/** The test rifle as the game loads it: laid, shrunk, parsed and made a shape, a metre long. */
async function rifleShape(): Promise<PropShape> {
  const bytes = await shippedTestWeapon();
  const gltf = await new GLTFLoader().parseAsync(bytes.slice().buffer, '');

  return propShape(gltf.scene) as PropShape;
}

describe('createWeapon, a ball', () => {
  it('draws a grenade at the end of the hold, where it leaves the hand, both hands round it', () => {
    const { length } = HOLDS.player;
    const design = { ...WEAPON_DESIGNS.player, form: 'ball' as const, bulk: 1.4 };
    const weapon = createWeapon(design, length);
    const box = new THREE.Box3().setFromObject(weapon.group);
    const middle = box.getCenter(new THREE.Vector3());

    expect(middle.z).toBeCloseTo(length, 2);
    expect(box.max.x - box.min.x).toBeLessThan(0.2);
    expect(box.max.z - box.min.z).toBeLessThan(0.2);
    // One mesh of two materials, as any drawn weapon.
    expect(weapon.drawn).toHaveLength(1);
    expect(weapon.materials).toHaveLength(2);
    weapon.dispose();
  });
});

describe('createWeapon, from a model', () => {
  it('scales it for its far end to be the muzzle, in the middle of it, its held end at the origin', async () => {
    const length = 0.56;
    const weapon = createWeapon(WEAPON_DESIGNS.player, length, await rifleShape());
    weapon.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(weapon.group);
    // Round the points within 5 mm of its far end: the barrel's end.
    const end = new THREE.Box3();
    const point = new THREE.Vector3();
    for (const mesh of weapon.meshes) {
      const position = mesh.geometry.getAttribute('position');
      for (let index = 0; index < position.count; index++) {
        point.fromBufferAttribute(position, index).applyMatrix4(mesh.matrixWorld);
        if (point.z > length - 0.005) {
          end.expandByPoint(point);
        }
      }
    }

    expect(box.max.z).toBeCloseTo(length, 4);
    expect(box.min.z).toBeCloseTo(0, 4);
    expect((end.min.x + end.max.x) / 2).toBeCloseTo(0, 4);
    expect((end.min.y + end.max.y) / 2).toBeCloseTo(0, 4);
    weapon.dispose();
  });

  it('puts the hands where the model is at its grip and support, at the size it is drawn', async () => {
    // Drawn half its size: the grip that hangs 7 to 19 cm under the barrel hangs half as far.
    const design = { ...WEAPON_DESIGNS.player, grip: 0.15, support: 0.3 };
    const weapon = createWeapon(design, 0.5, await rifleShape());

    expect(weapon.grip.z).toBe(0.15);
    expect(weapon.grip.y).toBeCloseTo(-0.065, 3);
    expect(weapon.grip.x).toBeCloseTo(0, 3);
    expect(weapon.gripWidth).toBeCloseTo(0.01, 3);
    // Round the receiver where the barrel leaves it.
    expect(weapon.support.z).toBe(0.3);
    expect(weapon.support.y).toBeCloseTo(-0.0075, 3);
    expect(weapon.supportWidth).toBeCloseTo(0.015, 3);
    expect(weapon.supportHeight).toBeCloseTo(0.0275, 3);
    weapon.dispose();
  });

  it("draws the shape's geometry with copies of its materials that fade, and cuts keep its own", async () => {
    const shape = await rifleShape();
    const weapon = createWeapon(WEAPON_DESIGNS.enemyType1, 0.56, shape);
    const [part] = shape.parts;
    const original = part.material as THREE.Material;
    const geometryGone = vi.spyOn(part.geometry, 'dispose');
    const materialGone = vi.spyOn(original, 'dispose');

    expect(weapon.meshes).toHaveLength(shape.parts.length);
    const [mesh] = weapon.meshes;
    expect(mesh.geometry).toBe(part.geometry);
    expect(mesh.material).not.toBe(original);
    expect((mesh.material as THREE.Material).name).toBe(original.name);
    expect(mesh.castShadow).toBe(true);
    for (const material of weapon.materials) {
      expect(material.transparent).toBe(true);
    }
    // A cut piece outlives the weapon: it keeps the shape's material, opaque.
    expect(weapon.surfaces.get(mesh)).toBe(original);

    weapon.dispose();
    expect(geometryGone).not.toHaveBeenCalled();
    expect(materialGone).not.toHaveBeenCalled();
  });
});

/** Draw calls `object` takes, as three counts them: a call a slot of each mesh it draws. */
function drawCallsOf(object: THREE.Object3D): number {
  let calls = 0;
  object.traverseVisible((child) => {
    if (child instanceof THREE.Mesh) {
      calls += Array.isArray(child.material) ? child.geometry.groups.length : 1;
    }
  });

  return calls;
}

/** How many edges of `geometry` are not shared by exactly two triangles, by where they are. */
function openEdges(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const corners = index ? index.count : position.count;
  const key = (corner: number) => {
    const vertex = index ? index.getX(corner) : corner;
    // Rounded, and + 0 so that -0 reads as 0.
    return [position.getX(vertex), position.getY(vertex), position.getZ(vertex)]
      .map((value) => Math.round(value * 1e5) + 0)
      .join(',');
  };
  const edges = new Map<string, number>();

  for (let corner = 0; corner < corners; corner += 3) {
    const points = [key(corner), key(corner + 1), key(corner + 2)];
    for (let side = 0; side < 3; side++) {
      const edge = [points[side], points[(side + 1) % 3]].sort().join('|');
      edges.set(edge, (edges.get(edge) ?? 0) + 1);
    }
  }

  return [...edges.values()].filter((count) => count !== 2).length;
}

describe('createMuzzleFlash', () => {
  it('shows only for a moment after a shot', () => {
    const flash = createMuzzleFlash('#ffe066');
    flash.sync(1 / 60);
    expect(flash.object.visible).toBe(false);

    flash.fire();
    flash.sync(1 / 60);
    expect(flash.object.visible).toBe(true);

    // It swells, and is gone.
    const small = flash.object.scale.x;
    flash.sync(WEAPON.flash / 2);
    expect(flash.object.scale.x).toBeGreaterThan(small);
    flash.sync(WEAPON.flash);
    flash.sync(1 / 60);
    expect(flash.object.visible).toBe(false);
    flash.dispose();
  });

  it('flashes again at the next shot, turned round the barrel', () => {
    const flash = createMuzzleFlash('#ff5a3c', 0.2);
    flash.fire();
    flash.sync(1);
    flash.sync(1);
    expect(flash.object.visible).toBe(false);
    const turned = flash.object.quaternion.clone();

    flash.fire();
    flash.sync(1 / 60);
    expect(flash.object.visible).toBe(true);
    expect(flash.object.quaternion.angleTo(turned)).toBeGreaterThan(0.5);
    flash.dispose();
  });

  it('lights nothing: it is drawn over what is behind it, unlit', () => {
    const flash = createMuzzleFlash('#ffe066');
    const lights: THREE.Object3D[] = [];
    const meshes: THREE.Mesh[] = [];
    flash.object.traverse((object) => {
      (object instanceof THREE.Light ? lights : []).push(object);
      (object instanceof THREE.Mesh ? meshes : []).push(object as THREE.Mesh);
    });

    expect(lights).toHaveLength(0);
    expect(meshes.length).toBeGreaterThan(0);
    for (const mesh of meshes) {
      expect(mesh.material).toBeInstanceOf(THREE.MeshBasicMaterial);
      expect((mesh.material as THREE.Material).blending).toBe(THREE.AdditiveBlending);
    }
    flash.dispose();
  });
});

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createMuzzleFlash, createWeapon } from '@/modules/game/engine/weapon';
import { TEST_WIELDERS } from '@/modules/game/lib/fixtures';
import { WEAPON } from '@/modules/game/lib/weapon';

const WIELDERS = Object.keys(TEST_WIELDERS);
const HOLDS = Object.fromEntries(WIELDERS.map((who) => [who, TEST_WIELDERS[who].hold]));
const WEAPON_DESIGNS = Object.fromEntries(WIELDERS.map((who) => [who, TEST_WIELDERS[who].weapon]));

describe('createWeapon', () => {
  it.each(WIELDERS)('draws %s a weapon that ends at its muzzle, held end at the origin', (who) => {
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

  it('is made of closed parts that cast shadows and can fade with whoever holds it', () => {
    const weapon = createWeapon(WEAPON_DESIGNS.enemyType1, HOLDS.enemyType1.length);

    expect(weapon.meshes.length).toBeGreaterThan(4);
    for (const mesh of weapon.meshes) {
      expect(mesh.castShadow).toBe(true);
      expect(mesh.parent).toBe(weapon.group);
      // Closed: every edge is shared by two triangles, so the laser can cut it.
      expect(openEdges(mesh.geometry)).toBe(0);
    }
    for (const material of weapon.materials) {
      expect(material.transparent).toBe(true);
    }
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

  it.each(WIELDERS)('has %s steady it short of the muzzle', (who) => {
    expect(WEAPON_DESIGNS[who].grip).toBeLessThan(WEAPON_DESIGNS[who].support);
    expect(WEAPON_DESIGNS[who].support).toBeLessThan(HOLDS[who].length);
  });
});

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

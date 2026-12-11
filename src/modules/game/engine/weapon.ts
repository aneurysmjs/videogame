import * as THREE from 'three';
import type { Vec3 } from '@/modules/game/lib/level';
import { WEAPON, type Wielder } from '@/modules/game/lib/weapon';

/**
 * The weapons as they are drawn: a few boxes and a barrel, no model file. A weapon's own frame
 * has the end it is held by at the origin and its barrel along +z, as long as its holder's
 * `Hold.length` (`lib/weapon.ts`), so its muzzle is exactly where the rules have shots leave from.
 * Up is +y, and its left side +x.
 */

/** How one character's weapon looks, and where on it the hands go. */
export interface WeaponDesign {
  /** Its body, and the strip that glows on it: the colour of its shots. */
  body: string;
  accent: string;
  /** How thick it is: 1 is slim. */
  bulk: number;
  /** Where the right hand grips it and the left hand steadies it: metres from the held end. */
  grip: number;
  support: number;
}

/** Each character's weapon: the player's compact gun, type 1's heavier rifle, type 2's thin one. */
export const WEAPON_DESIGNS: Record<Wielder, WeaponDesign> = {
  player: { body: '#596070', accent: '#ffe066', bulk: 1.15, grip: 0.13, support: 0.28 },
  enemyType1: { body: '#4a4d57', accent: '#ff5a3c', bulk: 1.3, grip: 0.16, support: 0.36 },
  enemyType2: { body: '#5a5560', accent: '#ff4fd8', bulk: 0.9, grip: 0.16, support: 0.36 },
};

/** A drawn weapon, with the places on it that its holder needs. */
export interface WeaponView {
  /** Its held end at the origin, its barrel along +z. Put it where the hold has it. */
  group: THREE.Group;
  /** Its solid parts: closed meshes, for shadows and for the laser to cut. */
  meshes: THREE.Mesh[];
  /** What it is drawn with, made to fade (`transparent`) like the body that carries it. */
  materials: THREE.Material[];
  /** The middle of its grip (the right hand's) and of its handguard (the left's), in its frame. */
  grip: Vec3;
  support: Vec3;
  /**
   * Half the grip's width and depth (front to back), and half the handguard's width and height:
   * how far from their middles the hands that close round them are.
   */
  gripWidth: number;
  gripDepth: number;
  supportWidth: number;
  supportHeight: number;
  dispose(): void;
}

/** A box `size` (x, y, z) with its middle at `at`, tipped back by `tilt` radians about x. */
function box(size: [number, number, number], at: [number, number, number], tilt = 0) {
  const geometry = new THREE.BoxGeometry(...size);
  geometry.rotateX(tilt);
  geometry.translate(...at);

  return geometry;
}

/**
 * Draw a weapon `length` long, from the end it is held by to its muzzle: a stock, a receiver with
 * a sight that glows in the colour of its shots, a grip and a magazine under it, a handguard and
 * a barrel. Every part is a closed mesh of its own.
 */
export function createWeapon(design: WeaponDesign, length: number): WeaponView {
  const { bulk } = design;
  const wide = 0.046 * bulk;
  const tall = 0.075 * bulk;
  const receiverEnd = Math.min(length - 0.16, design.support - 0.04);
  const guardEnd = length - 0.07;
  const body = new THREE.MeshStandardMaterial({
    color: design.body,
    roughness: 0.45,
    metalness: 0.55,
    transparent: true,
  });
  // Unlit, so it reads as glowing; and it does not flash red or white with the body.
  const accent = new THREE.MeshBasicMaterial({ color: design.accent, transparent: true });

  const barrel = new THREE.CylinderGeometry(0.013 * bulk, 0.013 * bulk, length - receiverEnd, 10);
  barrel.rotateX(Math.PI / 2);
  barrel.translate(0, 0.01 * bulk, (length + receiverEnd) / 2);
  const tip = new THREE.CylinderGeometry(0.02 * bulk, 0.02 * bulk, 0.035, 10);
  tip.rotateX(Math.PI / 2);
  tip.translate(0, 0.01 * bulk, length - 0.0175);

  const solid: THREE.BufferGeometry[] = [
    // The stock, from the shoulder to the receiver.
    box([wide * 0.75, tall * 0.8, 0.1], [0, -0.012 * bulk, 0.04]),
    // The receiver.
    box([wide, tall, receiverEnd - 0.08], [0, 0, (receiverEnd + 0.08) / 2]),
    // The grip, raked back, and the magazine in front of it.
    box([wide * 0.75, 0.1 * bulk, 0.04], [0, -0.075 * bulk, design.grip - 0.012], 0.3),
    box([wide * 0.65, 0.1 * bulk, 0.05], [0, -0.08 * bulk, design.grip + 0.075], -0.12),
    // The handguard, round the barrel.
    box([wide * 0.9, tall * 0.7, guardEnd - receiverEnd], [0, 0.002, (guardEnd + receiverEnd) / 2]),
    barrel,
    tip,
  ];
  const glowing: THREE.BufferGeometry[] = [
    // The sight along the top.
    box([wide * 0.35, 0.012, receiverEnd - 0.14], [0, tall / 2 + 0.006, (receiverEnd + 0.14) / 2]),
  ];

  const group = new THREE.Group();
  const meshes = solid.map((geometry) => new THREE.Mesh(geometry, body));
  const lights = glowing.map((geometry) => new THREE.Mesh(geometry, accent));
  for (const mesh of [...meshes, ...lights]) {
    mesh.castShadow = true;
    group.add(mesh);
  }

  return {
    group,
    meshes: [...meshes, ...lights],
    materials: [body, accent],
    grip: { x: 0, y: -0.075 * bulk, z: design.grip },
    support: { x: 0, y: 0.002, z: design.support },
    gripWidth: (wide * 0.75) / 2,
    gripDepth: 0.02,
    supportWidth: (wide * 0.9) / 2,
    supportHeight: (tall * 0.7) / 2,

    dispose() {
      for (const geometry of [...solid, ...glowing]) {
        geometry.dispose();
      }
      body.dispose();
      accent.dispose();
    },
  };
}

/** The flash at a muzzle as a shot leaves it. */
export interface MuzzleFlash {
  /** Put it at the muzzle, its +z along the barrel. Hidden until a shot is fired. */
  object: THREE.Object3D;
  /** A shot has just left: flash. */
  fire(): void;
  /** Once a frame: the flash swells and is gone within `WEAPON.flash` seconds. */
  sync(frameTime: number): void;
  dispose(): void;
}

/**
 * A flash in `color`, `size` across at its widest: a bright core and a cone of fire along the
 * barrel. Unlit and added to what is behind it, and it lights nothing (a light that comes and
 * goes recompiles every material).
 */
export function createMuzzleFlash(color: string, size = 0.16): MuzzleFlash {
  const core = new THREE.OctahedronGeometry(size * 0.45);
  const fire = new THREE.ConeGeometry(size * 0.32, size * 1.6, 8);
  // The cone's tip away from the muzzle, its base on it.
  fire.rotateX(Math.PI / 2);
  fire.translate(0, 0, size * 0.8);
  const material = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const object = new THREE.Group();
  object.add(new THREE.Mesh(core, material), new THREE.Mesh(fire, material));
  object.visible = false;
  /** Seconds since the last shot. */
  let age = Number.POSITIVE_INFINITY;

  return {
    object,

    fire() {
      age = 0;
      // Each flash turned a little further round the barrel, so no two look the same.
      object.rotateZ(1.9);
    },

    sync(frameTime) {
      const through = age / WEAPON.flash;
      object.visible = through < 1;
      if (object.visible) {
        object.scale.setScalar(0.6 + through * 0.8);
      }
      age += frameTime;
    },

    dispose() {
      core.dispose();
      fire.dispose();
      material.dispose();
    },
  };
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { letFade } from '@/modules/game/engine/fade';
import { disposeShape, loadPropShape, type PropShape } from '@/modules/game/engine/props';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import type { Vec3 } from '@/modules/game/lib/level';
import { WEAPON, type WeaponDesign, type WeaponForm } from '@/modules/game/lib/weapon';
import { handPlaces } from '@/modules/game/lib/weaponModel';

/**
 * The weapons as they are drawn: a few boxes and a barrel, or a weapon's model (`assets/weapons/`,
 * laid in this frame when it was brought in, `infra/weaponModel.ts`). A weapon's own frame has
 * the end it is held by at the origin and its barrel along +z, as long as its holder's
 * `Hold.length` (`lib/weapon.ts`), so its muzzle is exactly where the rules have shots leave from.
 * Up is +y, and its left side +x.
 */

/** A drawn weapon, with the places on it that its holder needs. */
export interface WeaponView {
  /** Its held end at the origin, its barrel along +z. Put it where the hold has it. */
  group: THREE.Group;
  /**
   * Its solid parts: closed meshes, for the laser to cut. A drawn weapon's are hidden: it is drawn
   * as `drawn`.
   */
  meshes: THREE.Mesh[];
  /**
   * What of it is drawn, and casts its shadow: a drawn weapon's parts as one mesh, a slot a
   * material (two draw calls, where a mesh a part was eight a rifle); a model's meshes.
   */
  drawn: THREE.Mesh[];
  /** What it is drawn with, made to fade (`letFade`) like the body that carries it. */
  materials: THREE.Material[];
  /**
   * What the pieces of each of `meshes` cut off keep as their surface, where the weapon has one
   * that outlives it: a model's own material. None for a drawn weapon (its holder's view has
   * them).
   */
  surfaces: Map<THREE.Mesh, THREE.Material>;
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
 * Draw a weapon `length` long, from the end it is held by to its muzzle: its model (`shape`), or
 * without one its look's `form`, a rifle unless it says a tube (`tubeWeapon`), a ball
 * (`ballWeapon`) or a slab (`slabWeapon`). Every part is a closed mesh of its own.
 */
export function createWeapon(
  design: WeaponDesign,
  length: number,
  shape: PropShape | null = null,
): WeaponView {
  const view = shape
    ? modelWeapon(design, length, shape)
    : FORMS[design.form ?? 'rifle'](design, length);
  // It fades with the body that carries it: solid until then (`engine/fade.ts`).
  for (const mesh of view.drawn) {
    letFade(mesh);
  }

  return view;
}

/** The drawn weapon's two materials: its body, lit, and its accent, which glows. */
interface DrawnMaterials {
  body: THREE.MeshStandardMaterial;
  accent: THREE.MeshBasicMaterial;
}

function drawnMaterials(design: WeaponDesign): DrawnMaterials {
  return {
    body: new THREE.MeshStandardMaterial({
      color: design.body,
      roughness: 0.45,
      metalness: 0.55,
    }),
    // Unlit, so it reads as glowing; and it does not flash red or white with the body.
    accent: new THREE.MeshBasicMaterial({ color: design.accent }),
  };
}

/** Where the hands go on a drawn weapon, and how far from their middles they close. */
type HandHolds = Pick<
  WeaponView,
  'grip' | 'support' | 'gripWidth' | 'gripDepth' | 'supportWidth' | 'supportHeight'
>;

interface DrawnParts {
  /** Drawn in its body's colour, and in its accent's. */
  solid: THREE.BufferGeometry[];
  glowing: THREE.BufferGeometry[];
  materials: DrawnMaterials;
  hands: HandHolds;
}

/**
 * A drawn weapon of `parts`, drawn as one mesh: its body's parts in its first slot and its
 * accent's in the second, two draw calls however many parts it has. The laser cuts the parts
 * one at a time, hidden, as before: the slicer cannot close a cut through shells that overlap
 * (the barrel inside the handguard, the grip in the receiver), and a cut that does not close
 * leaves a hole in its face.
 */
function drawnWeapon({ solid, glowing, materials, hands }: DrawnParts): WeaponView {
  const { body, accent } = materials;
  const group = new THREE.Group();
  const meshes = [
    ...solid.map((geometry) => new THREE.Mesh(geometry, body)),
    ...glowing.map((geometry) => new THREE.Mesh(geometry, accent)),
  ];
  for (const mesh of meshes) {
    mesh.visible = false;
    group.add(mesh);
  }
  const slots = [solid, glowing].map((parts) => mergeGeometries(parts));
  const geometry = mergeGeometries(slots, true);
  for (const slot of slots) {
    slot.dispose();
  }
  const drawn = new THREE.Mesh(geometry, [body, accent]);
  drawn.castShadow = true;
  group.add(drawn);

  return {
    group,
    meshes,
    drawn: [drawn],
    materials: [body, accent],
    surfaces: new Map(),
    ...hands,

    dispose() {
      for (const part of [...solid, ...glowing, geometry]) {
        part.dispose();
      }
      body.dispose();
      accent.dispose();
    },
  };
}

/** A cylinder along +z, from `from` to `to`, its radius `back` at `from` and `front` at `to`. */
interface RoundParams {
  from: number;
  to: number;
  back: number;
  front?: number;
  /** How many sides: few, so it is low-poly. */
  sides?: number;
}

function round({ from, to, back, front = back, sides = 8 }: RoundParams) {
  // Made along +y, its top the front: turned so +y is +z.
  const geometry = new THREE.CylinderGeometry(front, back, to - from, sides);
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, 0, (from + to) / 2);

  return geometry;
}

/**
 * A launcher's tube on the shoulder, low-poly: the tube, wider at its muzzle and flared behind
 * the held end, where it sticks out past the shoulder; a grip under it; a sight on its left side
 * with a lens that glows, and a band near the muzzle in the colour of its shots; a post to aim
 * over. Its left hand steadies it under the tube.
 */
function tubeWeapon(design: WeaponDesign, length: number): WeaponView {
  const radius = 0.065 * design.bulk;
  const sight = { x: radius * 0.55, y: radius * 0.8 + 0.028, z: design.grip + 0.1 };
  const grip = { x: 0, y: -(radius + 0.045), z: design.grip };

  return drawnWeapon({
    materials: drawnMaterials(design),
    solid: [
      // The tube, from behind the shoulder to the muzzle.
      round({ from: -0.1, to: length, back: radius }),
      // The flare behind, and the wider ring of the muzzle.
      round({ from: -0.22, to: -0.08, back: radius * 1.3, front: radius }),
      round({ from: length - 0.07, to: length, back: radius * 1.15 }),
      // The grip, raked back.
      box([0.04, 0.11, 0.045], [grip.x, grip.y, grip.z], 0.3),
      // The sight's housing on the left, over the grip, and the post at the front.
      box([0.045, 0.055, 0.12], [sight.x, sight.y, sight.z]),
      box([0.012, 0.035, 0.012], [0, radius + 0.012, length - 0.12]),
    ],
    glowing: [
      // The sight's lens, where the eye is, and the band near the muzzle.
      box([0.032, 0.032, 0.006], [sight.x, sight.y, sight.z - 0.063]),
      round({ from: length - 0.2, to: length - 0.16, back: radius * 1.06 }),
    ],
    hands: {
      grip,
      support: { x: 0, y: 0, z: design.support },
      gripWidth: 0.02,
      gripDepth: 0.0225,
      supportWidth: radius,
      supportHeight: radius,
    },
  });
}

/**
 * A grenade held in both hands, low-poly: a ball at the end of the hold, where it is thrown from,
 * with a neck and a lever down its side, and a band round it that glows in its accent. One hand on
 * its side and the other under it.
 */
function ballWeapon(design: WeaponDesign, length: number): WeaponView {
  const radius = 0.05 * design.bulk;
  const ball = new THREE.SphereGeometry(radius, 12, 8);
  ball.translate(0, 0, length);
  const neck = new THREE.CylinderGeometry(radius * 0.35, radius * 0.42, radius * 0.6, 8);
  neck.translate(0, radius * 1.15, length);
  const band = new THREE.CylinderGeometry(radius * 1.04, radius * 1.04, radius * 0.16, 12);
  band.translate(0, 0, length);

  return drawnWeapon({
    materials: drawnMaterials(design),
    solid: [
      ball,
      neck,
      // The lever, from the neck down its left side.
      box([radius * 0.12, radius * 1.3, radius * 0.3], [radius * 1.08, radius * 0.75, length]),
    ],
    glowing: [band],
    hands: {
      grip: { x: 0, y: 0, z: design.grip },
      support: { x: 0, y: 0, z: design.support },
      gripWidth: radius,
      gripDepth: 0.02,
      supportWidth: radius,
      supportHeight: radius,
    },
  });
}

/**
 * A charge held in both hands, low-poly: a slab lying across them at the end of the hold, a band
 * round its middle, and a lamp on its top that glows in its accent.
 */
function slabWeapon(design: WeaponDesign, length: number): WeaponView {
  const [wide, tall, deep] = [0.18 * design.bulk, 0.05 * design.bulk, 0.12 * design.bulk];

  return drawnWeapon({
    materials: drawnMaterials(design),
    solid: [
      box([wide, tall, deep], [0, 0, length]),
      box([wide * 0.16, tall * 1.15, deep * 1.06], [0, 0, length]),
    ],
    glowing: [box([wide * 0.14, tall * 0.3, wide * 0.14], [wide * 0.3, tall * 0.62, length])],
    hands: {
      grip: { x: 0, y: 0, z: design.grip },
      support: { x: 0, y: 0, z: design.support },
      gripWidth: wide / 2,
      gripDepth: 0.02,
      supportWidth: wide / 2,
      supportHeight: tall / 2,
    },
  });
}

/**
 * A rifle: a stock, a receiver with a sight that glows in the colour of its shots, a grip and a
 * magazine under it, a handguard and a barrel.
 */
function rifleWeapon(design: WeaponDesign, length: number): WeaponView {
  const { bulk } = design;
  const wide = 0.046 * bulk;
  const tall = 0.075 * bulk;
  const receiverEnd = Math.min(length - 0.16, design.support - 0.04);
  const guardEnd = length - 0.07;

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

  return drawnWeapon({
    solid,
    glowing,
    materials: drawnMaterials(design),
    hands: {
      grip: { x: 0, y: -0.075 * bulk, z: design.grip },
      support: { x: 0, y: 0.002, z: design.support },
      gripWidth: (wide * 0.75) / 2,
      gripDepth: 0.02,
      supportWidth: (wide * 0.9) / 2,
      supportHeight: (tall * 0.7) / 2,
    },
  });
}

/**
 * A weapon's model, scaled for its muzzle to be `length` from its held end (the model's own
 * length is its box's far end: it was laid with its butt at 0). Its meshes share the shape's
 * geometries; its materials are its own copies, made to fade. The hands go where the model is at
 * the design's grip and support (`handPlaces`).
 */
function modelWeapon(design: WeaponDesign, length: number, shape: PropShape): WeaponView {
  const scale = length / shape.bounds.max.z;
  const model = new THREE.Group();
  model.scale.setScalar(scale);
  const group = new THREE.Group();
  group.add(model);
  const materials: THREE.Material[] = [];
  const surfaces = new Map<THREE.Mesh, THREE.Material>();

  const meshes = shape.parts.map(({ geometry, material }) => {
    const own = [material].flat().map((each) => {
      const copy = each.clone();
      materials.push(copy);
      return copy;
    });
    const mesh = new THREE.Mesh(geometry, Array.isArray(material) ? own : own[0]);
    mesh.castShadow = true;
    model.add(mesh);
    // shortcut: a part of several materials is cut as if all of it were its first; split such a
    // model into a mesh a material when one comes (Meshy's weapons have one).
    surfaces.set(mesh, [material].flat()[0]);
    return mesh;
  });
  const positions = Float32Array.from(
    shape.parts.flatMap(({ geometry }) => Array.from(geometry.getAttribute('position').array)),
  );

  return {
    group,
    meshes,
    drawn: meshes,
    materials,
    surfaces,
    ...handPlaces(positions, { grip: design.grip, support: design.support, scale }),

    dispose() {
      // Its geometries and textures are the shape's.
      for (const material of materials) {
        material.dispose();
      }
    },
  };
}

/** What draws each form a weapon with no model may have (`WEAPON_FORMS`). */
const FORMS: Record<WeaponForm, (design: WeaponDesign, length: number) => WeaponView> = {
  rifle: rifleWeapon,
  tube: tubeWeapon,
  ball: ballWeapon,
  slab: slabWeapon,
};

export interface CreateWeaponShapesParams {
  store: AssetStore;
  /** A model is in (its url): what carries that weapon can be armed again with it. */
  onLoad(url: string): void;
}

/** The weapons' models a view draws, each loaded once. */
export interface WeaponShapes {
  /** Load the model at `url`, the first time it is asked for. `null`: a weapon with none. */
  want(url: string | null): void;
  /**
   * The shape of the model at `url`, once it is in; `null` until then, for none, and when it
   * failed to load (its drawn look stands in).
   */
  shapeOf(url: string | null): PropShape | null;
  dispose(): void;
}

/**
 * Weapons' models from `store`, as shapes (`loadPropShape`, as a prop's): held in the store, and
 * their geometries, materials and textures kept, until `dispose()`. Dispose what is drawn with
 * them first.
 */
export function createWeaponShapes({ store, onLoad }: CreateWeaponShapesParams): WeaponShapes {
  const shapes = new Map<string, PropShape>();
  const asked = new Set<string>();
  let disposed = false;

  return {
    want(url) {
      if (url === null || asked.has(url) || disposed) {
        return;
      }
      asked.add(url);
      loadPropShape({ url, store }).then(
        (shape) => {
          if (disposed) {
            disposeShape(shape);
            return;
          }
          shapes.set(url, shape);
          onLoad(url);
        },
        (error: unknown) => {
          console.warn(
            `The weapon model (${url}) did not load; drawing the weapon from its look.`,
            error,
          );
        },
      );
    },

    shapeOf(url) {
      return url === null ? null : (shapes.get(url) ?? null);
    },

    dispose() {
      disposed = true;
      for (const shape of shapes.values()) {
        disposeShape(shape);
      }
      shapes.clear();
      for (const url of asked) {
        store.release(url);
      }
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

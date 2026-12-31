import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CopiesParams } from '@/modules/game/engine/copies';
import type { Crowd } from '@/modules/game/engine/crowd';
import { glowOf } from '@/modules/game/engine/glow';
import { asInterface } from '@/modules/game/engine/layers';
import type { WeaponDefinition } from '@/modules/game/lib/content';
import type { Enemy } from '@/modules/game/lib/enemies';
import type { Vec3 } from '@/modules/game/lib/level';
import {
  plantedBetween,
  type PlantedCharge,
  type PlantedCharges,
} from '@/modules/game/lib/planted';
import { type Targeting, targetingBetween } from '@/modules/game/lib/salvo';
import { sub, ZERO } from '@/modules/game/lib/vec3';

/**
 * The charges she plants (`lib/planted.ts`), as they are drawn: those planted, a slab and its lamp
 * each, and the spot of the one she is about to plant.
 */

/** The most charges drawn at once, by every view of a game: a cap is 8 at most. */
export const CHARGE_COPIES = 32;

const CHARGE = {
  /** How thick the slab is, of its width. */
  thick: 0.28,
  /** Its lamp, across and over the slab, of its width; and how far off its middle. */
  lamp: 0.16,
  lampTall: 0.1,
  aside: 0.28,
  /** Times a second its lamp comes on while it is placed, then while it arms. */
  blinks: { placing: 4, attached: 8 },
  /**
   * Metres from the middle of an enemy that a charge on it is drawn at, at most: it is stuck to the
   * box the rules hit, which is wider than the body drawn in it.
   */
  onBody: 0.2,
  /** How bright the lamp is between two blinks, of its colour. */
  dark: 0.12,
} as const;

/** A box one metre each way on the surface it is planted on, which is at z = 0, facing +z. */
function onSurface(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5);
}

function slabs(): CopiesParams {
  return {
    geometry: onSurface(),
    material: new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.05 }),
    capacity: CHARGE_COPIES,
    castShadow: true,
  };
}

/** Unlit, as a drone's eye is: it reads as a lamp whatever the light, and throws none. */
function lamps(): CopiesParams {
  return {
    geometry: onSurface(),
    material: new THREE.MeshBasicMaterial(),
    capacity: CHARGE_COPIES,
  };
}

const FORWARD = new THREE.Vector3(0, 0, 1);

export interface PlantedSyncParams {
  planted: PlantedCharges;
  /** The enemies as the last step left them. */
  enemies: readonly Enemy[];
  /** As the last step began: one on an enemy is drawn between the two, as the enemy is. */
  before: PlantedCharges;
  /** How far the frame is from `before` (0) to `planted` (1). */
  alpha: number;
  /** Time since the last step: the lamps blink on. */
  ahead: number;
}

export interface PlantedView {
  /** Draw every charge planted: its lamp blinking until it is armed, then steady. */
  sync(params: PlantedSyncParams): void;
  dispose(): void;
}

export interface PlantedViewParams {
  /** The weapons there are: a charge is drawn in its weapon's colours, as large as its `shot`. */
  weapons: readonly WeaponDefinition[];
  /** Whether what glows is drawn for a bloom to spread (`Drawer.glows`). */
  glows: boolean;
}

/** How one weapon's charges are drawn. */
interface ChargeLook {
  slab: THREE.Vector3;
  lamp: THREE.Vector3;
  body: THREE.Color;
  lit: THREE.Color;
  dark: THREE.Color;
}

function chargeLook({ look, shot: { width, length } }: WeaponDefinition, glow: number): ChargeLook {
  const lamp = width * CHARGE.lamp;

  return {
    slab: new THREE.Vector3(width, length, width * CHARGE.thick),
    lamp: new THREE.Vector3(lamp, lamp, width * (CHARGE.thick + CHARGE.lampTall)),
    body: new THREE.Color(look.body),
    lit: new THREE.Color(look.accent).multiplyScalar(glow),
    dark: new THREE.Color(look.accent).multiplyScalar(CHARGE.dark),
  };
}

/** How far in from its place `charge` is drawn, onto the body of the enemy it is on. */
function towardBody(
  { id, on }: PlantedCharge,
  flying: readonly PlantedCharge[],
  enemies: readonly Enemy[],
): Vec3 {
  const enemy = on.kind === 'enemy' && enemies.find((each) => each.id === on.enemy);
  // Where the step left it, as the enemy's place is.
  const settled = enemy && flying.find((each) => each.id === id);
  if (!enemy || !settled) {
    return ZERO;
  }
  const { x, z } = sub(enemy.position, settled.position);
  const out = Math.hypot(x, z);
  const share = out > CHARGE.onBody ? 1 - CHARGE.onBody / out : 0;

  return { x: x * share, y: 0, z: z * share };
}

/** The charges planted, each two copies of the game's shapes (`crowd`): its slab and its lamp. */
export function createPlantedView(
  crowd: Crowd,
  { weapons, glows }: PlantedViewParams,
): PlantedView {
  const looks = new Map(
    weapons
      .filter(({ plant }) => plant)
      .map((weapon) => [weapon.id, chargeLook(weapon, glowOf('eye', glows))]),
  );
  // Nothing in this game is planted: no shape is made for it.
  const drawn = looks.size > 0 && {
    slabs: crowd.copies('charges', slabs),
    lamps: crowd.copies('charge-lamps', lamps),
  };
  const place = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const facing = new THREE.Vector3();
  const aside = new THREE.Vector3();

  return {
    sync({ planted, before, enemies, alpha, ahead }) {
      if (!drawn || planted.flying.length === 0) {
        return;
      }
      for (const charge of plantedBetween({ now: planted.flying, before: before.flying, alpha })) {
        const look = looks.get(charge.weapon);
        if (look) {
          const { position, normal, phase, age } = charge;
          const inward = towardBody(charge, planted.flying, enemies);
          at.set(position.x + inward.x, position.y, position.z + inward.z);
          turn.setFromUnitVectors(FORWARD, facing.set(normal.x, normal.y, normal.z));
          drawn.slabs.add({ place: place.compose(at, turn, look.slab), color: look.body });

          const lit = phase === 'armed' || ((age + ahead) * CHARGE.blinks[phase]) % 1 < 0.5;
          at.add(aside.set(look.slab.x * CHARGE.aside, 0, 0).applyQuaternion(turn));
          drawn.lamps.add({
            place: place.compose(at, turn, look.lamp),
            color: lit ? look.lit : look.dark,
          });
        }
      }
    },

    // The copies are the game's.
    dispose: () => undefined,
  };
}

const SPOT = {
  /** Metres: the ring's outside, and across its band. */
  radius: 0.2,
  band: 0.035,
  /** Metres off the surface: on it, they would fight for the same pixels. */
  lift: 0.03,
  /** How solid the ring is, and what is inside it where she may plant. */
  solid: { ring: 0.95, inside: 0.45 },
  /** Its colours: she may plant there, or not. */
  may: '#22e06a',
  not: '#ff3b30',
} as const;

/** `shape` with `alpha` at every corner, in white: the mesh's colour tints it. */
function inWhite(shape: THREE.BufferGeometry, alpha: number): THREE.BufferGeometry {
  const { count } = shape.attributes.position;
  const colors = Array.from({ length: count }, () => [1, 1, 1, alpha]).flat();

  return shape.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
}

/** `parts` as one shape. */
function joined(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const whole = mergeGeometries(parts);
  for (const part of parts) {
    part.dispose();
  }

  return whole;
}

function ring(): THREE.BufferGeometry {
  return inWhite(new THREE.RingGeometry(SPOT.radius - SPOT.band, SPOT.radius, 32), SPOT.solid.ring);
}

export interface PlantSpotSyncParams {
  /** What she aims as the last step left it, and as it began. */
  targeting: Targeting | null;
  before: Targeting | null;
  alpha: number;
}

export interface PlantSpotView {
  /** Draw the spot she would plant a charge on: green where she may, red where she may not. */
  sync(params: PlantSpotSyncParams): void;
  /** Its mesh, for tests. */
  mesh: THREE.Mesh;
  dispose(): void;
}

/**
 * The spot of the charge she is about to plant: a ring lying on the surface, filled and green where
 * letting go would plant it, struck through and red where it would be refused, so the two differ in
 * more than colour.
 */
export function createPlantSpotView(scene: THREE.Scene): PlantSpotView {
  const inside = SPOT.radius - SPOT.band;
  const may = joined([ring(), inWhite(new THREE.CircleGeometry(inside, 32), SPOT.solid.inside)]);
  const not = joined([
    ring(),
    inWhite(new THREE.PlaneGeometry(inside * 2, SPOT.band).rotateZ(Math.PI / 4), SPOT.solid.ring),
  ]);
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(may, material);
  mesh.name = 'plant spot';
  mesh.renderOrder = 2;
  mesh.visible = false;
  scene.add(mesh);
  asInterface(scene, mesh);
  const facing = new THREE.Vector3();
  const put = ({ x, y, z }: Vec3, { x: nx, y: ny, z: nz }: Vec3) => {
    facing.set(nx, ny, nz);
    mesh.position.set(x, y, z).addScaledVector(facing, SPOT.lift);
    mesh.quaternion.setFromUnitVectors(FORWARD, facing);
  };

  return {
    mesh,

    sync({ targeting, before, alpha }) {
      const spot = targeting?.spot;
      mesh.visible = spot !== undefined;
      if (!targeting || !spot) {
        return;
      }
      // Between two spots of one surface; from one surface to another it jumps, as the crosshair does.
      const same =
        before?.spot !== undefined &&
        before.spot.normal.x === spot.normal.x &&
        before.spot.normal.y === spot.normal.y &&
        before.spot.normal.z === spot.normal.z;
      const { center } = targetingBetween(same ? before : null, targeting, alpha);
      put(center, spot.normal);
      mesh.geometry = spot.may ? may : not;
      material.color.set(spot.may ? SPOT.may : SPOT.not);
    },

    dispose() {
      scene.remove(mesh);
      may.dispose();
      not.dispose();
      material.dispose();
    },
  };
}

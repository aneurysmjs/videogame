import * as THREE from 'three';
import type { Sliceable } from '@/modules/game/engine/fragments';
import { firstHit, type RayReach } from '@/modules/game/engine/meshRay';
import type { BeamContact, CutTarget } from '@/modules/game/lib/laser';
import type { Vec3 } from '@/modules/game/lib/level';

/**
 * Where a ray meets the meshes on screen, for the rules: the laser's side of the `LaserPort`
 * (`meet`, `contact`), which its aim and its beam ask (`lib/laser.ts`, `lib/cuttables.ts`). It
 * meets the actual surfaces, not their boxes, so the beam lands and cuts where the player points.
 * Kept apart from drawing the beam (`engine/laserBeam.ts`, phase 7 of the owner's weapon spec):
 * the rules ask this and never what is drawn, and a test asks `createBoxLaserPort` instead, with
 * no WebGL.
 */

/** Something the beam can meet: a solid on screen, and what it is to the game. */
export interface BeamSolid {
  target: CutTarget;
  solid: Sliceable;
}

/** Where a ray first meets a solid's surface, in the world. */
export interface BeamHit {
  target: CutTarget;
  solid: Sliceable;
  distance: number;
  point: Vec3;
}

/** A ray (unit `direction`) to meet the solids along, between `near` and `far`. */
export interface BeamMeetParams {
  origin: Vec3;
  direction: Vec3;
  near: number;
  far: number;
  solids: readonly BeamSolid[];
}

/** Where rays meet the solids on screen. */
export interface BeamMeet {
  /**
   * Where a ray first meets the surface of one of `solids`, between `near` and `far` along it. The
   * solids must be in place (their world matrices current). `null` when it meets none.
   */
  meet(ray: BeamMeetParams): BeamHit | null;
}

/** A way to meet the solids on screen: one ray, kept, for every question. */
export function createBeamMeet(): BeamMeet {
  const reach: RayReach = { ray: new THREE.Ray(), near: 0, far: 0 };

  return {
    meet({ origin, direction, near, far, solids }) {
      if (solids.length === 0 || far <= near) {
        return null;
      }

      reach.ray.origin.set(origin.x, origin.y, origin.z);
      reach.ray.direction.set(direction.x, direction.y, direction.z);
      reach.near = near;
      reach.far = far;

      let nearest: BeamHit | null = null;

      for (const { target, solid } of solids) {
        if (solid.bounds && !reach.ray.intersectsBox(solid.bounds)) {
          continue;
        }

        solid.prepare?.();
        for (const { mesh } of solid.parts) {
          const hit = firstHit(mesh, reach);

          if (hit && (!nearest || hit.distance < nearest.distance)) {
            nearest = {
              target,
              solid,
              distance: hit.distance,
              point: { x: hit.point.x, y: hit.point.y, z: hit.point.z },
            };
          }
        }
      }

      return nearest;
    },
  };
}

/**
 * A hit as the weapon wants it: in the solid's own frame (where its root is and how it is turned,
 * the same frame `sliceSolid` cuts in), so a solid that moves under the beam is traced properly.
 */
export function contactOf(hit: BeamHit, direction: Vec3): BeamContact {
  const position = new THREE.Vector3();
  const orientation = new THREE.Quaternion();
  hit.solid.root.matrixWorld.decompose(position, orientation, new THREE.Vector3());
  const toFrame = orientation.invert();
  const point = new THREE.Vector3(hit.point.x, hit.point.y, hit.point.z)
    .sub(position)
    .applyQuaternion(toFrame);
  const along = new THREE.Vector3(direction.x, direction.y, direction.z).applyQuaternion(toFrame);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(toFrame);

  return {
    target: hit.target,
    point: { x: point.x, y: point.y, z: point.z },
    direction: { x: along.x, y: along.y, z: along.z },
    up: { x: up.x, y: up.y, z: up.z },
  };
}

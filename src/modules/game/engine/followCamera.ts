import * as THREE from 'three';
import { setCharacterOpacity } from '@/modules/game/engine/character';
import type { MouseLook } from '@/modules/game/engine/mouseLook';
import { type CameraSettings, catchUp } from '@/modules/game/lib/camera';
import {
  approachDistance,
  characterOpacity,
  clearDistance,
  clearShoulder,
} from '@/modules/game/lib/cameraCollision';
import type { Box } from '@/modules/game/lib/level';
import { orbitOffset } from '@/modules/game/lib/orbit';
import { sightPlace } from '@/modules/game/lib/scope';
import type { AimRay } from '@/modules/game/lib/step/input';

export interface CreateFollowCameraParams {
  /** How the camera is set up at the start: the content's (`content.camera.settings`). */
  lens: CameraSettings;
  /** The mouse that turns it and tilts it (its orbit), and that takes a new lens with it. */
  mouse: MouseLook;
  /** What it keeps in front of, and her shoulder short of: the level's blocks. */
  blocks: readonly Box[];
}

export interface PlaceCameraParams {
  /** The character it follows: where she stands, and faded as it comes up close. */
  character: THREE.Object3D;
  /** Real seconds since the last frame: following is smoothed over them. */
  frameTime: number;
  /** Cut to her at once (a respawn, the first frame) rather than glide there. */
  snap?: boolean;
}

/** How far she has brought a scope up to her eye, and over which side her weapon is held. */
export interface Sight {
  /** How far up the scope is (`lib/scope.ts`): 0 over her shoulder, 1 her eye at the scope. */
  share: number;
  /** Metres to her right the weapon in her hand is held: her eye at the scope is over it. */
  side: number;
}

/** No scope up: the camera over her shoulder. */
const NO_SIGHT: Sight = { share: 0, side: 0 };

/** The camera behind a character, over her right shoulder, turned by the mouse. */
export interface FollowCamera {
  /** The three.js camera: what the frame is drawn from, and what views that face it read. */
  camera: THREE.PerspectiveCamera;
  /** How it is set up now: the content's, until `setLens` gives another. */
  lens(): CameraSettings;
  /** How it is set up from now on (the workbench's Camera tab): the mouse takes it too. */
  setLens(lens: CameraSettings): void;
  /**
   * Follow `character` a frame on: the point it orbits caught up with her, over her shoulder short
   * of a block, at the orbit's distance or closer where a block is in the way; and her faded as
   * the camera comes up close.
   */
  place(params: PlaceCameraParams): void;
  /**
   * The ray from the camera through the middle of the view, where the crosshair is, beyond the
   * point it turns about (so never at her).
   */
  aimRay(): AimRay;
  /**
   * How far it is from the point it turns about now: the orbit's, or less with a block between,
   * and less again as a scope comes up to her eye (none at all there).
   */
  distance(): number;
  /**
   * Bring it toward her eye at a scope from the next `place` (`sightPlace`): in from behind her,
   * over the weapon in her hand, at her eye. `NO_SIGHT` until told.
   */
  setSight(sight: Sight): void;
}

/**
 * The camera that follows a character: what both engines look through, single-player's
 * (`createGame`) and the online match's. It holds where it is (the point it follows and the one
 * it turns about), how far it is from her and how far over her shoulder, and the lens; the mouse
 * holds the orbit. Only following is smoothed: turning with the mouse is immediate.
 */
export function createFollowCamera({
  lens: first,
  mouse,
  blocks,
}: CreateFollowCameraParams): FollowCamera {
  /** How the camera is set up: the content's, until the handle gives another (`setCamera`). */
  let lens: CameraSettings = first;
  const camera = new THREE.PerspectiveCamera(lens.fieldOfView, 1, 0.1, 200);

  /** The smoothed point the camera follows: the top of her head. */
  const focus = new THREE.Vector3();
  /** The point it orbits and looks at: `focus`, moved over her right shoulder. */
  const pivot = new THREE.Vector3();
  /** The camera's actual distance from `pivot`: the orbit's, or closer when a block is in the way. */
  let cameraDistance = mouse.orbit().distance;
  /** How far over her shoulder `pivot` actually is: the setting's, or less beside a block. */
  let shoulderDistance = lens.shoulder;
  /** How far a scope has come up to her eye, and over which side. */
  let sight = NO_SIGHT;
  /** How far it is drawn from `pivot`: `cameraDistance`, less as a scope comes up. */
  let drawnDistance = cameraDistance;
  const ahead = new THREE.Vector3();

  function aimRay(): AimRay {
    const direction = camera.getWorldDirection(ahead);
    const { x, y, z } = camera.position;

    return {
      origin: { x, y, z },
      direction: { x: direction.x, y: direction.y, z: direction.z },
      near: drawnDistance,
    };
  }

  function placeCamera({ character, frameTime, snap = false }: PlaceCameraParams) {
    const { x, y, z } = character.position;
    // Over her shoulder, or as far toward her eye at a scope as it has come.
    const at = sightPlace(sight.share, { lens, side: sight.side });
    // Only *following* is smoothed; turning with the mouse is immediate, or aiming feels like mud.
    const along = snap ? 1 : catchUp(at.trail, frameTime);
    const up = snap ? 1 : catchUp(at.trailUp, frameTime);
    focus.set(
      focus.x + (x - focus.x) * along,
      focus.y + (y + at.lookHeight - focus.y) * up,
      focus.z + (z - focus.z) * along,
    );

    const orbit = mouse.orbit();
    // Over her right shoulder (her right as the camera faces), short of a block beside her, so
    // the crosshair in the middle of the view is clear of her.
    const right = { x: Math.cos(orbit.yaw), y: 0, z: -Math.sin(orbit.yaw) };
    const side = clearShoulder({
      focus,
      direction: right,
      wanted: at.shoulder,
      boxes: blocks,
    });
    shoulderDistance = snap ? side : approachDistance(shoulderDistance, side, frameTime);
    pivot.set(focus.x + right.x * shoulderDistance, focus.y, focus.z + right.z * shoulderDistance);

    // A unit vector from the pivot toward the camera.
    const direction = orbitOffset({ ...orbit, distance: 1 });
    const clear = clearDistance({
      focus: pivot,
      direction,
      wanted: orbit.distance,
      boxes: blocks,
    });
    cameraDistance = snap ? clear : approachDistance(cameraDistance, clear, frameTime);
    // As a scope comes up it keeps less of that, to none at her eye: nearer is never in a block.
    drawnDistance = cameraDistance * at.keep;

    camera.position.set(
      pivot.x + direction.x * drawnDistance,
      pivot.y + direction.y * drawnDistance,
      pivot.z + direction.z * drawnDistance,
    );
    // Facing away from `direction`, as looking at the pivot does, and still at the pivot itself.
    camera.lookAt(
      camera.position.x - direction.x,
      camera.position.y - direction.y,
      camera.position.z - direction.z,
    );
    // She fades as it comes up close, and is gone at her eye.
    setCharacterOpacity(character, characterOpacity(drawnDistance));
  }

  return {
    camera,
    lens: () => lens,

    setLens(next) {
      lens = next;
      mouse.setCamera(next);
      camera.fov = next.fieldOfView;
      camera.updateProjectionMatrix();
    },

    place: placeCamera,
    aimRay,
    distance: () => drawnDistance,

    setSight(next) {
      sight = next;
    },
  };
}

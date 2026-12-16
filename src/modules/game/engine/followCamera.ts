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
import type { AimRay } from '@/modules/game/lib/game';
import type { Box } from '@/modules/game/lib/level';
import { orbitOffset } from '@/modules/game/lib/orbit';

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
  /** How far it is from the point it turns about now: the orbit's, or less with a block between. */
  distance(): number;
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
  const ahead = new THREE.Vector3();

  function aimRay(): AimRay {
    const direction = camera.getWorldDirection(ahead);
    const { x, y, z } = camera.position;

    return {
      origin: { x, y, z },
      direction: { x: direction.x, y: direction.y, z: direction.z },
      near: cameraDistance,
    };
  }

  function placeCamera({ character, frameTime, snap = false }: PlaceCameraParams) {
    const { x, y, z } = character.position;
    // Only *following* is smoothed; turning with the mouse is immediate, or aiming feels like mud.
    const along = snap ? 1 : catchUp(lens.trail, frameTime);
    const up = snap ? 1 : catchUp(lens.trailUp, frameTime);
    focus.set(
      focus.x + (x - focus.x) * along,
      focus.y + (y + lens.lookHeight - focus.y) * up,
      focus.z + (z - focus.z) * along,
    );

    const orbit = mouse.orbit();
    // Over her right shoulder (her right as the camera faces), short of a block beside her, so
    // the crosshair in the middle of the view is clear of her.
    const right = { x: Math.cos(orbit.yaw), y: 0, z: -Math.sin(orbit.yaw) };
    const side = clearShoulder({
      focus,
      direction: right,
      wanted: lens.shoulder,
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

    camera.position.set(
      pivot.x + direction.x * cameraDistance,
      pivot.y + direction.y * cameraDistance,
      pivot.z + direction.z * cameraDistance,
    );
    camera.lookAt(pivot);
    setCharacterOpacity(character, characterOpacity(cameraDistance));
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
    distance: () => cameraDistance,
  };
}

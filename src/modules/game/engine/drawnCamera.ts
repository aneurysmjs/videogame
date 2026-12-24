import * as THREE from 'three';
import { type AimTurn, aimTurnAt } from '@/modules/game/lib/handling';
import { type RecoilTuning, viewKickOf } from '@/modules/game/lib/recoil';
import {
  jolt,
  type JoltParams,
  settle,
  type Shake,
  shakeTurn,
  STILL,
} from '@/modules/game/lib/shake';

export interface TurnCameraParams {
  /** The camera the game aims through, placed this frame: copied, never turned. */
  camera: THREE.PerspectiveCamera;
  /** Real seconds since the last frame: the shake and the kick go by them, as the camera does. */
  real: number;
  /** How far the frame is between the last two steps: her aim's turn is drawn between them. */
  alpha: number;
  /** Degrees a shake turns the view at most (the camera's `shake`). */
  strength: number;
}

/**
 * What a frame is drawn from: the game's camera, turned by what only shows. The aim, the views and
 * the camera's own rules read the game's camera, never this one, so none of it moves the aim ray.
 */
export interface DrawnCamera {
  /** A blast went off (`lib/shake.ts`): the view is shaken as much as it is felt from `from`. */
  jolt(blast: JoltParams): void;
  /** Her shot kicks the view as its weapon's `recoil` says, from now. */
  kick(recoil: RecoilTuning): void;
  /**
   * A step ran: how far the weapon in her hand had turned her aim as it began (`aimTurnOf`), and
   * how far as it ended. The view is turned by it, between the two, so the middle of what is drawn
   * is where its next shot goes.
   */
  aimed(from: AimTurn | null, to: AimTurn | null): void;
  /**
   * The camera to draw this frame from: `camera`, turned by the shake, her last shot's kick and
   * how far her weapon's recoil has turned her aim (up, then right, as `turnAim` turns the shot's
   * ray).
   */
  turn(params: TurnCameraParams): THREE.PerspectiveCamera;
}

/**
 * The camera a game is drawn from, a frame at a time: the one it aims through, turned by the shake
 * of a blast (`lib/shake.ts`), the kick of her last shot (`lib/recoil.ts`) and the turn of her aim
 * (`lib/handling.ts`). All three are only seen. It holds how shaken the view is and how long ago
 * she fired, on real time; the rules of each are in `lib/`.
 */
export function createDrawnCamera(): DrawnCamera {
  const seen = new THREE.PerspectiveCamera();
  /** How shaken the view is, on real time. */
  let shake: Shake = STILL;
  /** How her last shot kicks the view (`null`: it does not), and real seconds since it. */
  let viewKick: RecoilTuning | null = null;
  let sinceKick = 0;
  /** How far her aim was turned as the last step began, and as it left it. */
  let turnFrom: AimTurn | null = null;
  let turnTo: AimTurn | null = null;

  return {
    jolt(blast) {
      shake = jolt(shake, blast);
    },

    kick(recoil) {
      viewKick = recoil;
      sinceKick = 0;
    },

    aimed(from, to) {
      turnFrom = from;
      turnTo = to;
    },

    turn({ camera, real, alpha, strength }) {
      shake = settle(shake, real);
      sinceKick += real;
      const shaken = shakeTurn(shake, strength);
      const aim = aimTurnAt(turnFrom, turnTo, alpha);
      seen.copy(camera, false);
      seen.rotateX(
        shaken.pitch + (viewKick ? viewKickOf(viewKick, sinceKick) : 0) + (aim.up * Math.PI) / 180,
      );
      seen.rotateY(shaken.yaw - (aim.right * Math.PI) / 180);
      seen.rotateZ(shaken.roll);
      seen.updateMatrixWorld();

      return seen;
    },
  };
}

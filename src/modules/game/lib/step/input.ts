import type { ControlIntent } from '@/modules/game/lib/controls';
import type { WeaponKey } from '@/modules/game/lib/inventory';
import type { Vec3 } from '@/modules/game/lib/level';
import type { Trigger } from '@/modules/game/lib/shooting';

/**
 * The ray from the camera through the crosshair: what the player aims at lies along it, past
 * `near` (where the camera is from her, so nothing between them is aimed at).
 */
export interface AimRay {
  origin: Vec3;
  /** A unit vector. */
  direction: Vec3;
  near: number;
}

/** What the player asks of one step. */
export interface GameInput {
  /** The keys: move, turn and jump (`readIntent`). */
  intent: ControlIntent;
  /** The camera's yaw, as the mouse has left it. */
  cameraYaw: number;
  /** The left button: the weapon in her hand, her laser's beam too. */
  trigger: Trigger;
  aim: AimRay;
  /** The weapon key pressed since the last step (1 to 4), if any: what she switches to. */
  pick?: WeaponKey | null;
  /**
   * Q was pressed since the last step: she switches to her other weapon (`otherKey`). A key in
   * `pick` comes first: the keyboard sends only the later of the two.
   */
  swap?: boolean;
  /** The reload key was pressed since the last step: the weapon in her hand reloads. */
  reload?: boolean;
  /** F was pressed since the last step: every armed charge of hers goes off, whatever she holds. */
  detonate?: boolean;
  /** The run key (Shift) is held: she runs at her run speed. Without it she walks. */
  run?: boolean;
}

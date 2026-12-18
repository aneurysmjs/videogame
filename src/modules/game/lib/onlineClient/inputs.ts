import type { ControlIntent } from '@/modules/game/lib/controls';
import type { Axis, PlayerInput } from '@/modules/game/lib/online/protocol';
import { wrapAngle } from '@/modules/game/lib/orbit';

/**
 * The inputs a page sends to the game server, one a step: what the keys ask for, the camera's yaw
 * and the heading toward what the crosshair is on, in the shape the server's reader takes. Every
 * axis is -1, 0 or 1, and every angle within half a turn either way (`wrapAngle`): the reader
 * refuses an angle past a whole turn, and closes the connection over it.
 */

/** What one step reads of the player: her keys, the camera, and what she points at. */
export interface StepControls {
  intent: ControlIntent;
  /** The camera's yaw as the step began, before the step's turn: the server applies the turn. */
  yaw: number;
  /** The heading toward what the crosshair is on, or `null` for none. */
  pointing: number | null;
  /** Sent still because a menu is open: counted in the page's report, never sent. */
  menu?: boolean;
}

/** An axis as the protocol has it: its sign, so a key held half way is still a whole step. */
export function axisOf(value: number): Axis {
  return value > 0 ? 1 : value < 0 ? -1 : 0;
}

/** An angle as sent: within half a turn either way, and 0 for one that is not a number. */
export function sentAngle(angle: number): number {
  return Number.isFinite(angle) ? wrapAngle(angle) : 0;
}

/** Step `seq`'s input, from what the step read. */
export function inputFor(seq: number, { intent, yaw, pointing }: StepControls): PlayerInput {
  return {
    seq,
    forward: axisOf(intent.forward),
    strafe: axisOf(intent.strafe),
    turn: axisOf(intent.turn),
    jump: intent.jump,
    yaw: sentAngle(yaw),
    pointing: pointing === null || !Number.isFinite(pointing) ? null : wrapAngle(pointing),
  };
}

/** Nothing pressed: what is read while the page is not playing (a menu, the tab hidden). */
export const NOTHING_PRESSED: ControlIntent = { forward: 0, strafe: 0, turn: 0, jump: false };

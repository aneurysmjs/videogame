import type { ControlIntent } from '@/modules/game/lib/controls';
import type { Vec3 } from '@/modules/game/lib/level';
import { type Axis, INPUT_BOUNDS, type PlayerInput } from '@/modules/game/lib/online/protocol';
import { wrapAngle } from '@/modules/game/lib/orbit';
import type { Trigger } from '@/modules/game/lib/shooting';
import type { AimRay, GameInput } from '@/modules/game/lib/step/input';

/**
 * The inputs a page sends to the game server, one a step: what single-player's step reads of the
 * player (`GameInput`), in the shape the server's reader takes. Every axis is -1, 0 or 1, every
 * angle within half a turn either way (`wrapAngle`), and the aim within its bounds: the reader
 * refuses one past them, and closes the connection over it.
 */

/** What one step reads of the player: her keys, the camera, her trigger and her aim. */
export interface StepControls extends Required<Omit<GameInput, 'cameraYaw' | 'aimReach'>> {
  /** The camera's yaw as the step began, before the step's turn: the server applies the turn. */
  yaw: number;
  /** The moment of the match drawn as she aimed (`seenMoment`), or `null` before any state. */
  seen: number | null;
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

/** A number within `least` and `most`, and 0 for one that is not a number. */
function within(value: number, least: number, most: number): number {
  return Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : 0;
}

/** Level with the ground, the way a camera looks as it is made: for an aim that points nowhere. */
const AHEAD: Vec3 = { x: 0, y: 0, z: -1 };

/** An aim as sent: where the camera is, the unit vector along its view, and how far past it. */
export function sentAim({ origin, direction, near }: AimRay): AimRay {
  const far = INPUT_BOUNDS.origin;
  const { x, y, z } = direction;
  const size = Math.hypot(x, y, z);
  const { least, most } = INPUT_BOUNDS.direction;

  return {
    origin: {
      x: within(origin.x, -far, far),
      y: within(origin.y, -far, far),
      z: within(origin.z, -far, far),
    },
    direction: size >= least && size <= most ? { x, y, z } : AHEAD,
    near: within(near, 0, INPUT_BOUNDS.near),
  };
}

/** Step `seq`'s input, from what the step read. */
export function inputFor(
  seq: number,
  { intent, yaw, run, trigger, aim, pick, swap, reload, detonate, seen }: StepControls,
): PlayerInput {
  const { held, pressed, released } = trigger;

  return {
    seq,
    forward: axisOf(intent.forward),
    strafe: axisOf(intent.strafe),
    turn: axisOf(intent.turn),
    jump: intent.jump,
    yaw: sentAngle(yaw),
    run,
    trigger: { held, pressed, released: released ?? false },
    aim: sentAim(aim),
    pick,
    swap,
    reload,
    detonate,
    seen,
  };
}

const UP: ControlIntent = { forward: 0, strafe: 0, turn: 0, jump: false };
const LET_GO: Trigger = { held: false, pressed: false, released: false };

/**
 * Nothing pressed: what is read while the page is not playing (a menu, the tab hidden). A trigger
 * she held is taken away, not let go of: a charge is called off, and sends nothing.
 */
export const NOTHING_PRESSED: Omit<StepControls, 'yaw' | 'aim' | 'seen'> = {
  intent: UP,
  run: false,
  trigger: LET_GO,
  pick: null,
  swap: false,
  reload: false,
  detonate: false,
};

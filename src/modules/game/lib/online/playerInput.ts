import type { PlayerInput } from '@/modules/game/lib/online/protocol';
import type { PlayerState } from '@/modules/game/lib/physics';
import type { Trigger } from '@/modules/game/lib/shooting';
import type { GameInput } from '@/modules/game/lib/step/input';
import { unit } from '@/modules/game/lib/vec3';

/**
 * What a player sent, as the step reads it. The server steps her by it, and her page predicts her
 * by the same (`lib/onlineClient/prediction.ts`): one reading of an input, for both.
 */

const DOWN_NOTHING: Required<Trigger> = Object.freeze({
  held: false,
  pressed: false,
  released: false,
});

/**
 * `input` as the step reads it. Its aim's direction is made a unit vector here and nowhere else:
 * the page sends one, a page that lies may not, and a longer one would reach further. Made one
 * twice, the last digit can change, so a page predicts from what it sent, as the server reads it.
 */
export function gameInputOf(input: PlayerInput): GameInput {
  const { forward, strafe, turn, jump, yaw, run, trigger, aim, pick, swap, reload, detonate } =
    input;

  return {
    intent: { forward, strafe, turn, jump },
    cameraYaw: yaw,
    trigger,
    aim: { ...aim, direction: unit(aim.direction) ?? { x: 0, y: 0, z: -1 } },
    pick,
    swap,
    reload,
    detonate,
    run,
  };
}

/**
 * What a player whose page is not there asks: nothing. Her aim is straight down at her own feet,
 * which turns her nowhere (`headingToward`). Stepped with it she still falls, her trigger is let go
 * of, and her weapons cool and reload.
 */
export function stillInput({ position }: PlayerState): GameInput {
  return {
    intent: { forward: 0, strafe: 0, turn: 0, jump: false },
    cameraYaw: 0,
    trigger: DOWN_NOTHING,
    aim: {
      origin: { ...position, y: position.y + 1 },
      direction: { x: 0, y: -1, z: 0 },
      near: 0,
    },
  };
}

/** `input` with every key up: where she looks stays, and nothing else. */
export function stillAs(input: PlayerInput): PlayerInput {
  return {
    ...input,
    forward: 0,
    strafe: 0,
    turn: 0,
    jump: false,
    run: false,
    trigger: DOWN_NOTHING,
    pick: null,
    swap: false,
    reload: false,
    detonate: false,
  };
}

/** What an input says once, on the step a key or the button went down or up: lost with it. */
export interface Presses extends Pick<
  PlayerInput,
  'jump' | 'pick' | 'swap' | 'reload' | 'detonate'
> {
  pressed: boolean;
  released: boolean;
}

/** What was pressed on `input`, or `null` for nothing. */
export function pressesOf(input: PlayerInput): Presses | null {
  const { jump, pick, swap, reload, detonate } = input;
  const { pressed, released } = input.trigger;
  const any = jump || pick !== null || swap || reload || detonate || pressed || released;

  return any ? { jump, pick, swap, reload, detonate, pressed, released } : null;
}

/**
 * `input` with what was pressed `before` it too. Of two weapon keys, or a key and Q, the later
 * counts, as at the keyboard.
 */
export function withPresses(input: PlayerInput, before: Presses | null): PlayerInput {
  if (!before) {
    return input;
  }
  const { pick, swap } = input.pick !== null || input.swap ? input : before;

  return {
    ...input,
    jump: input.jump || before.jump,
    trigger: {
      held: input.trigger.held,
      pressed: input.trigger.pressed || before.pressed,
      released: input.trigger.released || before.released,
    },
    pick,
    swap,
    reload: input.reload || before.reload,
    detonate: input.detonate || before.detonate,
  };
}

/** Whether `input` asks for anything: a move, a turn, a shot or a key. What an idle page never does. */
export function asksAnything(input: PlayerInput): boolean {
  return (
    input.forward !== 0 ||
    input.strafe !== 0 ||
    input.turn !== 0 ||
    input.trigger.held ||
    pressesOf(input) !== null
  );
}

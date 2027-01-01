import { describe, expect, it } from 'vitest';
import {
  type LeftShot,
  shotsSetRight,
  type StepShots,
} from '@/modules/game/lib/onlineClient/shotsLeft';

const DEGREE = Math.PI / 180;

/** A shot of the gun `from`, `degrees` off straight ahead. */
function shot(degrees = 0, from = 'rifle', hitAtOnce = true): LeftShot {
  const angle = degrees * DEGREE;

  return { from, hitAtOnce, toward: { x: Math.sin(angle) * 20, y: 0, z: Math.cos(angle) * 20 } };
}

const step = (seq: number, ...shots: LeftShot[]): StepShots => ({ seq, shots });
const nothing = { missed: 0, astray: 0 };

describe('shotsSetRight', () => {
  it('counts nothing where the server fired what was shown', () => {
    const shown = [step(1, shot()), step(2), step(3, shot(5))];

    expect(
      shotsSetRight({ shown, ack: 1, answered: [shot()], again: [step(2), step(3, shot(5))] }),
    ).toEqual(nothing);
  });

  it('counts one shown and never fired, and one fired and not shown, each weapon apart', () => {
    const shown = [step(1, shot()), step(2)];

    expect(shotsSetRight({ shown, ack: 1, answered: [], again: [step(2)] }).missed).toBe(1);
    expect(
      shotsSetRight({ shown, ack: 1, answered: [shot()], again: [step(2, shot())] }).missed,
    ).toBe(1);
    expect(
      shotsSetRight({ shown, ack: 1, answered: [shot(0, 'rockets')], again: [step(2)] }).missed,
    ).toBe(2);
  });

  it('does not count one that left an input sooner or later, whichever way it left', () => {
    const shown = [step(1), step(2, shot()), step(3)];

    expect(
      shotsSetRight({ shown, ack: 1, answered: [], again: [step(2), step(3, shot(8))] }),
    ).toEqual(nothing);
    expect(
      shotsSetRight({ shown, ack: 1, answered: [shot(8)], again: [step(2), step(3)] }),
    ).toEqual(nothing);
  });

  it('counts one that left more than 0.1° away, of the same input', () => {
    const shown = [step(1, shot()), step(2, shot())];
    const set = (used: number, again: number) =>
      shotsSetRight({ shown, ack: 1, answered: [shot(used)], again: [step(2, shot(again))] });

    expect(set(0.05, 0.05)).toEqual(nothing);
    expect(set(0.2, 0)).toEqual({ missed: 0, astray: 1 });
    expect(set(0.2, 0.2)).toEqual({ missed: 0, astray: 2 });
  });

  it('does not ask which way a rocket left of a state: it has flown a step already', () => {
    const rocket = (degrees: number) => shot(degrees, 'rockets', false);
    const shown = [step(1, rocket(0)), step(2, rocket(0))];

    expect(
      shotsSetRight({ shown, ack: 1, answered: [rocket(3)], again: [step(2, rocket(0))] }),
    ).toEqual(nothing);
    expect(
      shotsSetRight({ shown, ack: 1, answered: [rocket(0)], again: [step(2, rocket(3))] }).astray,
    ).toBe(1);
  });

  it('counts only what was stepped here: not the input a state lets in past the limit', () => {
    const shown = [step(1), step(2)];

    expect(
      shotsSetRight({ shown, ack: 1, answered: [], again: [step(2), step(3, shot())] }),
    ).toEqual(nothing);
    expect(shotsSetRight({ shown, ack: 3, answered: [shot()], again: [] })).toEqual(nothing);
    expect(shotsSetRight({ shown: [], ack: 1, answered: [shot()], again: [] })).toEqual(nothing);
  });
});

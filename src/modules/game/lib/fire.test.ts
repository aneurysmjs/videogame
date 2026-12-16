import { describe, expect, it } from 'vitest';
import { FIRE_MODES, fireSettingsOf, intervalOf, readTrigger } from '@/modules/game/lib/fire';

describe('readTrigger', () => {
  const held = { held: true, pressed: false };
  const pressed = { held: true, pressed: true };

  it('asks a single-shot weapon for a shot only on a press, never for one held', () => {
    expect(readTrigger('single', pressed)).toEqual({ held: false, pressed: true });
    expect(readTrigger('single', held)).toEqual({ held: false, pressed: false });
  });

  it('gives an automatic weapon the trigger as it is: held, it keeps asking', () => {
    expect(readTrigger('automatic', held)).toBe(held);
    expect(readTrigger('automatic', pressed)).toBe(pressed);
  });

  it('gives a charged weapon the trigger as it is, let go of included', () => {
    const released = { held: false, pressed: false, released: true };

    expect(readTrigger('charge', held)).toBe(held);
    expect(readTrigger('charge', released)).toBe(released);
  });

  it('keeps a let go of the button whatever the mode', () => {
    expect(readTrigger('single', { held: false, pressed: false, released: true })).toEqual({
      held: false,
      pressed: false,
      released: true,
    });
  });

  it('has a reading for every mode', () => {
    for (const mode of FIRE_MODES) {
      expect(readTrigger(mode, { held: false, pressed: false })).toEqual({
        held: false,
        pressed: false,
      });
    }
  });
});

describe('fireSettingsOf', () => {
  it('gives what the editor changes of a weapon’s firing: its rate, not its mode', () => {
    expect(fireSettingsOf({ mode: 'automatic', rate: 500 })).toEqual({ rate: 500 });
  });
});

describe('intervalOf', () => {
  it('leaves the fewer seconds between two shots the faster it fires', () => {
    expect(intervalOf({ rate: 600 })).toBeCloseTo(0.1);
    expect(intervalOf({ rate: 20 })).toBe(3);
    expect(intervalOf({ rate: 1200 })).toBeLessThan(intervalOf({ rate: 600 }));
  });

  it('gives the seconds the files said before they said a rate, to the last bit', () => {
    // The rifle's, her gun's, the grenade launcher's and the rocket launcher's waits as they were.
    expect([600, 500, 75, 20].map((rate) => intervalOf({ rate }))).toEqual([0.1, 0.12, 0.8, 3]);
  });
});

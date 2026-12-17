import { describe, expect, it } from 'vitest';
import {
  FIRE_MODES,
  type FireTuning,
  fireSettingsOf,
  intervalOf,
  pullTrigger,
} from '@/modules/game/lib/fire';

describe('pullTrigger', () => {
  const idle = { held: false, pressed: false };
  const held = { held: true, pressed: false };
  const pressed = { held: true, pressed: true };
  const single: FireTuning = { mode: 'single', rate: 20 };
  const automatic: FireTuning = { mode: 'automatic', rate: 500 };
  const burst: FireTuning = { mode: 'burst', rate: 600, burst: 3 };
  const charge: FireTuning = { mode: 'charge', rate: 75 };
  const continuous: FireTuning = { mode: 'continuous', rate: 1200 };

  it('asks a single-shot weapon for a shot only on a press, never for one held, and keeps none', () => {
    expect(pullTrigger({ fire: single, trigger: pressed, pending: 0 })).toEqual({
      wants: true,
      pending: 0,
    });
    expect(pullTrigger({ fire: single, trigger: held, pending: 0 })).toEqual({
      wants: false,
      pending: 0,
    });
  });

  it('asks an automatic weapon for shots while held, and keeps one press for when it can fire', () => {
    expect(pullTrigger({ fire: automatic, trigger: held, pending: 0 })).toEqual({
      wants: true,
      pending: 0,
    });
    // A press is kept, whether or not it is still held; two before it fires are one.
    expect(pullTrigger({ fire: automatic, trigger: pressed, pending: 0 })).toEqual({
      wants: true,
      pending: 1,
    });
    expect(
      pullTrigger({ fire: automatic, trigger: { held: false, pressed: true }, pending: 1 }),
    ).toEqual({ wants: true, pending: 1 });
    // Let go, the kept press still asks.
    expect(pullTrigger({ fire: automatic, trigger: idle, pending: 1 })).toEqual({
      wants: true,
      pending: 1,
    });
    expect(pullTrigger({ fire: automatic, trigger: idle, pending: 0 })).toEqual({
      wants: false,
      pending: 0,
    });
  });

  it('asks a burst weapon for its burst on a press, and for nothing more held', () => {
    expect(pullTrigger({ fire: burst, trigger: pressed, pending: 0 })).toEqual({
      wants: true,
      pending: 3,
    });
    expect(pullTrigger({ fire: burst, trigger: held, pending: 0 })).toEqual({
      wants: false,
      pending: 0,
    });
  });

  it('runs a burst on its way whatever the trigger does, a press during it lost', () => {
    expect(pullTrigger({ fire: burst, trigger: idle, pending: 2 })).toEqual({
      wants: true,
      pending: 2,
    });
    expect(pullTrigger({ fire: burst, trigger: pressed, pending: 1 })).toEqual({
      wants: true,
      pending: 1,
    });
  });

  it('asks a beam to be on while the trigger is held, and keeps nothing', () => {
    expect(pullTrigger({ fire: continuous, trigger: pressed, pending: 0 })).toEqual({
      wants: true,
      pending: 0,
    });
    expect(pullTrigger({ fire: continuous, trigger: held, pending: 0 })).toEqual({
      wants: true,
      pending: 0,
    });
    expect(pullTrigger({ fire: continuous, trigger: idle, pending: 0 })).toEqual({
      wants: false,
      pending: 0,
    });
  });

  it('asks a charged weapon for nothing: its salvo reads the trigger itself', () => {
    for (const trigger of [idle, held, pressed, { ...idle, released: true }]) {
      expect(pullTrigger({ fire: charge, trigger, pending: 0 })).toEqual({
        wants: false,
        pending: 0,
      });
    }
  });

  it('asks for nothing, and keeps nothing, of a trigger left alone, whatever the mode', () => {
    for (const mode of FIRE_MODES) {
      expect(
        pullTrigger({ fire: { mode, rate: 600, burst: 3 }, trigger: idle, pending: 0 }),
      ).toEqual({ wants: false, pending: 0 });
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

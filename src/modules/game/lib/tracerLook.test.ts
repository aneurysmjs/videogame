import { describe, expect, it } from 'vitest';
import { TEST_GUN } from '@/modules/game/lib/fixtures';
import { SHOOTING } from '@/modules/game/lib/shooting';
import { TRACER_LOOK, tracerStreak } from '@/modules/game/lib/tracerLook';

const least = TEST_GUN.shot.length;

describe('tracerStreak', () => {
  it('runs from the muzzle to the hit in its run, then goes into it', () => {
    const length = 30;
    const at = (age: number) => tracerStreak({ length, age, least });

    expect(at(0)).toBeNull();
    expect(at(TRACER_LOOK.run / 2)?.tail).toBeCloseTo(5);
    expect(at(TRACER_LOOK.run / 2)?.head).toBeCloseTo(15);
    expect(at(TRACER_LOOK.run)?.tail).toBeCloseTo(20);
    expect(at(TRACER_LOOK.run)?.head).toBeCloseTo(30);
    // Its tail catches its head up at the hit, and it is gone.
    expect(at(TRACER_LOOK.run * 1.2)?.head).toBe(30);
    expect(at(TRACER_LOOK.run * (1 + TRACER_LOOK.share) + 1e-6)).toBeNull();
  });

  it('is never drawn shorter than its weapon’s shot', () => {
    const streak = tracerStreak({ length: 1.5, age: TRACER_LOOK.run, least });

    expect(streak).not.toBeNull();
    expect(streak!.head - streak!.tail).toBeCloseTo(least);
  });

  it('has reached the hit, however far, before the step lets it go', () => {
    expect(TRACER_LOOK.run).toBeLessThan(SHOOTING.tracerLifetime);
    for (const length of [3, 10, 30, 90, 120]) {
      expect(tracerStreak({ length, age: TRACER_LOOK.run, least })?.head).toBeCloseTo(length);
    }
  });

  it('draws nothing of a shot that hit at the muzzle', () => {
    expect(tracerStreak({ length: 0, age: TRACER_LOOK.run / 2, least })).toBeNull();
  });
});

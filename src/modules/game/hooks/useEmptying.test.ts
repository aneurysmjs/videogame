import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useEmptying } from '@/modules/game/hooks/useEmptying';

describe('useEmptying', () => {
  it('says whether the value went down at its last change, and keeps saying so until the next', () => {
    const { result, rerender } = renderHook(({ value }) => useEmptying(value), {
      initialProps: { value: 0 },
    });

    expect(result.current).toBe(false);
    rerender({ value: 0.4 });
    expect(result.current).toBe(false);
    rerender({ value: 0 });
    expect(result.current).toBe(true);
    // Drawn again unchanged: still emptying, so an easing under way is not cut short.
    rerender({ value: 0 });
    expect(result.current).toBe(true);
    rerender({ value: 0.1 });
    expect(result.current).toBe(false);
  });
});

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDebouncedCallback } from '@/modules/game/hooks/useDebouncedCallback';

describe('useDebouncedCallback', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function setup(delay = 300) {
    const callback = vi.fn<(value: number) => void>();
    const hook = renderHook(() => useDebouncedCallback(callback, delay));
    return { callback, call: hook.result.current, unmount: hook.unmount };
  }

  it('calls once, with the last value, after calls stop for the delay', () => {
    const { callback, call } = setup();

    call(1);
    vi.advanceTimersByTime(200);
    call(2);
    vi.advanceTimersByTime(200);
    call(3);
    vi.advanceTimersByTime(299);
    expect(callback).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(callback).toHaveBeenCalledExactlyOnceWith(3);
  });

  it('makes a waiting call when the component unmounts, rather than dropping it', () => {
    const { callback, call, unmount } = setup();

    call(7);
    act(() => unmount());

    expect(callback).toHaveBeenCalledExactlyOnceWith(7);
    vi.advanceTimersByTime(1000);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('calls nothing on unmount when nothing is waiting', () => {
    const { callback, call, unmount } = setup();

    call(1);
    vi.advanceTimersByTime(300);
    act(() => unmount());

    expect(callback).toHaveBeenCalledTimes(1);
  });
});

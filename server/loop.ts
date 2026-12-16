import { ticksDue } from './rates';

/**
 * The one loop that ticks every room, 60 times a second, on a clock that only moves forward
 * (`performance.now()`), so an adjusted system clock changes nothing.
 *
 * Tick `n` is due at `start + n × step`. Each time the loop wakes it runs the ticks that are due,
 * then sleeps until the next one. When it has fallen behind (a slow moment on a shared CPU) it runs
 * up to `catchUp` ticks at once, and past that it drops the time it lost, so players see one hitch
 * and never a fast-forward. Every tick is told how late it ran.
 */

export interface TickLoopParams {
  /** A tick's length, in milliseconds. */
  step: number;
  /** The most ticks run at once to catch up: past that, the lost time is dropped. */
  catchUp: number;
  /** The monotonic time, in milliseconds. */
  now: () => number;
  /** One tick: `lateness` is how long after its time it ran, in milliseconds. */
  tick: (lateness: number) => void;
  /** The loop dropped `ticks` it could not catch up. */
  dropped: (ticks: number) => void;
}

export interface TickLoop {
  stop: () => void;
}

/** Start ticking now: the first tick is due one step from now. */
export function startTickLoop({ step, catchUp, now, tick, dropped }: TickLoopParams): TickLoop {
  let start = now();
  let done = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const wake = (): void => {
    timer = null;
    if (stopped) {
      return;
    }
    const woke = now();
    let due = ticksDue({ start, done, now: woke, step });
    if (due > catchUp) {
      // Drop what cannot be caught up: as if those ticks had run with nothing to do.
      start += (due - catchUp) * step;
      dropped(due - catchUp);
      due = catchUp;
    }
    for (let run = 0; run < due && !stopped; run++) {
      done += 1;
      tick(woke - (start + done * step));
    }
    if (!stopped) {
      timer = setTimeout(wake, Math.max(0, start + (done + 1) * step - now()));
    }
  };

  timer = setTimeout(wake, step);

  return {
    stop: () => {
      stopped = true;
      if (timer !== null) {
        clearTimeout(timer);
      }
    },
  };
}

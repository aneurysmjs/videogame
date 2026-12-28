import type { ViewTimes } from '@/modules/game/lib/stats';

/**
 * What each of a game's views takes of a frame, told apart: the player's, the enemies', the
 * drones', each effect's. For a benchmark told to time them (`CreateGameParams.timeViews`): no
 * game has one otherwise, since reading the clock twice a view is itself work.
 *
 * Whoever brings views up to date brackets each (`begin`, then `end` with the view's name); the
 * times of one name add up over a frame, every player's views of it together. The loop takes
 * them once a frame (`take`).
 */
export interface ViewMeter {
  /** A view is about to be brought up to date. */
  begin(): void;
  /** It has been: what it took since `begin` is added to `name`'s time this frame. */
  end(name: string): void;
  /** What each name took since the last time this was asked, in seconds; they start over. */
  take(): ViewTimes;
}

/** A meter on `now`, a clock in ms: the page's unless given. */
export function createViewMeter(now: () => number = () => performance.now()): ViewMeter {
  let began = 0;
  let times: Record<string, number> = {};

  return {
    begin() {
      began = now();
    },

    end(name) {
      times[name] = (times[name] ?? 0) + (now() - began) / 1000;
    },

    take() {
      const taken = times;
      times = {};

      return taken;
    },
  };
}

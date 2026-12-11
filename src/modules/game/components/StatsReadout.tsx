import { type FC, useSyncExternalStore } from 'react';
import type { Latest } from '@/lib/createLatest';
import { cn } from '@/lib/utils';
import type { GameStats } from '@/modules/game/lib/stats';

interface StatsReadoutProps {
  /** The game's latest report (`GameEvents.onStats`), `null` before the first. */
  stats: Latest<GameStats | null>;
  className?: string;
}

function milliseconds(seconds: number): string {
  return `${(seconds * 1000).toFixed(1)} ms`;
}

function thousands(count: number): string {
  return count >= 10_000 ? `${Math.round(count / 1000)}k` : String(count);
}

/**
 * What the game costs as it runs, for the admin: frame time over the last second (average and
 * worst), the loop's own work in it, steps per frame, and what the renderer holds. A new model's
 * cost shows the moment it is on screen. It reads the stats itself, so the page around it is not
 * drawn again twice a second; and it is no live region, which would read numbers out non-stop.
 */
export const StatsReadout: FC<StatsReadoutProps> = ({ stats, className }) => {
  const latest = useSyncExternalStore(stats.subscribe, stats.get, () => null);

  if (!latest) {
    return null;
  }

  const { frames } = latest;
  const rows: [string, string][] = [
    ['Frame', `${milliseconds(frames.interval.average)} (${Math.round(frames.rate)} fps)`],
    ['Worst frame', milliseconds(frames.interval.worst)],
    ['Work', `${milliseconds(frames.work.average)}, worst ${milliseconds(frames.work.worst)}`],
    ['Steps a frame', frames.stepsPerFrame.toFixed(2)],
    ['Draw calls', String(latest.drawCalls)],
    ['Triangles', thousands(latest.triangles)],
    ['Geometries', String(latest.geometries)],
    ['Textures', String(latest.textures)],
    ['Pieces', String(latest.pieces)],
    ['Models', `${(latest.modelBytes / 1_000_000).toFixed(1)} MB`],
  ];

  return (
    <section
      aria-label="Performance"
      className={cn(
        'pointer-events-none rounded-lg bg-background/85 px-3 py-2 text-xs text-foreground shadow-md backdrop-blur',
        className,
      )}
    >
      <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
};

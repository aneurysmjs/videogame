import { type FC, useSyncExternalStore } from 'react';
import type { Latest } from '@/lib/createLatest';
import { cn } from '@/lib/utils';
import { isLightingAsAsked, QUALITIES, type Quality } from '@/modules/game/lib/quality';
import { DEFAULT_RENDERER, fellBack, type RendererChoice } from '@/modules/game/lib/renderer';
import type { GameStats } from '@/modules/game/lib/stats';
import {
  type StudioMessageKey,
  useStudioTranslation,
} from '@/modules/studio/hooks/useStudioTranslation';
import { QUALITY_KEYS } from '@/modules/studio/lib/qualityText';

interface StatsReadoutProps {
  /** The game's latest report (`GameEvents.onStats`), `null` before the first. */
  stats: Latest<GameStats | null>;
  /**
   * The renderer asked for (`lib/renderer.ts`): today's unless given. What draws is said not to
   * be it where it is not (WebGPU asked for in a browser without one, any choice on a phone).
   */
  renderer?: RendererChoice;
  /**
   * What the game was asked to be drawn with (`lib/quality.ts`): the medium tier unless given.
   * A tier's pipeline is said not to run where it does not (three.js's new renderer has none).
   */
  quality?: Quality;
  className?: string;
}

/** Seconds as milliseconds, the number only: its unit is the language's. */
function milliseconds(seconds: number): string {
  return (seconds * 1000).toFixed(1);
}

function thousands(count: number): string {
  return count >= 10_000 ? `${Math.round(count / 1000)}k` : String(count);
}

/**
 * What the game costs as it runs, for the admin: what draws it (three.js's renderer and the
 * browser's API it draws through), its tier with its render scale and the pipeline's passes a
 * frame goes through, the sun's shadow map, the lights thrown at once and the grid of light
 * probes (said to be those a game always had where the renderer keeps them), frame time over the
 * last second (average and worst), the loop's own work in it and its three parts (the rules, the
 * views, the renderer), the GPU's own time where the browser times it, steps per frame, what the
 * renderer holds (the draw calls, those of them into the shadow map, and what was drawn as copies
 * of one shape: drones, shots, impacts, the same on either renderer), and the
 * laser's work (the triangles its pieces hold, its last cut, the rays of its costliest step). A new
 * model's cost shows the moment it is on screen. It reads the stats itself, so the page around it is not
 * drawn again twice a second; and it is no live region, which would read numbers out non-stop.
 */
export const StatsReadout: FC<StatsReadoutProps> = ({
  stats,
  renderer = DEFAULT_RENDERER,
  quality = QUALITIES.medium,
  className,
}) => {
  const { t } = useStudioTranslation();
  const latest = useSyncExternalStore(stats.subscribe, stats.get, () => null);

  if (!latest) {
    return null;
  }

  const { frames, drawnBy, passes, lighting } = latest;
  /** Said where the renderer that draws keeps the shadows and lights a game always had. */
  const kept = isLightingAsAsked(quality, lighting) ? '' : ` ${t('game.stats.lighting_kept')}`;
  /** A time already in milliseconds, with its unit. */
  const ms = (value: string) => t('game.stats.milliseconds', { value });
  const rows: [StudioMessageKey, string][] = [
    [
      'game.stats.renderer',
      // Until three.js's new renderer has started, nothing says what it draws through.
      drawnBy
        ? t(fellBack(renderer, drawnBy) ? 'renderer.fell_back' : 'renderer.drawn_by', {
            ...drawnBy,
          })
        : t('game.stats.renderer_starting'),
    ],
    [
      'game.stats.quality',
      t('game.stats.quality_value', {
        tier: t(QUALITY_KEYS[quality.tier].label),
        scale: quality.renderScale,
      }),
    ],
    [
      'game.stats.passes',
      passes
        ? passes.join(' · ')
        : // Asked for and not run: the renderer that draws has no pipeline.
          t(quality.passes ? 'game.stats.passes_unsupported' : 'common.none'),
    ],
    [
      'game.stats.shadows',
      lighting.sun
        ? t(lighting.sun.fitted ? 'game.stats.shadows_fitted' : 'game.stats.shadows_as_ever', {
            size: lighting.sun.mapSize,
          }) + kept
        : t('common.none'),
    ],
    ['game.stats.lights', t('game.stats.lights_value', { ...lighting.lights }) + kept],
    [
      'game.stats.probes',
      lighting.probes
        ? t('game.stats.probes_value', { ...lighting.probes })
        : t('common.none') + (quality.probes ? kept : ''),
    ],
    [
      'game.stats.frame',
      t('game.stats.frame_value', {
        time: ms(milliseconds(frames.interval.average)),
        fps: Math.round(frames.rate),
      }),
    ],
    ['game.stats.worst_frame', ms(milliseconds(frames.interval.worst))],
    [
      'game.stats.work',
      t('game.stats.work_value', {
        average: ms(milliseconds(frames.work.average)),
        worst: ms(milliseconds(frames.work.worst)),
      }),
    ],
    [
      'game.stats.parts',
      ms(
        [frames.parts.rules, frames.parts.views, frames.parts.submit].map(milliseconds).join(' · '),
      ),
    ],
    [
      'game.stats.gpu',
      frames.gpu
        ? t('game.stats.work_value', {
            average: ms(milliseconds(frames.gpu.average)),
            worst: ms(milliseconds(frames.gpu.worst)),
          })
        : t('game.stats.gpu_none'),
    ],
    ['game.stats.steps', frames.stepsPerFrame.toFixed(2)],
    ['game.stats.draw_calls', String(latest.drawCalls)],
    ['game.stats.shadow_draws', String(latest.shadowDraws)],
    ['game.stats.copies', String(latest.copies)],
    ['game.stats.triangles', thousands(latest.triangles)],
    ['game.stats.geometries', String(latest.geometries)],
    ['game.stats.textures', String(latest.textures)],
    ['game.stats.pieces', String(latest.pieces)],
    ['game.stats.piece_triangles', thousands(latest.pieceTriangles)],
    [
      'game.stats.last_cut',
      latest.lastCut === null ? t('common.none') : ms(milliseconds(latest.lastCut)),
    ],
    [
      'game.stats.rays',
      t('game.stats.rays_value', {
        count: latest.rays.count,
        time: ms(milliseconds(latest.rays.time)),
      }),
    ],
    [
      'game.stats.models',
      t('game.stats.megabytes', { value: (latest.modelBytes / 1_000_000).toFixed(1) }),
    ],
  ];

  return (
    <section
      aria-label={t('game.stats.label')}
      className={cn(
        'pointer-events-none rounded-lg bg-background/85 px-3 py-2 text-xs text-foreground shadow-md backdrop-blur',
        className,
      )}
    >
      <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{t(label)}</dt>
            <dd className="text-right font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
};

import type { FC } from 'react';
import { useTranslation } from 'react-i18next';
import { useLatest } from '@/hooks/useLatest';
import type { Latest } from '@/lib/createLatest';
import { cn } from '@/lib/utils';
import type { InterceptorKind } from '@/modules/game/lib/drones';
import type { SquadAmmo } from '@/modules/game/lib/hud';

interface InterceptorAmmoProps {
  /**
   * What her drones' interceptors have left, by kind, as the game reports it
   * (`GameEvents.onInterceptors`).
   */
  ammo: Latest<SquadAmmo>;
  className?: string;
}

/** A kind of interceptor's row: what it stops, as a locale key. */
interface AmmoRow {
  kind: InterceptorKind;
  label: 'game.hud.intercept_bullets' | 'game.hud.intercept_projectiles';
}

/** The rows, in the order they are shown: a kind none of her drones has shows none. */
const ROWS: readonly AmmoRow[] = [
  { kind: 'bullets', label: 'game.hud.intercept_bullets' },
  { kind: 'projectiles', label: 'game.hud.intercept_projectiles' },
];

/**
 * How many shots her drones can still stop: a row for each kind of interceptor her squad has, what
 * is left of all they hold, dimmed once none is. Nothing at all for a squad with no interceptor.
 * It reads the reports itself, so a stop or one coming back draws this alone.
 */
export const InterceptorAmmo: FC<InterceptorAmmoProps> = ({ ammo, className }) => {
  const { t } = useTranslation();
  const counts = useLatest(ammo);
  const rows = ROWS.filter(({ kind }) => counts[kind] !== null);

  if (rows.length === 0) {
    return null;
  }

  return (
    <dl
      aria-label={t('game.hud.interceptors')}
      className={cn(
        'flex w-56 flex-col gap-1 rounded-lg bg-background/85 px-3 py-2 text-sm text-foreground shadow-md backdrop-blur',
        className,
      )}
    >
      {rows.map(({ kind, label }) => {
        const { left, of } = counts[kind] ?? { left: 0, of: 0 };

        return (
          <div key={kind} className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">{t(label)}</dt>
            <dd className={cn('font-semibold tabular-nums', left === 0 && 'text-muted-foreground')}>
              {left}
              <span className="font-normal text-muted-foreground"> / {of}</span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
};

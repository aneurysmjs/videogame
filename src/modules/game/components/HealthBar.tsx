import type { FC } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

interface HealthBarProps {
  health: number;
  /** All of her health: her character's, as tuned now. The bar is full at it. */
  max: number;
  className?: string;
}

/** The player's health as a bar and a number. It turns to the warning color below a third. */
export const HealthBar: FC<HealthBarProps> = ({ health, max, className }) => {
  const { t } = useTranslation();
  const fraction = Math.max(0, Math.min(1, health / max));
  const low = fraction <= 1 / 3;

  return (
    <div
      className={cn(
        'flex w-56 flex-col gap-1.5 rounded-lg bg-background/85 px-3 py-2 text-sm text-foreground shadow-md backdrop-blur',
        className,
      )}
    >
      <div className="flex items-baseline justify-between">
        <span className="text-muted-foreground">{t('game.hud.health')}</span>
        <span className="font-semibold tabular-nums">
          {health}
          <span className="sr-only"> {t('game.hud.health_max', { max })}</span>
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div
          className={cn(
            'h-full rounded-full transition-[width] duration-200 motion-reduce:transition-none',
            low ? 'bg-health-low' : 'bg-health',
          )}
          style={{ width: `${fraction * 100}%` }}
        />
      </div>
    </div>
  );
};

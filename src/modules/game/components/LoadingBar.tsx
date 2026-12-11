import type { FC } from 'react';
import { useTranslation } from 'react-i18next';
import { useLatest } from '@/hooks/useLatest';
import type { Latest } from '@/lib/createLatest';
import { cn } from '@/lib/utils';
import type { AssetProgress } from '@/modules/game/infra/assetStore';

interface LoadingBarProps {
  /** How far along the models' files are (`GameEvents.onLoading`). */
  progress: Latest<AssetProgress>;
  className?: string;
}

/**
 * How far along the models are, while they come: the game is already playable (stand-ins are
 * drawn until each model is in), so this is a thin bar, not a screen in the way. Gone once
 * everything asked for is in. It reads the progress itself, so nothing else is drawn again.
 */
export const LoadingBar: FC<LoadingBarProps> = ({ progress, className }) => {
  const { t } = useTranslation();
  const { loaded, total } = useLatest(progress);

  if (total === 0 || loaded >= total) {
    return null;
  }

  const percent = Math.floor((loaded / total) * 100);

  return (
    <div
      className={cn(
        'flex w-56 flex-col gap-1.5 rounded-lg bg-background/85 px-3 py-2 text-xs text-muted-foreground shadow-md backdrop-blur',
        className,
      )}
    >
      <span className="flex justify-between tabular-nums" aria-hidden>
        <span>{t('game.loading.models')}</span>
        <span>{percent}%</span>
      </span>
      <progress
        aria-label={t('game.loading.models_label')}
        value={percent}
        max={100}
        className="h-1.5 w-full appearance-none overflow-hidden rounded-full bg-muted [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-primary"
      />
    </div>
  );
};

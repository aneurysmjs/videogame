import type { FC } from 'react';
import { useTranslation } from 'react-i18next';
import { useLatest } from '@/hooks/useLatest';
import type { Latest } from '@/lib/createLatest';
import { cn } from '@/lib/utils';
import type { WeaponHud, WeaponSlot } from '@/modules/game/lib/hud';

interface WeaponBarProps {
  /** Her weapons on their keys (`weaponSlots`). */
  slots: readonly WeaponSlot[];
  /** Which is in her hand, and how far her launcher has reloaded, as the game reports them. */
  weapon: Latest<WeaponHud>;
  className?: string;
}

/**
 * Her weapons, each on its key, the one in her hand marked, and how far a launcher has reloaded.
 * It reads the reports itself, so switching or reloading draws this alone. With one weapon there
 * is nothing to switch to, and nothing is shown.
 */
export const WeaponBar: FC<WeaponBarProps> = ({ slots, weapon, className }) => {
  const { t } = useTranslation();
  const { armed, ready } = useLatest(weapon);

  if (slots.length < 2) {
    return null;
  }

  return (
    <ul
      aria-label={t('game.hud.weapons')}
      className={cn('pointer-events-none flex flex-col items-stretch gap-1.5', className)}
    >
      {slots.map(({ key, label, reloads }) => (
        <li
          key={key}
          aria-current={key === armed ? 'true' : undefined}
          className={cn(
            'flex w-48 flex-col gap-1 rounded-lg bg-background/85 px-3 py-1.5 text-sm shadow-md backdrop-blur',
            key === armed ? 'text-foreground ring-2 ring-primary' : 'text-muted-foreground',
          )}
        >
          <span className="flex items-center gap-2">
            <kbd className="inline-flex min-w-6 items-center justify-center rounded border border-border bg-muted px-1.5 font-mono text-xs">
              {key}
            </kbd>
            <span className="truncate">{label}</span>
          </span>
          {reloads && (
            <progress
              aria-label={t('game.hud.reload')}
              value={ready}
              max={1}
              className={cn(
                'h-1 w-full appearance-none overflow-hidden rounded-full bg-muted',
                '[&::-webkit-progress-bar]:bg-muted',
                ready < 1
                  ? '[&::-moz-progress-bar]:bg-muted-foreground [&::-webkit-progress-value]:bg-muted-foreground'
                  : '[&::-moz-progress-bar]:bg-primary [&::-webkit-progress-value]:bg-primary',
              )}
            />
          )}
        </li>
      ))}
    </ul>
  );
};

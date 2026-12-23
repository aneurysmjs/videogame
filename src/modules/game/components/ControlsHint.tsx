import type { FC } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ControlsList } from '@/modules/game/components/ControlsList';
import type { WeaponSlot } from '@/modules/game/lib/hud';

interface ControlsHintProps {
  /** Whether the game has the mouse (the pointer locked to it). Without it, nothing aims. */
  playing: boolean;
  /** Her weapons on their keys, as the game plays them (`weaponSlots`): see `ControlsList`. */
  slots: readonly WeaponSlot[];
  onPlay: () => void;
  className?: string;
}

/**
 * The keys, always on show over the game, with Click to play while the mouse is free: the
 * workbench Arena's, where an admin tries things out. A player's game keeps them in its Help panel
 * (`HelpMenu`) instead, and only Click to play in the corner.
 */
export const ControlsHint: FC<ControlsHintProps> = ({ playing, slots, onPlay, className }) => {
  const { t } = useTranslation();

  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-lg bg-background/85 p-3 text-foreground shadow-md backdrop-blur',
        className,
      )}
    >
      <ControlsList slots={slots} className="max-w-96" />
      {!playing && (
        <Button size="sm" onClick={onPlay}>
          {t('game.controls.play')}
        </Button>
      )}
    </div>
  );
};

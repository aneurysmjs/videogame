import { ArrowLeftIcon } from 'lucide-react';
import type { FC } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { ControlsList } from '@/modules/game/components/ControlsList';
import { GameMenu } from '@/modules/game/components/GameMenu';
import type { WeaponSlot } from '@/modules/game/lib/hud';

interface HelpMenuProps {
  open: boolean;
  /** Her weapons on their keys, as the game plays them (`weaponSlots`): see `ControlsList`. */
  slots: readonly WeaponSlot[];
  onResume: () => void;
  /** To the pause menu. */
  onBack: () => void;
}

/**
 * The Help panel over a paused game: the keys of the loadout played and what each does, opened
 * from the toolbar's Help or the pause menu's. Resume carries on, as the pause menu's does; Back to
 * menu opens the pause menu. The game waits while it is open, as it does for the pause menu.
 */
export const HelpMenu: FC<HelpMenuProps> = ({ open, slots, onResume, onBack }) => {
  const { t } = useTranslation();

  return (
    <GameMenu
      open={open}
      title={t('game.help.title')}
      description={t('game.help.description')}
      resumeLabel={t('game.pause.resume')}
      onResume={onResume}
      content={<ControlsList slots={slots} />}
    >
      <Button variant="outline" onClick={onBack}>
        <ArrowLeftIcon />
        {t('game.help.back')}
      </Button>
    </GameMenu>
  );
};

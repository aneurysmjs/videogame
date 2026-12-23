import { CircleHelpIcon, CrosshairIcon, LogOutIcon, RotateCcwIcon } from 'lucide-react';
import type { FC } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { GameMenu } from '@/modules/game/components/GameMenu';

interface PauseMenuProps {
  open: boolean;
  onResume: () => void;
  /** Open the Help panel (`HelpMenu`) in its place. */
  onHelp: () => void;
  onRestart: () => void;
  /** Back to the screen her loadout is picked on: the game ends as Exit ends it. Not shown without. */
  onChangeLoadout?: () => void;
  onExit: () => void;
}

/**
 * The menu over a paused game: Escape lets go of the mouse and opens it, and so does the
 * toolbar's Menu button. Put it in the box the game fills: it covers the game, not the page, so
 * with the mouse free the header (the workbench, the account menu) and the editor stay to hand.
 *
 * Resume carries on and takes the mouse again (from its click or its key: browsers lock the
 * pointer only then, never from Escape). So does a click on the game around it: the dimmed
 * backdrop lets the click through to the game, which locks the pointer, and the page closes the
 * menu when it is locked. Help shows the keys in its place (`HelpMenu`), the game still paused.
 * Change loadout, where the page has a screen to pick it on, ends the game as Exit does and opens
 * that screen.
 */
export const PauseMenu: FC<PauseMenuProps> = ({
  open,
  onResume,
  onHelp,
  onRestart,
  onChangeLoadout,
  onExit,
}) => {
  const { t } = useTranslation();

  return (
    <GameMenu
      open={open}
      title={t('game.pause.title')}
      description={t('game.pause.description')}
      resumeLabel={t('game.pause.resume')}
      onResume={onResume}
    >
      <Button variant="outline" onClick={onHelp}>
        <CircleHelpIcon />
        {t('game.help.open')}
      </Button>
      <Button variant="outline" onClick={onRestart}>
        <RotateCcwIcon />
        {t('game.pause.restart')}
      </Button>
      {onChangeLoadout && (
        <Button variant="outline" onClick={onChangeLoadout}>
          <CrosshairIcon />
          {t('game.pause.change_loadout')}
        </Button>
      )}
      <Button variant="destructive" onClick={onExit}>
        <LogOutIcon />
        {t('game.pause.exit')}
      </Button>
    </GameMenu>
  );
};

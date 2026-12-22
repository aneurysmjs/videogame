import { CopyIcon, LogOutIcon } from 'lucide-react';
import type { FC } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { GameMenu } from '@/modules/game/components/GameMenu';

interface OnlineMenuProps {
  open: boolean;
  onResume: () => void;
  onCopyLink: () => void;
  onLeave: () => void;
}

/**
 * The menu over an online match: Escape lets go of the mouse and opens it. Unlike single-player's,
 * nothing pauses: the match goes on, and her character stands still until she resumes. Resume
 * takes the mouse again (from its click or key: browsers lock the pointer only then), and so does
 * a click on the game around it.
 */
export const OnlineMenu: FC<OnlineMenuProps> = ({ open, onResume, onCopyLink, onLeave }) => {
  const { t } = useTranslation();

  return (
    <GameMenu
      open={open}
      title={t('online.menu.title')}
      description={t('online.menu.description')}
      resumeLabel={t('online.menu.resume')}
      onResume={onResume}
    >
      <Button variant="outline" onClick={onCopyLink}>
        <CopyIcon />
        {t('online.copy_link')}
      </Button>
      <Button variant="destructive" onClick={onLeave}>
        <LogOutIcon />
        {t('online.menu.leave')}
      </Button>
    </GameMenu>
  );
};

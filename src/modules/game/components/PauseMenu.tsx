import { LogOutIcon, PlayIcon, RotateCcwIcon } from 'lucide-react';
import type { FC, RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface PauseMenuProps {
  open: boolean;
  onResume: () => void;
  onRestart: () => void;
  onExit: () => void;
  /** Where focus goes when the menu closes: the game, so you can play on at once. */
  returnFocus?: RefObject<HTMLElement | null>;
}

/**
 * The menu Esc opens. The game is paused while it is open; Esc again, or Resume, carries on.
 */
export const PauseMenu: FC<PauseMenuProps> = ({
  open,
  onResume,
  onRestart,
  onExit,
  returnFocus,
}) => {
  const { t } = useTranslation();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onResume();
        }
      }}
    >
      <DialogContent showCloseButton={false} finalFocus={returnFocus} className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>{t('game.pause.title')}</DialogTitle>
          <DialogDescription>{t('game.pause.description')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Button onClick={onResume}>
            <PlayIcon />
            {t('game.pause.resume')}
          </Button>
          <Button variant="outline" onClick={onRestart}>
            <RotateCcwIcon />
            {t('game.pause.restart')}
          </Button>
          <Button variant="destructive" onClick={onExit}>
            <LogOutIcon />
            {t('game.pause.exit')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

import { LogOutIcon, PlayIcon, RotateCcwIcon } from 'lucide-react';
import type { FC, RefObject } from 'react';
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
}) => (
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
        <DialogTitle>Paused</DialogTitle>
        <DialogDescription>Nothing moves until you resume.</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <Button onClick={onResume}>
          <PlayIcon />
          Resume
        </Button>
        <Button variant="outline" onClick={onRestart}>
          <RotateCcwIcon />
          Restart
        </Button>
        <Button variant="destructive" onClick={onExit}>
          <LogOutIcon />
          Exit game
        </Button>
      </div>
    </DialogContent>
  </Dialog>
);

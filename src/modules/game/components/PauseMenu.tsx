import { CrosshairIcon, LogOutIcon, PlayIcon, RotateCcwIcon } from 'lucide-react';
import { type FC, useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface PauseMenuProps {
  open: boolean;
  onResume: () => void;
  onRestart: () => void;
  /** Back to the screen her loadout is picked on: the game ends as Exit ends it. Not shown without. */
  onChangeWeapons?: () => void;
  onExit: () => void;
  className?: string;
}

/**
 * The menu over a paused game: Escape lets go of the mouse and opens it, and so does the
 * toolbar's Menu button. Put it in the box the game fills: it covers the game, not the page, so
 * with the mouse free the header (the workbench, the account menu) and the editor stay to hand.
 *
 * Resume carries on and takes the mouse again (from its click or its key: browsers lock the
 * pointer only then, never from Escape). So does a click on the game around it: the dimmed
 * backdrop lets the click through to the game, which locks the pointer, and the page closes the
 * menu when it is locked. Change weapons, where the page has a screen to pick them on, ends the
 * game as Exit does and opens that screen.
 */
export const PauseMenu: FC<PauseMenuProps> = ({
  open,
  onResume,
  onRestart,
  onChangeWeapons,
  onExit,
  className,
}) => {
  const { t } = useTranslation();
  const titleId = useId();
  const descriptionId = useId();
  const resumeRef = useRef<HTMLButtonElement>(null);

  // Starts on Resume, so Enter carries on.
  useEffect(() => {
    if (open) {
      resumeRef.current?.focus();
    }
  }, [open]);

  if (!open) {
    return null;
  }

  return (
    <div
      className={cn(
        'pointer-events-none absolute inset-0 grid place-items-center bg-black/35 p-6',
        className,
      )}
    >
      <section
        role="dialog"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="pointer-events-auto flex w-full max-w-xs flex-col gap-4 rounded-xl bg-background p-5 text-foreground shadow-lg ring-1 ring-foreground/10"
      >
        <div className="flex flex-col gap-1">
          <h2 id={titleId} className="text-base font-medium">
            {t('game.pause.title')}
          </h2>
          <p id={descriptionId} className="text-sm text-muted-foreground">
            {t('game.pause.description')}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Button ref={resumeRef} onClick={onResume}>
            <PlayIcon />
            {t('game.pause.resume')}
          </Button>
          <Button variant="outline" onClick={onRestart}>
            <RotateCcwIcon />
            {t('game.pause.restart')}
          </Button>
          {onChangeWeapons && (
            <Button variant="outline" onClick={onChangeWeapons}>
              <CrosshairIcon />
              {t('game.pause.change_weapons')}
            </Button>
          )}
          <Button variant="destructive" onClick={onExit}>
            <LogOutIcon />
            {t('game.pause.exit')}
          </Button>
        </div>
      </section>
    </div>
  );
};

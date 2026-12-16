import { CopyIcon, LogOutIcon, PlayIcon } from 'lucide-react';
import { type FC, useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface OnlineMenuProps {
  open: boolean;
  onResume: () => void;
  onCopyLink: () => void;
  onLeave: () => void;
  className?: string;
}

/**
 * The menu over an online match: Escape lets go of the mouse and opens it. Unlike single-player's,
 * nothing pauses: the match goes on, and her character stands still until she resumes. Resume
 * takes the mouse again (from its click or key: browsers lock the pointer only then), and so does
 * a click on the game around it.
 */
export const OnlineMenu: FC<OnlineMenuProps> = ({
  open,
  onResume,
  onCopyLink,
  onLeave,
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
        // Not a <dialog>: it covers the game, not the page, whose header stays to hand.
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="dialog"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="pointer-events-auto flex w-full max-w-xs flex-col gap-4 rounded-xl bg-background p-5 text-foreground shadow-lg ring-1 ring-foreground/10"
      >
        <div className="flex flex-col gap-1">
          <h2 id={titleId} className="text-base font-medium">
            {t('online.menu.title')}
          </h2>
          <p id={descriptionId} className="text-sm text-muted-foreground">
            {t('online.menu.description')}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Button ref={resumeRef} onClick={onResume}>
            <PlayIcon />
            {t('online.menu.resume')}
          </Button>
          <Button variant="outline" onClick={onCopyLink}>
            <CopyIcon />
            {t('online.copy_link')}
          </Button>
          <Button variant="destructive" onClick={onLeave}>
            <LogOutIcon />
            {t('online.menu.leave')}
          </Button>
        </div>
      </section>
    </div>
  );
};

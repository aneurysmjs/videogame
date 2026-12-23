import { PlayIcon } from 'lucide-react';
import { type FC, type ReactNode, useEffect, useId, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface GameMenuProps {
  open: boolean;
  title: string;
  description: string;
  /** The first button's label: the menu starts on it, so Enter carries on. */
  resumeLabel: string;
  onResume: () => void;
  /**
   * What it shows between its description and its buttons (the Help panel's keys). A menu with some
   * is wider, and scrolls when it is taller than the game.
   */
  content?: ReactNode;
  /** The buttons after Resume. */
  children: ReactNode;
}

/**
 * A menu over the game (`PauseMenu`, `OnlineMenu`). Put it in the box the game fills: it covers
 * the game, not the page, so with the mouse free the header and the editor stay to hand. Its
 * dimmed backdrop lets a click through to the game, which takes the mouse again.
 */
export const GameMenu: FC<GameMenuProps> = ({
  open,
  title,
  description,
  resumeLabel,
  onResume,
  content,
  children,
}) => {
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
    <div className="pointer-events-none absolute inset-0 grid grid-rows-[minmax(0,1fr)] place-items-center bg-black/35 p-6">
      <section
        // Not a <dialog>: it covers the game, not the page, whose header stays to hand.
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="dialog"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className={cn(
          'pointer-events-auto flex w-full max-w-xs flex-col gap-4 rounded-xl bg-background p-5 text-foreground shadow-lg ring-1 ring-foreground/10',
          content && 'max-h-full max-w-xl overflow-y-auto',
        )}
      >
        <div className="flex flex-col gap-1">
          <h2 id={titleId} className="text-base font-medium">
            {title}
          </h2>
          <p id={descriptionId} className="text-sm text-muted-foreground">
            {description}
          </p>
        </div>
        {content}
        <div className="flex flex-col gap-2">
          <Button ref={resumeRef} onClick={onResume}>
            <PlayIcon />
            {resumeLabel}
          </Button>
          {children}
        </div>
      </section>
    </div>
  );
};

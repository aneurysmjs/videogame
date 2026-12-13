import type { FC } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

interface MouseHintProps {
  className?: string;
}

/**
 * How to get the cursor back, over the game while the pointer is locked to it: the cursor is
 * gone, and Escape brings it back, for the menu, the editor and the rest of the page. Where the
 * toolbar is otherwise, which can't be clicked then. Only a line: it takes no pointer.
 */
export const MouseHint: FC<MouseHintProps> = ({ className }) => {
  const { t } = useTranslation();

  return (
    <p
      className={cn(
        'pointer-events-none flex items-center gap-2 rounded-lg bg-background/70 px-3 py-1.5 text-xs text-muted-foreground shadow-md backdrop-blur',
        className,
      )}
    >
      <kbd className="rounded border border-border bg-muted px-1 font-mono text-[0.65rem] text-foreground">
        Esc
      </kbd>
      {t('game.mouse_hint')}
    </p>
  );
};

import { CircleHelpIcon, PauseIcon } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface GameToolbarProps {
  /** Open the pause menu. */
  onOpenMenu: () => void;
  /** Open the Help panel: the keys, and what each does. */
  onOpenHelp: () => void;
  /**
   * Tools put before the menu, apart from it (the admin's editor button, from the studio). A
   * player gets none: the menu alone.
   */
  tools?: ReactNode;
  className?: string;
}

/** The bar at the top of the game: Help and the pause menu, which everyone gets, after any tools. */
export const GameToolbar: FC<GameToolbarProps> = ({ onOpenMenu, onOpenHelp, tools, className }) => {
  const { t } = useTranslation();

  return (
    <div
      role="toolbar"
      aria-label={t('game.toolbar.game')}
      className={cn(
        'flex items-center gap-1 rounded-lg bg-background/85 p-1 text-foreground shadow-md backdrop-blur',
        className,
      )}
    >
      {tools && (
        <>
          {tools}
          <div aria-hidden className="mx-1 h-5 w-px bg-border" />
        </>
      )}
      <Button variant="ghost" size="sm" onClick={onOpenHelp}>
        <CircleHelpIcon />
        {t('game.help.open')}
      </Button>
      <Button variant="ghost" size="sm" onClick={onOpenMenu}>
        <PauseIcon />
        {t('game.toolbar.menu')}
        <kbd className="rounded border border-border bg-muted px-1 font-mono text-[0.65rem]">
          Esc
        </kbd>
      </Button>
    </div>
  );
};

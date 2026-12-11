import { PauseIcon, SlidersHorizontalIcon } from 'lucide-react';
import type { FC } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface EditorToolbarProps {
  /** Open the pause menu. */
  onOpenMenu: () => void;
  /** Show the button that opens the editor. Without it, only the menu button is left. */
  canEdit?: boolean;
  editorOpen?: boolean;
  /** The id of the editor's sidebar, which the editor button opens and closes. */
  editorId?: string;
  onToggleEditor?: () => void;
  className?: string;
}

/**
 * The bar at the top of the game: the button that opens the editor (the admin's only, see
 * `EditorSidebar`) and the pause menu, which everyone gets.
 */
export const EditorToolbar: FC<EditorToolbarProps> = ({
  onOpenMenu,
  canEdit = true,
  editorOpen = false,
  editorId,
  onToggleEditor,
  className,
}) => {
  const { t } = useTranslation();

  return (
    <div
      role="toolbar"
      aria-label={canEdit ? t('game.toolbar.editor') : t('game.toolbar.game')}
      className={cn(
        'flex items-center gap-1 rounded-lg bg-background/85 p-1 text-foreground shadow-md backdrop-blur',
        className,
      )}
    >
      {canEdit && (
        <>
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={editorOpen}
            aria-controls={editorOpen ? editorId : undefined}
            onClick={onToggleEditor}
          >
            <SlidersHorizontalIcon />
            {t('game.toolbar.editor')}
          </Button>
          <div aria-hidden className="mx-1 h-5 w-px bg-border" />
        </>
      )}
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

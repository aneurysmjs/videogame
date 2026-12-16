import { SlidersHorizontalIcon } from 'lucide-react';
import type { FC } from 'react';
import { Button } from '@/components/ui/button';
import { useStudioTranslation } from '@/modules/studio/hooks/useStudioTranslation';

interface EditorButtonProps {
  open: boolean;
  /** The id of the editor's sidebar, which the button opens and closes. */
  editorId: string;
  onToggle: () => void;
}

/** The button in the game's toolbar that opens and closes the editor (`EditorSidebar`). */
export const EditorButton: FC<EditorButtonProps> = ({ open, editorId, onToggle }) => {
  const { t } = useStudioTranslation();

  return (
    <Button
      variant="ghost"
      size="sm"
      aria-expanded={open}
      aria-controls={open ? editorId : undefined}
      onClick={onToggle}
    >
      <SlidersHorizontalIcon />
      {t('game.toolbar.editor')}
    </Button>
  );
};

import { ClipboardCopyIcon, SaveIcon } from 'lucide-react';
import { type FC, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useStudioTranslation } from '@/modules/studio/hooks/useStudioTranslation';
import { changeFile, exportChanges } from '@/modules/studio/infra/contentSave';
import type { ContentChange } from '@/modules/studio/lib/contentDiff';

/** Writes the changes to the project's files (the dev server's Save), resolving once they are. */
export type SaveContent = (changes: readonly ContentChange[]) => Promise<void>;

interface ContentActionsProps {
  /** The definitions the editor's settings change (`contentChanges`), in order. */
  changes: readonly ContentChange[];
  /** Given only under `pnpm dev`: without it there is no Save to project. */
  onSave?: SaveContent;
}

function files(changes: readonly ContentChange[]): string {
  return changes.map(changeFile).join(', ');
}

/**
 * What the editor's settings change in the project's files, and the two ways to take it there:
 * Export copies the changed definitions as JSON (anywhere, the deployed site included), and Save
 * to project writes them into their files (only under `pnpm dev`, `onSave`).
 */
export const ContentActions: FC<ContentActionsProps> = ({ changes, onSave }) => {
  const { t } = useStudioTranslation();
  const [saving, setSaving] = useState(false);
  const none = changes.length === 0;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(exportChanges(changes));
      toast.success(t('editor.content.copied', { files: files(changes) }));
    } catch {
      toast.error(t('editor.content.copy_failed'));
    }
  };

  const save = async (write: SaveContent) => {
    setSaving(true);
    try {
      const saved = files(changes);
      await write(changes);
      toast.success(t('editor.content.saved', { files: saved }));
    } catch (error) {
      // The dev server's reason, as it gave it (English, like the content's checks).
      toast.error(error instanceof Error ? error.message : t('editor.content.save_failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {none ? t('editor.content.same') : t('editor.content.differs', { files: files(changes) })}
      </p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={none} onClick={copy}>
          <ClipboardCopyIcon />
          {t('editor.content.export')}
        </Button>
        {onSave && (
          <Button size="sm" disabled={none || saving} onClick={() => save(onSave)}>
            <SaveIcon />
            {saving ? t('editor.content.saving') : t('editor.content.save')}
          </Button>
        )}
      </div>
    </div>
  );
};

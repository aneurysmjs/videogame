import type { FC } from 'react';
import { cn } from '@/lib/utils';
import { useStudioTranslation } from '@/modules/studio/hooks/useStudioTranslation';
import type { DraftSaveStatus } from '@/modules/studio/hooks/useTuningDraftSaver';

export interface DraftStatusProps {
  /** How saving the draft on the admin's account is going; undefined says nothing. */
  status: DraftSaveStatus | undefined;
  className?: string;
}

/**
 * Says how saving the editor's draft on the admin's account is going. The status line is always
 * there, so a screen reader announces "Saving…" and "Saved" as they appear; a failure is an alert.
 * With no account to save on (no API), it says nothing: the draft is in this browser alone.
 */
export const DraftStatus: FC<DraftStatusProps> = ({ status, className }) => {
  const { t } = useStudioTranslation();

  if (status === 'failed') {
    return (
      <p role="alert" className={cn('text-xs text-destructive', className)}>
        {t('editor.draft.save_error')}
      </p>
    );
  }

  return (
    <output className={cn('block text-xs text-muted-foreground empty:hidden', className)}>
      {status === 'saving' && t('editor.draft.saving')}
      {status === 'saved' && t('editor.draft.saved')}
    </output>
  );
};

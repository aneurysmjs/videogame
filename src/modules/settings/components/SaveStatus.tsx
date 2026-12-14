import type { MutationStatus } from '@tanstack/react-query';
import type { FC } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

export interface SaveStatusProps {
  /** How saving a setting on the account went: nothing to say yet, saving, saved, or not saved. */
  status: MutationStatus;
  className?: string;
}

/**
 * Says how saving a setting on the player's account went. The status line is always there, so a
 * screen reader announces "Saving…" and "Saved" as they appear; a failure is an alert.
 */
export const SaveStatus: FC<SaveStatusProps> = ({ status, className }) => {
  const { t } = useTranslation();

  if (status === 'error') {
    return (
      <p role="alert" className={cn('text-sm text-destructive', className)}>
        {t('settings.save_error')}
      </p>
    );
  }

  return (
    <output className={cn('block text-sm text-muted-foreground empty:hidden', className)}>
      {status === 'pending' && t('common.saving')}
      {status === 'success' && t('common.saved')}
    </output>
  );
};

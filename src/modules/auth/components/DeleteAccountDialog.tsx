import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { useDeleteAccount } from '../hooks/useDeleteAccount';

interface DeleteAccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Asks before the signed-in player's account is deleted, and deletes it (`useDeleteAccount`). It
 * cannot be closed while the deletion runs. Once it is done the player is signed out, and the menu
 * it belongs to, this with it, is gone.
 */
export function DeleteAccountDialog({ open, onOpenChange }: DeleteAccountDialogProps) {
  const { t } = useTranslation();
  const { run, busy } = useDeleteAccount();

  return (
    <Dialog open={open} onOpenChange={(next) => busy || onOpenChange(next)}>
      <DialogContent showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{t('auth.delete.title')}</DialogTitle>
          <DialogDescription>{t('auth.delete.description')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" disabled={busy} />}>
            {t('common.cancel')}
          </DialogClose>
          {/* Google's popup opens within this click, so the browser lets it through. */}
          <Button variant="destructive" disabled={busy} onClick={() => void run()}>
            {busy && <Spinner />}
            {t('auth.delete.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

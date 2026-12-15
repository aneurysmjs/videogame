import { type FC, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { API_CONFIG } from '@/lib/apiConfig';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { DeleteAccountDialog } from '@/modules/auth/components/DeleteAccountDialog';
import { HandleSetting } from './HandleSetting';
import { SettingsGroup } from './SettingsGroup';
import { SettingsRow } from './SettingsRow';
import { SettingsSection } from './SettingsSection';

/**
 * `/settings/account`: the Google account the player signs in with, read-only (Google keeps it),
 * the name they are shown by on the leaderboard (`HandleSetting`, where there is an API to keep
 * it), and the ways out: Sign out, and Delete account (`DeleteAccountDialog`). Sign-in is Google
 * only, so there is no email or password to change here.
 */
export const AccountPage: FC = () => {
  const { t } = useTranslation();
  const { state, signOut } = useAuth();
  const [deleting, setDeleting] = useState(false);

  if (state.status !== 'signed-in') {
    return null;
  }

  const { user } = state;

  return (
    <SettingsSection
      title={t('settings.account.title')}
      description={t('settings.account.description')}
    >
      <SettingsGroup title={t('settings.account.google')}>
        <SettingsRow label={t('settings.account.name')} action={user.name} />
        <SettingsRow label={t('settings.account.email')} action={user.email ?? t('common.none')} />
      </SettingsGroup>
      {API_CONFIG.ok && (
        <SettingsGroup title={t('settings.account.board')}>
          <HandleSetting />
        </SettingsGroup>
      )}
      <SettingsGroup title={t('settings.account.actions')}>
        <SettingsRow
          label={t('menu.sign_out')}
          description={t('settings.account.sign_out_hint')}
          action={
            <Button variant="outline" size="sm" onClick={() => void signOut()}>
              {t('menu.sign_out')}
            </Button>
          }
        />
        <SettingsRow
          label={t('menu.delete_account')}
          description={t('settings.account.delete_hint')}
          action={
            <Button variant="destructive" size="sm" onClick={() => setDeleting(true)}>
              {t('menu.delete_account')}
            </Button>
          }
        />
      </SettingsGroup>
      <DeleteAccountDialog open={deleting} onOpenChange={setDeleting} />
    </SettingsSection>
  );
};

import type { FC } from 'react';
import { useTranslation } from 'react-i18next';
import { LanguageSetting } from './LanguageSetting';
import { SettingsGroup } from './SettingsGroup';
import { SettingsSection } from './SettingsSection';
import { ThemeSetting } from './ThemeSetting';

/**
 * `/settings/preferences`: how the game looks and the language it speaks. Both apply as they are
 * picked, with no button to save, and are kept on the player's account where there is an API.
 */
export const PreferencesPage: FC = () => {
  const { t } = useTranslation();

  return (
    <SettingsSection
      title={t('settings.preferences.title')}
      description={t('settings.preferences.description')}
    >
      <SettingsGroup title={t('settings.preferences.display')}>
        <ThemeSetting />
      </SettingsGroup>
      <SettingsGroup title={t('settings.preferences.general')}>
        <LanguageSetting />
      </SettingsGroup>
    </SettingsSection>
  );
};

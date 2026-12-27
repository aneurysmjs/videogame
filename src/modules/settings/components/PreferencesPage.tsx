import type { FC } from 'react';
import { useTranslation } from 'react-i18next';
import { LanguageSetting } from './LanguageSetting';
import { QualitySetting } from './QualitySetting';
import { SettingsGroup } from './SettingsGroup';
import { SettingsSection } from './SettingsSection';
import { ThemeSetting } from './ThemeSetting';

/**
 * `/settings/preferences`: how the game looks and the language it speaks. Each applies as it is
 * picked, with no button to save. The theme and the language are kept on the player's account
 * where there is an API; how much of the picture the game draws (`QualitySetting`) is this
 * browser's alone.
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
        <QualitySetting />
      </SettingsGroup>
      <SettingsGroup title={t('settings.preferences.general')}>
        <LanguageSetting />
      </SettingsGroup>
    </SettingsSection>
  );
};

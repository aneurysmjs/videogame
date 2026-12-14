import { type FC, useId, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DEFAULT_LOCALE,
  deviceLocale,
  LANGUAGE_CHOICES,
  type LanguageChoice,
  type Locale,
  LOCALE_NAMES,
  subscribeLocale,
} from '@/lib/locale';
import { useUpdateLanguage } from '@/modules/settings/hooks/useUpdateLanguage';
import { type Choice, ChoiceGroup } from './ChoiceGroup';
import { SaveStatus } from './SaveStatus';
import { SettingsRow } from './SettingsRow';

/** The browser's language as the game has it, kept in step as the browser's languages change. */
function useDeviceLocale(): Locale {
  return useSyncExternalStore(
    subscribeLocale,
    () => deviceLocale(globalThis.navigator?.languages ?? []),
    () => DEFAULT_LOCALE,
  );
}

/**
 * The language the game speaks: the device's, which follows the browser, or one chosen. Each
 * language is named in itself, so anyone finds their own whatever the page is in now.
 */
export const LanguageSetting: FC = () => {
  const { t } = useTranslation();
  const labelId = useId();
  const hintId = useId();
  const language = useUpdateLanguage();
  const device = useDeviceLocale();

  const choices: Choice<LanguageChoice>[] = LANGUAGE_CHOICES.map((choice) =>
    choice === 'device'
      ? {
          value: choice,
          label: t('settings.preferences.language_device', { language: LOCALE_NAMES[device] }),
        }
      : { value: choice, label: LOCALE_NAMES[choice], lang: choice },
  );

  return (
    <SettingsRow
      label={<span id={labelId}>{t('settings.preferences.language')}</span>}
      description={<span id={hintId}>{t('settings.preferences.language_hint')}</span>}
    >
      <ChoiceGroup
        name="language"
        labelledBy={labelId}
        describedBy={hintId}
        choices={choices}
        value={language.value}
        onChange={language.set}
      />
      <SaveStatus status={language.status} />
    </SettingsRow>
  );
};

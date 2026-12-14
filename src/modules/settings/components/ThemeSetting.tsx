import { type LucideIcon, Monitor, Moon, Sun } from 'lucide-react';
import { type FC, useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { MessageKey } from '@/lib/i18n';
import { THEMES, type Theme } from '@/lib/theme';
import { useUpdateTheme } from '@/modules/settings/hooks/useUpdateTheme';
import { ChoiceGroup } from './ChoiceGroup';
import { SaveStatus } from './SaveStatus';
import { SettingsRow } from './SettingsRow';

interface ThemeLook {
  label: MessageKey;
  icon: LucideIcon;
}

/** Each theme's label and icon. */
const THEME_LOOKS: Record<Theme, ThemeLook> = {
  system: { label: 'settings.preferences.theme_system', icon: Monitor },
  light: { label: 'settings.preferences.theme_light', icon: Sun },
  dark: { label: 'settings.preferences.theme_dark', icon: Moon },
};

/**
 * The device's light or dark mode, or one of them chosen. The page changes as it is picked; the
 * choice shows as made while it is saved, and goes back if it could not be.
 */
export const ThemeSetting: FC = () => {
  const { t } = useTranslation();
  const labelId = useId();
  const hintId = useId();
  const theme = useUpdateTheme();

  return (
    <SettingsRow
      label={<span id={labelId}>{t('settings.preferences.theme')}</span>}
      description={<span id={hintId}>{t('settings.preferences.theme_hint')}</span>}
    >
      <ChoiceGroup
        name="theme"
        labelledBy={labelId}
        describedBy={hintId}
        choices={THEMES.map((value) => ({
          value,
          label: t(THEME_LOOKS[value].label),
          icon: THEME_LOOKS[value].icon,
        }))}
        value={theme.value}
        onChange={theme.set}
      />
      <SaveStatus status={theme.status} />
    </SettingsRow>
  );
};

import { type FC, useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { MessageKey } from '@/lib/i18n';
import { useQualityTier } from '@/modules/game/hooks/useQualityTier';
import { QUALITY_TIERS, type QualityTier } from '@/modules/game/lib/quality';
import { ChoiceGroup } from './ChoiceGroup';
import { SettingsRow } from './SettingsRow';

interface TierText {
  label: MessageKey;
  /** What the tier draws, in a line: shown under the choices while it is the one picked. */
  line: MessageKey;
}

/** Each tier's name and what it draws. */
const TIER_TEXT: Record<QualityTier, TierText> = {
  low: {
    label: 'settings.preferences.quality_low',
    line: 'settings.preferences.quality_low_line',
  },
  medium: {
    label: 'settings.preferences.quality_medium',
    line: 'settings.preferences.quality_medium_line',
  },
  high: {
    label: 'settings.preferences.quality_high',
    line: 'settings.preferences.quality_high_line',
  },
};

/**
 * How much of the picture the game is drawn with (`game/lib/quality.ts`): one of three tiers,
 * the device's own until another is picked. Kept in this browser alone, never on the account
 * (what a device can draw is the device's), so there is nothing to save and no status to show:
 * the next game is drawn with it.
 */
export const QualitySetting: FC = () => {
  const { t } = useTranslation();
  const labelId = useId();
  const hintId = useId();
  const tier = useQualityTier();

  return (
    <SettingsRow
      label={<span id={labelId}>{t('settings.preferences.quality')}</span>}
      description={<span id={hintId}>{t('settings.preferences.quality_hint')}</span>}
    >
      <ChoiceGroup
        name="quality"
        labelledBy={labelId}
        describedBy={hintId}
        choices={QUALITY_TIERS.map((value) => ({ value, label: t(TIER_TEXT[value].label) }))}
        value={tier.value}
        onChange={tier.set}
      />
      <p className="text-sm text-muted-foreground">{t(TIER_TEXT[tier.value].line)}</p>
    </SettingsRow>
  );
};

import type { QualityTier } from '@/modules/game/lib/quality';
import type { StudioMessageKey } from '@/modules/studio/hooks/useStudioTranslation';

/** A tier's name and what it draws, in the studio's text: the pickers' options. */
export interface QualityText {
  label: StudioMessageKey;
  hint: StudioMessageKey;
}

/** Each tier (`lib/quality.ts`) as the editor, the readout and the Benchmark tab name it. */
export const QUALITY_KEYS: Readonly<Record<QualityTier, QualityText>> = {
  low: { label: 'quality.low.label', hint: 'quality.low.hint' },
  medium: { label: 'quality.medium.label', hint: 'quality.medium.hint' },
  high: { label: 'quality.high.label', hint: 'quality.high.hint' },
};

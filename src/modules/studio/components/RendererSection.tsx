import { MonitorCogIcon, RotateCcwIcon } from 'lucide-react';
import { type FC, memo, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldLabel, FieldTitle } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { useQualityTier } from '@/modules/game/hooks/useQualityTier';
import {
  pixelRatioOf,
  QUALITIES,
  QUALITY_TIERS,
  type QualityTier,
  RENDER_SCALE,
} from '@/modules/game/lib/quality';
import { DEFAULT_RENDERER, type RendererChoice, RENDERERS } from '@/modules/game/lib/renderer';
import { Section } from '@/modules/studio/components/EditorSection';
import { useStudioTranslation } from '@/modules/studio/hooks/useStudioTranslation';
import { QUALITY_KEYS } from '@/modules/studio/lib/qualityText';
import { RENDERER_KEYS } from '@/modules/studio/lib/rendererText';

interface RendererSectionProps {
  /** What draws the game now, as the admin last picked. */
  renderer: RendererChoice;
  /** Called with another choice: the game is made again with it. */
  onRendererChange: (renderer: RendererChoice) => void;
  /** The render scale the admin set (`lib/quality.ts`), or `null` for the tier's own. */
  renderScale?: number | null;
  /**
   * Called with another scale once the slider is let go of, `null` for the tier's own: the game
   * is made again with it. Without it the slider is not shown.
   */
  onRenderScaleChange?: (renderScale: number | null) => void;
}

// Made once, so the section's header is given the same element every time.
const RENDERER_ICON = <MonitorCogIcon />;

/**
 * What draws the game, in the editor: which renderer of three.js (`lib/renderer.ts`: today's, or
 * the new one on either of its backends, to try it), which tier (`lib/quality.ts`) and at what
 * render scale. None is a setting of the game. The renderer and the scale are kept in this
 * browser alone, for the studio alone (`renderer.storage.ts`, `renderScale.storage.ts`): a
 * player's game is always drawn by today's renderer, at its tier's own scale. The tier is this
 * browser's own preference, the one the Preferences page keeps (`useQualityTier`), so resetting
 * the section leaves it. A change of any starts a new game; what really draws is named in the
 * readout over the game.
 */
export const RendererSection = memo<RendererSectionProps>(function RendererSection({
  renderer,
  onRendererChange,
  renderScale = null,
  onRenderScaleChange,
}) {
  const { t } = useStudioTranslation();
  const tier = useQualityTier();
  const pickerId = useId();
  const tierId = useId();

  return (
    <Section
      title={t('editor.renderer.title')}
      description={t('editor.renderer.description')}
      icon={RENDERER_ICON}
      pristine={renderer === DEFAULT_RENDERER && renderScale === null}
      onReset={() => {
        if (renderer !== DEFAULT_RENDERER) {
          onRendererChange(DEFAULT_RENDERER);
        }
        if (renderScale !== null) {
          onRenderScaleChange?.(null);
        }
      }}
    >
      <Field className="gap-1.5">
        <FieldLabel id={pickerId}>{t('editor.renderer.pick')}</FieldLabel>
        <Select
          value={renderer}
          onValueChange={(next) => next && next !== renderer && onRendererChange(next)}
        >
          <SelectTrigger aria-labelledby={pickerId} className="w-full">
            <SelectValue>
              {(value: RendererChoice | null) => (value ? t(RENDERER_KEYS[value].label) : '')}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {RENDERERS.map((each) => (
              <SelectItem key={each} value={each}>
                {t(RENDERER_KEYS[each].label)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldDescription className="text-xs">{t(RENDERER_KEYS[renderer].hint)}</FieldDescription>
      </Field>
      <Field className="gap-1.5">
        <FieldLabel id={tierId}>{t('editor.renderer.tier')}</FieldLabel>
        <Select
          value={tier.value}
          onValueChange={(next) => next && next !== tier.value && tier.set(next)}
        >
          <SelectTrigger aria-labelledby={tierId} className="w-full">
            <SelectValue>
              {(value: QualityTier | null) => (value ? t(QUALITY_KEYS[value].label) : '')}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {QUALITY_TIERS.map((each) => (
              <SelectItem key={each} value={each}>
                {t(QUALITY_KEYS[each].label)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldDescription className="text-xs">
          {t(QUALITY_KEYS[tier.value].hint)} {t('editor.renderer.tier_line')}
        </FieldDescription>
      </Field>
      {onRenderScaleChange && (
        <RenderScale
          value={renderScale}
          own={QUALITIES[tier.value].renderScale}
          onChange={onRenderScaleChange}
        />
      )}
    </Section>
  );
});

interface RenderScaleProps {
  /** The scale the admin set, or `null` for the tier's own. */
  value: number | null;
  /** The tier's own scale: what the slider shows with none set, and what its reset puts back. */
  own: number;
  /** Called once the slider is let go of: `null` when it is back at the tier's own. */
  onChange: (renderScale: number | null) => void;
}

/**
 * The render scale's slider. A game is made again at every scale it is given, so the slider
 * tells of a scale only when it is let go of, and shows where it is dragged meanwhile.
 */
const RenderScale: FC<RenderScaleProps> = ({ value, own, onChange }) => {
  const { t } = useStudioTranslation();
  const labelId = useId();
  /** Where the thumb is while it is held: nothing is told of it yet. */
  const [dragged, setDragged] = useState<number | null>(null);
  const shown = dragged ?? value ?? own;
  const label = t('editor.renderer.scale');
  const show = (scale: number) => t('editor.renderer.scale_value', { value: scale });
  const first = (next: number | readonly number[]) => (typeof next === 'number' ? next : next[0]);

  return (
    <Field className="gap-2">
      <div className="flex items-center justify-between gap-2">
        <FieldTitle id={labelId}>{label}</FieldTitle>
        <div className="flex items-center gap-1">
          <span aria-hidden className="text-sm font-medium tabular-nums">
            {show(shown)}
          </span>
          <Button
            variant="ghost"
            size="icon-xs"
            className="disabled:text-muted-foreground"
            aria-label={t('common.reset_setting', { label, value: show(own) })}
            // Already the tier's own: nothing to reset.
            disabled={value === null}
            onClick={() => onChange(null)}
          >
            <RotateCcwIcon />
          </Button>
        </div>
      </div>
      <Slider
        aria-labelledby={labelId}
        // One thumb: the wrapper takes a list of values, and draws a range for a bare number.
        value={[shown]}
        min={RENDER_SCALE.min}
        max={RENDER_SCALE.max}
        step={RENDER_SCALE.step}
        onValueChange={(next) => setDragged(first(next))}
        onValueCommitted={(next) => {
          const scale = first(next);
          setDragged(null);
          if (scale !== (value ?? own)) {
            onChange(scale === own ? null : scale);
          }
        }}
      />
      <FieldDescription className="text-xs">
        {t('editor.renderer.scale_hint', {
          ratio: pixelRatioOf(window.devicePixelRatio, shown).toFixed(2),
        })}
      </FieldDescription>
    </Field>
  );
};

import { MonitorCogIcon } from 'lucide-react';
import { memo, useId } from 'react';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DEFAULT_RENDERER, type RendererChoice, RENDERERS } from '@/modules/game/lib/renderer';
import { Section } from '@/modules/studio/components/EditorSection';
import { useStudioTranslation } from '@/modules/studio/hooks/useStudioTranslation';
import { RENDERER_KEYS } from '@/modules/studio/lib/rendererText';

interface RendererSectionProps {
  /** What draws the game now, as the admin last picked. */
  renderer: RendererChoice;
  /** Called with another choice: the game is made again with it. */
  onRendererChange: (renderer: RendererChoice) => void;
}

// Made once, so the section's header is given the same element every time.
const RENDERER_ICON = <MonitorCogIcon />;

/**
 * Which renderer of three.js draws the game, in the editor (`lib/renderer.ts`): today's, or the
 * new one on either of its backends, to try it. Not a setting of the game: it is kept in this
 * browser alone (`renderer.storage.ts`), and a player's game is always drawn by today's. Picking
 * another starts a new game; what really draws is named in the readout over the game.
 */
export const RendererSection = memo<RendererSectionProps>(function RendererSection({
  renderer,
  onRendererChange,
}) {
  const { t } = useStudioTranslation();
  const pickerId = useId();

  return (
    <Section
      title={t('editor.renderer.title')}
      description={t('editor.renderer.description')}
      icon={RENDERER_ICON}
      pristine={renderer === DEFAULT_RENDERER}
      onReset={() => onRendererChange(DEFAULT_RENDERER)}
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
    </Section>
  );
});

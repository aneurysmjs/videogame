import { zodResolver } from '@hookform/resolvers/zod';
import { ApertureIcon } from 'lucide-react';
import { memo, useEffect, useEffectEvent, useId } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { DEFAULT_LOOK } from '@/modules/game/infra/look';
import { lookSchema } from '@/modules/game/infra/look.schema';
import {
  type Look,
  LOOK_FIELDS,
  sameLook,
  TONE_CURVES,
  type ToneCurve,
} from '@/modules/game/lib/look';
import { Section } from '@/modules/studio/components/EditorSection';
import { SettingSlider } from '@/modules/studio/components/SettingSlider';
import {
  type StudioMessageKey,
  useStudioTranslation,
} from '@/modules/studio/hooks/useStudioTranslation';

interface LookSectionProps {
  /** Where the form starts: read once, as the section mounts. */
  initialLook: Look;
  /** Called with every valid change, as a slider moves or a curve is picked. */
  onLookChange: (look: Look) => void;
  /**
   * Whether the game is drawn as it was before it had a look (`LOOK_BEFORE`), whatever the form
   * says: to compare the two. Not a part of the look, and never saved.
   */
  asItWas: boolean;
  onAsItWas: (asItWas: boolean) => void;
}

/** Each curve's name and what it does, in the studio's text. */
const CURVE_KEYS: Record<ToneCurve, { label: StudioMessageKey; hint: StudioMessageKey }> = {
  none: { label: 'look.curves.none.label', hint: 'look.curves.none.hint' },
  soft: { label: 'look.curves.soft.label', hint: 'look.curves.soft.hint' },
  neutral: { label: 'look.curves.neutral.label', hint: 'look.curves.neutral.hint' },
  agx: { label: 'look.curves.agx.label', hint: 'look.curves.agx.hint' },
  aces: { label: 'look.curves.aces.label', hint: 'look.curves.aces.hint' },
};

// Made once, so the section's header is given the same element every time.
const LOOK_ICON = <ApertureIcon />;

/**
 * The look of the picture, in the editor: the tone curve, and a slider for each of the look's
 * numbers (`LOOK_FIELDS`: the exposure, how much the surroundings light and are reflected, the
 * two lights). A form of its own (react-hook-form, checked by `lookSchema`), which never submits:
 * every valid change is reported as it happens, and the game is drawn with it at once.
 *
 * Over them, a switch draws the game as it was before it had a look, and back: the form keeps
 * what it holds meanwhile.
 */
export const LookSection = memo<LookSectionProps>(function LookSection({
  initialLook,
  onLookChange,
  asItWas,
  onAsItWas,
}) {
  const { t } = useStudioTranslation();
  const { control, subscribe, setValue } = useForm<Look>({
    resolver: zodResolver(lookSchema),
    defaultValues: initialLook,
    mode: 'onChange',
  });
  const look = useWatch({ control }) as Look;
  const switchId = useId();
  const curveId = useId();

  const report = useEffectEvent((values: unknown) => {
    const parsed = lookSchema.safeParse(values);

    if (parsed.success) {
      onLookChange(parsed.data);
    }
  });

  useEffect(
    () => subscribe({ formState: { values: true }, callback: ({ values }) => report(values) }),
    [subscribe],
  );

  const reset = () => {
    const options = { shouldDirty: true, shouldValidate: true };
    setValue('curve', DEFAULT_LOOK.curve, options);
    for (const { key } of LOOK_FIELDS) {
      setValue(key, DEFAULT_LOOK[key], options);
    }
  };

  return (
    <Section
      title={t('editor.look.title')}
      description={t('editor.look.description')}
      icon={LOOK_ICON}
      pristine={sameLook(look, DEFAULT_LOOK)}
      onReset={reset}
    >
      <Field orientation="horizontal" className="items-start justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <FieldLabel htmlFor={switchId}>{t('editor.look.as_it_was.label')}</FieldLabel>
          <FieldDescription className="text-xs">{t('editor.look.as_it_was.hint')}</FieldDescription>
        </div>
        <Switch id={switchId} checked={asItWas} onCheckedChange={onAsItWas} />
      </Field>
      <Controller
        name="curve"
        control={control}
        render={({ field }) => (
          <Field className="gap-1.5">
            <FieldLabel id={curveId}>{t('editor.look.curve')}</FieldLabel>
            <Select value={field.value} onValueChange={(next) => next && field.onChange(next)}>
              <SelectTrigger aria-labelledby={curveId} className="w-full">
                <SelectValue>
                  {(value: ToneCurve | null) => (value ? t(CURVE_KEYS[value].label) : '')}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {TONE_CURVES.map((curve) => (
                  <SelectItem key={curve} value={curve}>
                    {t(CURVE_KEYS[curve].label)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription className="text-xs">
              {t(CURVE_KEYS[field.value].hint)}
            </FieldDescription>
          </Field>
        )}
      />
      <FieldGroup className="gap-5">
        {LOOK_FIELDS.map((field) => (
          <SettingSlider<Look>
            key={field.key}
            name={field.key}
            field={field}
            defaultValue={DEFAULT_LOOK[field.key]}
            control={control}
          />
        ))}
      </FieldGroup>
    </Section>
  );
});

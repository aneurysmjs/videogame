import { type FC, useId } from 'react';
import { type Control, Controller, type Path } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldTitle } from '@/components/ui/field';
import { Slider } from '@/components/ui/slider';
import {
  formatSetting,
  type Tuning,
  type TuningField,
  TUNING_FIELDS,
  type TuningGroup,
} from '@/modules/game/lib/tuning';

interface TuningPanelProps {
  group: TuningGroup;
  control: Control<Tuning>;
  onReset: () => void;
}

const Setting: FC<{ name: Path<Tuning>; field: TuningField; control: Control<Tuning> }> = ({
  name,
  field,
  control,
}) => {
  const labelId = useId();

  return (
    <Controller
      name={name}
      control={control}
      render={({ field: input, fieldState }) => {
        const value = input.value as number;

        return (
          <Field data-invalid={fieldState.invalid || undefined} className="gap-2">
            <div className="flex items-baseline justify-between gap-3">
              <FieldTitle id={labelId}>{field.label}</FieldTitle>
              <span aria-hidden className="text-sm font-medium tabular-nums">
                {formatSetting(field, value)}
              </span>
            </div>
            <Slider
              aria-labelledby={labelId}
              // One thumb: the wrapper takes a list of values, and draws a range for a bare number.
              value={[value]}
              min={field.min}
              max={field.max}
              step={field.step}
              onValueChange={(next) => input.onChange(Array.isArray(next) ? next[0] : next)}
            />
            <FieldDescription className="text-xs">{field.hint}</FieldDescription>
            <FieldError errors={[fieldState.error]} />
          </Field>
        );
      }}
    />
  );
};

/** The sliders for one group of settings (the drones, or the enemies), and a way back to the defaults. */
export const TuningPanel: FC<TuningPanelProps> = ({ group, control, onReset }) => (
  <div className="flex flex-col gap-4">
    <FieldGroup className="gap-5">
      {TUNING_FIELDS[group].map((field) => (
        <Setting
          key={field.key}
          name={`${group}.${field.key}` as Path<Tuning>}
          field={field}
          control={control}
        />
      ))}
    </FieldGroup>
    <Button variant="outline" size="sm" onClick={onReset} className="self-start">
      Reset to defaults
    </Button>
  </div>
);

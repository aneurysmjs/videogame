import { RotateCcwIcon } from 'lucide-react';
import { type FC, useId } from 'react';
import { type Control, Controller, type Path } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldTitle } from '@/components/ui/field';
import { Slider } from '@/components/ui/slider';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  DEFAULT_TUNING,
  formatSetting,
  type Tuning,
  type TuningField,
  TUNING_FIELDS,
  type TuningGroup,
} from '@/modules/game/lib/tuning';

interface TuningPanelProps {
  group: TuningGroup;
  control: Control<Tuning>;
}

const Setting: FC<{
  name: Path<Tuning>;
  field: TuningField;
  /** What the reset button puts back. */
  defaultValue: number;
  control: Control<Tuning>;
}> = ({ name, field, defaultValue, control }) => {
  const labelId = useId();

  return (
    <Controller
      name={name}
      control={control}
      render={({ field: input, fieldState }) => {
        const value = input.value as number;

        return (
          <Field data-invalid={fieldState.invalid || undefined} className="gap-2">
            <div className="flex items-center justify-between gap-2">
              <FieldTitle id={labelId}>{field.label}</FieldTitle>
              <div className="flex items-center gap-1">
                <span aria-hidden className="text-sm font-medium tabular-nums">
                  {formatSetting(field, value)}
                </span>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        // Plainly out of play when there is nothing to reset, not just a little fainter.
                        className="disabled:text-muted-foreground"
                        aria-label={`Reset ${field.label} to ${formatSetting(field, defaultValue)}`}
                        // Already there: nothing to reset.
                        disabled={value === defaultValue}
                        onClick={() => input.onChange(defaultValue)}
                      />
                    }
                  >
                    <RotateCcwIcon />
                  </TooltipTrigger>
                  <TooltipContent>Reset to {formatSetting(field, defaultValue)}</TooltipContent>
                </Tooltip>
              </div>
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

/** The sliders for one group of settings (the character, the drones…), each with its own reset. */
export const TuningPanel: FC<TuningPanelProps> = ({ group, control }) => (
  <FieldGroup className="gap-5">
    {TUNING_FIELDS[group].map((field: TuningField) => (
      <Setting
        key={field.key}
        name={`${group}.${field.key}` as Path<Tuning>}
        field={field}
        defaultValue={(DEFAULT_TUNING[group] as unknown as Record<string, number>)[field.key]}
        control={control}
      />
    ))}
  </FieldGroup>
);

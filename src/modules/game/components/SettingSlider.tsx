import { RotateCcwIcon } from 'lucide-react';
import { useId } from 'react';
import { type Control, Controller, type FieldValues, type Path } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldTitle } from '@/components/ui/field';
import { Slider } from '@/components/ui/slider';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatSetting, type TuningField } from '@/modules/game/lib/tuning';

export interface SettingSliderProps<T extends FieldValues> {
  /** Where the value is in the form. */
  name: Path<T>;
  /** Its row in a table (`TUNING_FIELDS`, `HOLD_FIELDS`…): label, range, step, unit, hint. */
  field: TuningField;
  /** What the reset button puts back: the project's value. */
  defaultValue: number;
  control: Control<T>;
}

/**
 * One number of a form, as a slider drawn from its row in a table, with its value, a reset to the
 * project's value and a line on what it does. The editor's settings and the workbench's fit are
 * both drawn with it, so a row looks and behaves the same wherever it is.
 */
export function SettingSlider<T extends FieldValues>({
  name,
  field,
  defaultValue,
  control,
}: SettingSliderProps<T>) {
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
}

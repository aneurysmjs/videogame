import { PlayIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { type FC, useEffect, useId, useRef } from 'react';
import { type Control, Controller, type Path, useFieldArray, useWatch } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { FieldTitle } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { SOUND_FILES, soundLabel } from '@/modules/game/infra/soundFiles';
import type { EnemyType } from '@/modules/game/lib/enemies';
import {
  ANIMATION_PARTS,
  type AnimationPart,
  type Behaviour,
  BEHAVIOURS,
  NEW_BEHAVIOUR,
  SOUND_LIMITS,
} from '@/modules/game/lib/enemySounds';
import type { Tuning } from '@/modules/game/lib/tuning';

const ANIMATION_LABELS: Record<AnimationPart, string> = {
  idle: 'Idle',
  walk: 'Walk',
  run: 'Run',
  back: 'Walk backward',
  death: 'Death',
};

const BEHAVIOUR_LABELS: Record<Behaviour, string> = {
  always: 'Any time',
  patrol: 'Patrolling',
  search: 'Searching',
  chase: 'Fighting',
};

/** The Select's value for "no sound": no file is called this (they all have an extension). */
const NONE = 'none';

/** Plays a recording in the editor, so a sound can be heard before it is given; one at a time. */
function usePreview(files: Record<string, string>) {
  const playing = useRef<HTMLAudioElement | null>(null);

  useEffect(() => () => playing.current?.pause(), []);

  return (file: string, volume: number) => {
    const url = files[file];
    if (!url) {
      return;
    }

    playing.current?.pause();
    const audio = new Audio(url);
    audio.volume = volume;
    playing.current = audio;
    // Refused (no audio device, a browser's rules): the editor goes on, silent.
    void audio.play()?.catch(() => {});
  };
}

/** Picks a recording from the sounds folder, or none. */
const SoundPicker: FC<{
  name: Path<Tuning>;
  control: Control<Tuning>;
  files: Record<string, string>;
  labelledBy: string;
}> = ({ name, control, files, labelledBy }) => (
  <Controller
    name={name}
    control={control}
    render={({ field }) => {
      const file = typeof field.value === 'string' ? field.value : '';
      // A file given before it was taken out of the folder: still shown, so it can be changed.
      const missing = file !== '' && !(file in files);

      return (
        <Select
          value={file === '' ? NONE : file}
          onValueChange={(next) => field.onChange(next === NONE || next === null ? '' : next)}
        >
          <SelectTrigger aria-labelledby={labelledBy} className="min-w-0 flex-1">
            <SelectValue>
              {(value: string | null) =>
                !value || value === NONE
                  ? 'None'
                  : `${soundLabel(value)}${value in files ? '' : ' (missing)'}`
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>None</SelectItem>
            {missing && <SelectItem value={file}>{soundLabel(file)} (missing)</SelectItem>}
            {Object.keys(files).map((each) => (
              <SelectItem key={each} value={each}>
                {soundLabel(each)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }}
  />
);

/** A slider with its title and value above it, named by its title. */
const LabelledSlider: FC<{
  name: Path<Tuning> | [Path<Tuning>, Path<Tuning>];
  label: string;
  control: Control<Tuning>;
  min: number;
  max: number;
  step: number;
  show: (values: number[]) => string;
}> = ({ name, label, control, min, max, step, show }) => {
  const labelId = useId();
  const [first, second] = Array.isArray(name) ? name : [name, null];
  const low = useWatch({ control, name: first }) as number;
  const high = useWatch({ control, name: second ?? first }) as number;
  const values = second ? [low, high] : [low];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <FieldTitle id={labelId}>{label}</FieldTitle>
        <span aria-hidden className="text-sm font-medium tabular-nums">
          {show(values)}
        </span>
      </div>
      <Controller
        name={first}
        control={control}
        render={({ field: low }) =>
          second ? (
            <Controller
              name={second}
              control={control}
              render={({ field: high }) => (
                <Slider
                  aria-labelledby={labelId}
                  // Two thumbs: the shortest and the longest wait.
                  value={[low.value as number, high.value as number]}
                  min={min}
                  max={max}
                  step={step}
                  onValueChange={(next) => {
                    if (Array.isArray(next)) {
                      low.onChange(next[0]);
                      high.onChange(next[1]);
                    }
                  }}
                />
              )}
            />
          ) : (
            <Slider
              aria-labelledby={labelId}
              value={[low.value as number]}
              min={min}
              max={max}
              step={step}
              onValueChange={(next) => low.onChange(Array.isArray(next) ? next[0] : next)}
            />
          )
        }
      />
    </div>
  );
};

const percent = ([volume]: number[]) => `${Math.round(volume * 100)}%`;

/** One animation's sound: which recording, a button to hear it, and (with one) how loud. */
const AnimationRow: FC<{
  type: EnemyType;
  part: AnimationPart;
  control: Control<Tuning>;
  files: Record<string, string>;
  preview: (file: string, volume: number) => void;
}> = ({ type, part, control, files, preview }) => {
  const labelId = useId();
  const path = `enemySounds.${type}.animations.${part}` as const;
  const [file, volume] = useWatch({ control, name: [`${path}.file`, `${path}.volume`] });
  const label = ANIMATION_LABELS[part];

  return (
    <fieldset aria-labelledby={labelId} className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center gap-2">
        <span id={labelId} className="w-24 shrink-0 text-sm">
          {label}
        </span>
        <SoundPicker name={`${path}.file`} control={control} files={files} labelledBy={labelId} />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Play the ${label} sound`}
          disabled={!(file in files)}
          onClick={() => preview(file, volume)}
        >
          <PlayIcon />
        </Button>
      </div>
      {file !== '' && (
        <LabelledSlider
          name={`${path}.volume`}
          label={`${label} volume`}
          control={control}
          {...SOUND_LIMITS.volume}
          show={percent}
        />
      )}
    </fieldset>
  );
};

/** One behaviour sound: the recording, when it plays, how often, how loud, and a way to remove it. */
const BehaviourCard: FC<{
  type: EnemyType;
  index: number;
  control: Control<Tuning>;
  files: Record<string, string>;
  preview: (file: string, volume: number) => void;
  onRemove: () => void;
}> = ({ type, index, control, files, preview, onRemove }) => {
  const soundId = useId();
  const whenId = useId();
  const path = `enemySounds.${type}.behaviours.${index}` as const;
  const [file, volume] = useWatch({ control, name: [`${path}.file`, `${path}.volume`] });
  const name = `Behaviour sound ${index + 1}`;

  return (
    <fieldset aria-label={name} className="flex min-w-0 flex-col gap-3 rounded-md border p-3">
      <div className="flex items-center gap-2">
        <span id={soundId} className="w-24 shrink-0 text-sm">
          Sound
        </span>
        <SoundPicker name={`${path}.file`} control={control} files={files} labelledBy={soundId} />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Play ${name}`}
          disabled={!(file in files)}
          onClick={() => preview(file, volume)}
        >
          <PlayIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label={`Remove ${name}`} onClick={onRemove}>
          <Trash2Icon />
        </Button>
      </div>
      <div className="flex items-center gap-2">
        <span id={whenId} className="w-24 shrink-0 text-sm">
          When
        </span>
        <Controller
          name={`${path}.when`}
          control={control}
          render={({ field }) => (
            <Select value={field.value} onValueChange={(next) => next && field.onChange(next)}>
              <SelectTrigger aria-labelledby={whenId} className="min-w-0 flex-1">
                <SelectValue>
                  {(value: Behaviour | null) => (value ? BEHAVIOUR_LABELS[value] : '')}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {BEHAVIOURS.map((behaviour) => (
                  <SelectItem key={behaviour} value={behaviour}>
                    {BEHAVIOUR_LABELS[behaviour]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </div>
      <LabelledSlider
        name={[`${path}.min`, `${path}.max`]}
        label="Every"
        control={control}
        {...SOUND_LIMITS.every}
        show={([min, max]) => (min === max ? `${min} s` : `${min}–${max} s`)}
      />
      <LabelledSlider
        name={`${path}.volume`}
        label="Volume"
        control={control}
        {...SOUND_LIMITS.volume}
        show={percent}
      />
    </fieldset>
  );
};

/**
 * The picked type of enemy's sounds (`lib/enemySounds.ts`): one for each animation it plays, and
 * behaviour sounds it makes now and then, as many as `SOUND_LIMITS.behaviours`. Any recording in
 * `assets/sounds/` can be given (`files`), and heard first with its play button.
 */
export const EnemySoundsPanel: FC<{
  type: EnemyType;
  control: Control<Tuning>;
  files?: Record<string, string>;
}> = ({ type, control, files = SOUND_FILES }) => {
  const headingId = useId();
  const preview = usePreview(files);
  const { fields, append, remove } = useFieldArray({
    control,
    name: `enemySounds.${type}.behaviours`,
  });
  const full = fields.length >= SOUND_LIMITS.behaviours;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4 border-t pt-4">
      <h4 id={headingId} className="text-sm font-semibold">
        Sounds
      </h4>
      <div className="flex flex-col gap-3">
        <p className="text-xs text-muted-foreground">
          On animations: plays as the animation starts, and again on every stride of a walk or run.
        </p>
        {ANIMATION_PARTS.map((part) => (
          <AnimationRow
            key={part}
            type={type}
            part={part}
            control={control}
            files={files}
            preview={preview}
          />
        ))}
      </div>
      <div className="flex flex-col gap-3">
        <p className="text-xs text-muted-foreground">
          Now and then: plays at random within its interval, counting only the time spent doing what
          it is for.
        </p>
        {fields.map((field, index) => (
          <BehaviourCard
            key={field.id}
            type={type}
            index={index}
            control={control}
            files={files}
            preview={preview}
            onRemove={() => remove(index)}
          />
        ))}
        <Button
          variant="outline"
          size="sm"
          disabled={full}
          onClick={() => append({ ...NEW_BEHAVIOUR, file: Object.keys(files)[0] ?? '' })}
        >
          <PlusIcon />
          {full ? `Up to ${SOUND_LIMITS.behaviours} sounds` : 'Add a sound'}
        </Button>
      </div>
    </section>
  );
};

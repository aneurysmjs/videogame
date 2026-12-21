import { PlayIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { type FC, memo, useCallback, useEffect, useId, useRef } from 'react';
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
import {
  type StudioMessageKey,
  useStudioTranslation,
} from '@/modules/studio/hooks/useStudioTranslation';

/** Each animation's name, as a key of the locale files. */
const ANIMATION_LABELS: Record<AnimationPart, StudioMessageKey> = {
  idle: 'editor.sounds.part.idle',
  walk: 'editor.sounds.part.walk',
  run: 'editor.sounds.part.run',
  back: 'editor.sounds.part.back',
  death: 'editor.sounds.part.death',
};

/** When a behaviour sound plays, as a key of the locale files. */
const BEHAVIOUR_LABELS: Record<Behaviour, StudioMessageKey> = {
  always: 'editor.sounds.mood.always',
  patrol: 'editor.sounds.mood.patrol',
  search: 'editor.sounds.mood.search',
  chase: 'editor.sounds.mood.chase',
};

/** The Select's value for "no sound": no file is called this (they all have an extension). */
const NONE = 'none';

/** Plays a recording in the editor, so a sound can be heard before it is given; one at a time. */
function usePreview(files: Record<string, string>) {
  const playing = useRef<HTMLAudioElement | null>(null);

  useEffect(() => () => playing.current?.pause(), []);

  return useCallback(
    (file: string, volume: number) => {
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
    },
    [files],
  );
}

/** Picks a recording from the sounds folder, or none. */
const SoundPicker: FC<{
  name: Path<Tuning>;
  control: Control<Tuning>;
  files: Record<string, string>;
  labelledBy: string;
}> = ({ name, control, files, labelledBy }) => {
  const { t } = useStudioTranslation();
  // The file's name is data, shown as the folder has it; only "missing" is in the player's language.
  const label = (file: string) =>
    file in files ? soundLabel(file) : t('editor.sounds.missing', { sound: soundLabel(file) });

  return (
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
                  !value || value === NONE ? t('common.none') : label(value)
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{t('common.none')}</SelectItem>
              {missing && <SelectItem value={file}>{label(file)}</SelectItem>}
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
};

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
const AnimationRow = memo<{
  type: EnemyType;
  part: AnimationPart;
  control: Control<Tuning>;
  files: Record<string, string>;
  preview: (file: string, volume: number) => void;
}>(function AnimationRow({ type, part, control, files, preview }) {
  const { t } = useStudioTranslation();
  const labelId = useId();
  const path = `enemySounds.${type}.animations.${part}` as const;
  // One watch a field: a watch of a list returns a new array on every change under it, which
  // would draw the row again for any change to the type's sounds.
  const file = useWatch({ control, name: `${path}.file` });
  const volume = useWatch({ control, name: `${path}.volume` });
  const label = t(ANIMATION_LABELS[part]);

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
          aria-label={t('editor.sounds.play_part', { part: label })}
          disabled={!(file in files)}
          onClick={() => preview(file, volume)}
        >
          <PlayIcon />
        </Button>
      </div>
      {file !== '' && (
        <LabelledSlider
          name={`${path}.volume`}
          label={t('editor.sounds.part_volume', { part: label })}
          control={control}
          {...SOUND_LIMITS.volume}
          show={percent}
        />
      )}
    </fieldset>
  );
});

/** One behaviour sound: the recording, when it plays, how often, how loud, and a way to remove it. */
const BehaviourCard = memo<{
  type: EnemyType;
  index: number;
  control: Control<Tuning>;
  files: Record<string, string>;
  preview: (file: string, volume: number) => void;
  onRemove: (index: number) => void;
}>(function BehaviourCard({ type, index, control, files, preview, onRemove }) {
  const { t } = useStudioTranslation();
  const soundId = useId();
  const whenId = useId();
  const path = `enemySounds.${type}.behaviours.${index}` as const;
  // One watch a field: a watch of a list returns a new array on every change under it, which
  // would draw the row again for any change to the type's sounds.
  const file = useWatch({ control, name: `${path}.file` });
  const volume = useWatch({ control, name: `${path}.volume` });
  const name = t('editor.sounds.behaviour', { number: index + 1 });

  return (
    <fieldset aria-label={name} className="flex min-w-0 flex-col gap-3 rounded-md border p-3">
      <div className="flex items-center gap-2">
        <span id={soundId} className="w-24 shrink-0 text-sm">
          {t('editor.sounds.sound')}
        </span>
        <SoundPicker name={`${path}.file`} control={control} files={files} labelledBy={soundId} />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('editor.sounds.play', { name })}
          disabled={!(file in files)}
          onClick={() => preview(file, volume)}
        >
          <PlayIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('editor.sounds.remove', { name })}
          onClick={() => onRemove(index)}
        >
          <Trash2Icon />
        </Button>
      </div>
      <div className="flex items-center gap-2">
        <span id={whenId} className="w-24 shrink-0 text-sm">
          {t('editor.sounds.when')}
        </span>
        <Controller
          name={`${path}.when`}
          control={control}
          render={({ field }) => (
            <Select value={field.value} onValueChange={(next) => next && field.onChange(next)}>
              <SelectTrigger aria-labelledby={whenId} className="min-w-0 flex-1">
                <SelectValue>
                  {(value: Behaviour | null) => (value ? t(BEHAVIOUR_LABELS[value]) : '')}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {BEHAVIOURS.map((behaviour) => (
                  <SelectItem key={behaviour} value={behaviour}>
                    {t(BEHAVIOUR_LABELS[behaviour])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </div>
      <LabelledSlider
        name={[`${path}.min`, `${path}.max`]}
        label={t('editor.sounds.every')}
        control={control}
        {...SOUND_LIMITS.every}
        show={([min, max]) => `${min === max ? min : `${min}–${max}`} ${t('units.s')}`}
      />
      <LabelledSlider
        name={`${path}.volume`}
        label={t('editor.sounds.volume')}
        control={control}
        {...SOUND_LIMITS.volume}
        show={percent}
      />
    </fieldset>
  );
});

/**
 * The picked type of enemy's sounds (`lib/enemySounds.ts`): one for each animation it plays, and
 * behaviour sounds it makes now and then, as many as `SOUND_LIMITS.behaviours`. Any recording in
 * `assets/sounds/` can be given (`files`), and heard first with its play button.
 */
export const EnemySoundsPanel = memo<{
  type: EnemyType;
  control: Control<Tuning>;
  files?: Record<string, string>;
}>(function EnemySoundsPanel({ type, control, files = SOUND_FILES }) {
  const { t } = useStudioTranslation();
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
        {t('editor.sounds.title')}
      </h4>
      <div className="flex flex-col gap-3">
        <p className="text-xs text-muted-foreground">{t('editor.sounds.animations_hint')}</p>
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
        <p className="text-xs text-muted-foreground">{t('editor.sounds.behaviours_hint')}</p>
        {fields.map((field, index) => (
          <BehaviourCard
            key={field.id}
            type={type}
            index={index}
            control={control}
            files={files}
            preview={preview}
            onRemove={remove}
          />
        ))}
        <Button
          variant="outline"
          size="sm"
          disabled={full}
          onClick={() => append({ ...NEW_BEHAVIOUR, file: Object.keys(files)[0] ?? '' })}
        >
          <PlusIcon />
          {full
            ? t('editor.sounds.limit', { count: SOUND_LIMITS.behaviours })
            : t('editor.sounds.add')}
        </Button>
      </div>
    </section>
  );
});

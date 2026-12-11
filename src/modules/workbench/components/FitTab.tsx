import { zodResolver } from '@hookform/resolvers/zod';
import { RotateCcwIcon, TriangleAlertIcon, WandSparklesIcon } from 'lucide-react';
import {
  type FC,
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useState,
} from 'react';
import { type Control, Controller, useForm, type UseFormSetValue } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { SettingSlider } from '@/modules/game/components/SettingSlider';
import type { FitMotion, PreviewFit } from '@/modules/game/engine/modelPreview';
import { MANIFEST } from '@/modules/game/infra/assetManifest';
import type { Manifest } from '@/modules/game/infra/assetManifest.schema';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import { characterModel, characterModelPath } from '@/modules/game/infra/characterModels';
import { CONTENT } from '@/modules/game/infra/content';
import { SOUND_FILES } from '@/modules/game/infra/soundFiles';
import {
  CLIP_FILES,
  clipFileUse,
  clipLabel,
  type ClipPart,
  mapClips,
} from '@/modules/game/lib/character';
import {
  clipProblems,
  type Content,
  contentProblems,
  type PlayerDefinition,
} from '@/modules/game/lib/content';
import { ENEMY } from '@/modules/game/lib/enemies';
import { sameData } from '@/modules/game/lib/stableJson';
import type { TuningField } from '@/modules/game/lib/tuning';
import type { Stance } from '@/modules/game/lib/weapon';
import { FitPreview } from '@/modules/workbench/components/FitPreview';
import { fitSchemaFor } from '@/modules/workbench/infra/fit.schema';
import { modelClips } from '@/modules/workbench/lib/assets';
import {
  type CharacterDefinition,
  definitionOf,
  fitDefinition,
  fitFields,
  type FitKind,
  type FitSubject,
  type FitValues,
  fitValuesOf,
  subjectKey,
  withDefinition,
} from '@/modules/workbench/lib/fit';

/** What the character is shown doing, as the buttons name it. */
const MOTIONS: Record<FitMotion, string> = {
  stand: 'Stand',
  walk: 'Walk',
  run: 'Run',
  back: 'Back up',
  jump: 'Jump',
  down: 'Go down',
};

const STANCES: Record<Stance, string> = { lowered: 'Lowered', ready: 'Ready', aimed: 'Aimed' };

/** What each part is, as a clip picker names it. */
const PARTS: Record<ClipPart, string> = {
  idle: 'Stand',
  walk: 'Walk',
  run: 'Run',
  back: 'Walk backward',
  jump: 'Jump',
  death: 'Go down',
};

/** The clip pickers' value for "none": no clip is called this (Meshy's have no brackets). */
const NO_CLIP = '(none)';

/** A slot of `CLIP_FILES` as its picker names it: `aim-walk` is "Walk, weapon up". */
function slotLabel(slot: string): string {
  const use = clipFileUse(slot);
  if (!use) {
    return slot;
  }

  return use.up ? `${PARTS[use.part]}, weapon up` : PARTS[use.part];
}

/** A character the workbench fits, and its name. */
interface SubjectOption {
  subject: FitSubject;
  label: string;
}

/** The player, then each type of enemy, in order. */
function subjectsOf(content: Content): SubjectOption[] {
  return [
    { subject: { kind: 'player' }, label: 'The player' },
    ...content.enemies.map(({ id, label }) => ({ subject: { kind: 'enemy' as const, id }, label })),
  ];
}

/** A definition as the preview draws it. An enemy walks back at its walk's stride, as in the game. */
function previewFitOf(definition: CharacterDefinition, kind: FitKind): PreviewFit {
  const { height, turn, runFrom, stride, runStride } = definition.tuning;
  const backStride =
    kind === 'player' ? (definition as PlayerDefinition).tuning.backStride : stride;

  return {
    hold: definition.hold,
    design: definition.weapon,
    clips: definition.clips,
    look: { height, turn, runFrom, stride, runStride, backStride },
  };
}

interface FitTabProps {
  /** The definitions as the workbench has them. */
  content: Content;
  /** The definitions with a character fitted: what the workbench then has. */
  onChange: (content: Content) => void;
  store: AssetStore;
  manifest?: Manifest;
  /** The recordings, by file name: for the content's checks. */
  sounds?: Record<string, string>;
}

/**
 * The workbench's Fit tab: a character as the game draws it, weapon in hand, and its definition
 * beside it, as sliders drawn from the game's own tables (`fitFields`), checked by a schema built
 * from the same rows. Every change is shown at once and goes into the workbench's definitions,
 * which Export and Save to project take to the files.
 */
export const FitTab: FC<FitTabProps> = ({
  content,
  onChange,
  store,
  manifest = MANIFEST,
  sounds = SOUND_FILES,
}) => {
  const [key, setKey] = useState('player');
  const [motion, setMotion] = useState<FitMotion>('stand');
  const [stance, setStance] = useState<Stance>('aimed');
  /** Bumped by Reset all: the form starts again from the project's definition. */
  const [resets, setResets] = useState(0);
  const pickerId = useId();
  const motionId = useId();
  const stanceId = useId();

  const subjects = subjectsOf(content);
  const { subject, label } =
    subjects.find((each) => subjectKey(each.subject) === key) ?? subjects[0];
  // Every subject listed is in `content`.
  const definition = definitionOf(content, subject) as CharacterDefinition;
  const project = definitionOf(CONTENT, subject) ?? definition;

  const folder = definition.model;
  const model = useMemo(() => characterModel(folder), [folder]);
  const clips = useMemo(() => modelClips(manifest)[folder] ?? [], [manifest, folder]);
  const files = useMemo(() => Object.keys(model?.animations ?? {}), [model]);
  const fit = useMemo(() => previewFitOf(definition, subject.kind), [definition, subject.kind]);
  const problems = useMemo(
    () => [
      ...contentProblems(content, Object.keys(sounds)),
      ...clipProblems(content, modelClips(manifest)),
    ],
    [content, sounds, manifest],
  );

  const onFit = useCallback(
    (next: CharacterDefinition) => onChange(withDefinition(content, { subject, definition: next })),
    [content, subject, onChange],
  );

  /** Nothing of this character differs from the project's files: nothing to reset. */
  const pristine = sameData(definition, project);
  const resetAll = () => {
    onChange(withDefinition(content, { subject, definition: project }));
    setResets((count) => count + 1);
  };

  return (
    <div className="grid h-full min-h-0 grid-cols-1 md:grid-cols-[minmax(320px,2fr)_3fr]">
      <section
        aria-label="Definition"
        className="flex min-h-0 flex-col gap-6 overflow-y-auto border-r px-4 pb-4"
      >
        {/* Stays in view while the sliders scroll under it, the reset with it. */}
        <div className="sticky top-0 z-10 -mx-4 flex items-end gap-2 border-b bg-background px-4 pt-4 pb-3">
          <Field className="min-w-0 flex-1 gap-1.5">
            <FieldLabel id={pickerId}>Character</FieldLabel>
            <Select value={key} onValueChange={(next) => next && setKey(next)}>
              <SelectTrigger aria-labelledby={pickerId} className="w-full">
                <SelectValue>
                  {(value: string | null) =>
                    subjects.find((each) => subjectKey(each.subject) === value)?.label ?? ''
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {subjects.map((each) => (
                  <SelectItem key={subjectKey(each.subject)} value={subjectKey(each.subject)}>
                    {each.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Tooltip>
            <TooltipTrigger
              render={<Button variant="outline" disabled={pristine} onClick={resetAll} />}
            >
              <RotateCcwIcon />
              Reset all
            </TooltipTrigger>
            <TooltipContent>
              Look, hold, weapon and clips, all back as the project’s files have them
            </TooltipContent>
          </Tooltip>
        </div>
        <p className="-mt-3 text-xs text-muted-foreground">
          {model
            ? `Its model is ${characterModelPath(folder)}.`
            : `There is no ${characterModelPath(folder)}, so ${label} is drawn as a stand-in: its hold and weapon can still be fitted here, and are seen in the Arena.`}
        </p>
        {problems.length > 0 && (
          <section
            aria-label="What the checks say"
            className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm"
          >
            <h2 className="flex items-center gap-2 font-medium text-destructive">
              <TriangleAlertIcon className="size-4" />
              Not right yet
            </h2>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-xs">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </section>
        )}
        {/* Keyed by the character: its sliders are another definition, not this one moving. */}
        <FitForm
          key={`${key}:${resets}`}
          kind={subject.kind}
          definition={definition}
          project={project}
          clips={clips}
          files={files}
          onFit={onFit}
        />
      </section>
      <section aria-label="Preview" className="flex min-h-[420px] flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <div className="flex items-center gap-2">
            <span id={motionId} className="text-sm font-medium">
              Motion
            </span>
            <ToggleGroup
              aria-labelledby={motionId}
              variant="outline"
              size="sm"
              spacing={0}
              value={[motion]}
              onValueChange={(next: string[]) => next[0] && setMotion(next[0] as FitMotion)}
            >
              {Object.entries(MOTIONS).map(([value, name]) => (
                <ToggleGroupItem key={value} value={value}>
                  {name}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          <div className="flex items-center gap-2">
            <span id={stanceId} className="text-sm font-medium">
              Weapon
            </span>
            <ToggleGroup
              aria-labelledby={stanceId}
              variant="outline"
              size="sm"
              spacing={0}
              value={[stance]}
              onValueChange={(next: string[]) => next[0] && setStance(next[0] as Stance)}
            >
              {Object.entries(STANCES).map(([value, name]) => (
                <ToggleGroupItem key={value} value={value}>
                  {name}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        </div>
        {model ? (
          <FitPreview
            key={model.url}
            className="flex-1"
            model={model}
            store={store}
            fit={fit}
            motion={motion}
            stance={stance}
          />
        ) : (
          <p className="grid flex-1 place-items-center rounded-md border bg-muted/50 p-6 text-center text-sm text-muted-foreground">
            No model to show: bring one in with pnpm asset:add.
          </p>
        )}
      </section>
    </div>
  );
};

interface FitFormProps {
  kind: FitKind;
  /** The definition as the workbench has it: where the form starts. */
  definition: CharacterDefinition;
  /** The definition in the project's files: what each reset puts back. */
  project: CharacterDefinition;
  /** Its model's own clips. */
  clips: readonly string[];
  /** Its animations in files of their own, by name. */
  files: readonly string[];
  onFit: (definition: CharacterDefinition) => void;
}

const SET = { shouldDirty: true, shouldValidate: true } as const;

/** The form for one character: its look, hold, weapon and clips. */
const FitForm: FC<FitFormProps> = ({ kind, definition, project, clips, files, onFit }) => {
  const fields = fitFields(kind);
  const schema = useMemo(() => fitSchemaFor(kind, clips), [kind, clips]);
  const defaults = useMemo(() => fitValuesOf(project, kind), [project, kind]);
  // Where it started: what the form does not hold (colours, sounds…) is kept from it.
  const [start] = useState(definition);
  const { control, subscribe, setValue } = useForm<FitValues>({
    resolver: zodResolver(schema),
    defaultValues: fitValuesOf(definition, kind),
    mode: 'onChange',
  });

  const report = useEffectEvent((values: unknown) => {
    const parsed = schema.safeParse(values);

    if (parsed.success) {
      onFit(fitDefinition(start, parsed.data));
    }
  });

  useEffect(
    () => subscribe({ formState: { values: true }, callback: ({ values }) => report(values) }),
    [subscribe],
  );

  return (
    <form className="flex flex-col gap-6" onSubmit={(event) => event.preventDefault()}>
      <Group
        title="Look"
        line="How big its model is drawn, which way it faces, and its strides: a stride that is right keeps the feet still on the floor."
      >
        {fields.look.map((field) => (
          <Slider
            key={field.key}
            group="look"
            field={field}
            defaults={defaults}
            control={control}
          />
        ))}
      </Group>
      <Group
        title="Hold"
        line={
          kind === 'player'
            ? 'Where the weapon is held, from the feet: its held end, and how long it is to the muzzle, where every shot leaves.'
            : `Where the weapon is held, from the feet: its held end, and how long it is to the muzzle, where every bolt leaves. An enemy holds it at its eye (${ENEMY.eyeHeight} m), where the rules look for its line of fire.`
        }
      >
        {fields.hold.map((field) => (
          <Slider
            key={field.key}
            group="hold"
            field={field}
            defaults={defaults}
            control={control}
          />
        ))}
      </Group>
      <Group
        title="Weapon"
        line="How big it is drawn, and where the hands go on it: the grip first, then the support, both short of the muzzle."
      >
        {fields.weapon.map((field) => (
          <Slider
            key={field.key}
            group="weapon"
            field={field}
            defaults={defaults}
            control={control}
          />
        ))}
      </Group>
      <Group
        title="Clips"
        line={
          clips.length > 0
            ? 'Which of its model’s clips plays each part. None: the walk covers a missing run, the run a missing walk, the walk played backward a missing walk backward.'
            : 'Its model has no clips of its own: only files in its animations folder play.'
        }
        action={
          clips.length > 0 && (
            <Button variant="outline" size="xs" onClick={() => guess(setValue, clips)}>
              <WandSparklesIcon />
              Guess from the names
            </Button>
          )
        }
      >
        {clips.length > 0 &&
          CLIP_FILES.map((slot) => (
            <ClipPicker
              key={slot}
              slot={slot}
              clips={clips}
              file={files.includes(slot)}
              control={control}
            />
          ))}
      </Group>
    </form>
  );
};

/** Each slot set to the clip the game would guess for it from the names. */
function guess(setValue: UseFormSetValue<FitValues>, clips: readonly string[]): void {
  const guessed = mapClips(clips);
  setValue('clips', Object.fromEntries(CLIP_FILES.map((slot) => [slot, guessed[slot] ?? ''])), SET);
}

interface GroupProps {
  title: string;
  line: string;
  action?: ReactNode;
  children: ReactNode;
}

/** A part of the form, named by its heading. */
const Group: FC<GroupProps> = ({ title, line, action, children }) => {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <h2 id={headingId} className="text-sm font-semibold">
            {title}
          </h2>
          {action}
        </div>
        <p className="text-xs text-muted-foreground">{line}</p>
      </header>
      {children}
    </section>
  );
};

interface SliderProps {
  group: 'look' | 'hold' | 'weapon';
  field: TuningField;
  defaults: FitValues;
  control: Control<FitValues>;
}

/** One number of the form, from its row. */
const Slider: FC<SliderProps> = ({ group, field, defaults, control }) => (
  <SettingSlider<FitValues>
    name={`${group}.${field.key}` as never}
    field={field}
    defaultValue={(defaults[group] as unknown as Record<string, number>)[field.key]}
    control={control}
  />
);

interface ClipPickerProps {
  slot: string;
  clips: readonly string[];
  /** Whether a file of its own (`animations/<slot>.glb`) plays this part: it wins. */
  file: boolean;
  control: Control<FitValues>;
}

/** Which of the model's clips plays `slot`, or none. */
const ClipPicker: FC<ClipPickerProps> = ({ slot, clips, file, control }) => {
  const labelId = useId();

  return (
    <Controller
      name={`clips.${slot}`}
      control={control}
      render={({ field }) => (
        <Field className="gap-1.5">
          <FieldLabel id={labelId}>{slotLabel(slot)}</FieldLabel>
          <Select
            value={field.value === '' ? NO_CLIP : field.value}
            onValueChange={(next) => field.onChange(next === NO_CLIP || next === null ? '' : next)}
          >
            <SelectTrigger aria-labelledby={labelId} className="w-full">
              <SelectValue>
                {(value: string | null) =>
                  !value || value === NO_CLIP ? 'None' : clipLabel(value)
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_CLIP}>None</SelectItem>
              {clips.map((clip) => (
                <SelectItem key={clip} value={clip}>
                  {clipLabel(clip)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {file && (
            <p className="text-xs text-muted-foreground">
              animations/{slot}.glb plays this part: a file of its own wins over the model’s clip.
            </p>
          )}
        </Field>
      )}
    />
  );
};

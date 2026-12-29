import { zodResolver } from '@hookform/resolvers/zod';
import { PlayIcon, PlusIcon, RouteIcon, Trash2Icon } from 'lucide-react';
import {
  type FC,
  type ReactNode,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useState,
} from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import { GAME_LEVEL } from '@/modules/game/infra/content';
import type { Content, LevelDefinition } from '@/modules/game/lib/content';
import { BLOCK_KINDS, type BlockKind } from '@/modules/game/lib/level';
import { type LevelCheck, type LevelProblem, validateLevel } from '@/modules/game/lib/levelChecks';
import type { Dressing } from '@/modules/game/lib/surface';
import { LevelDress } from '@/modules/studio/components/LevelDress';
import { KIND_NAMES, LevelMap, type MapSelection } from '@/modules/studio/components/LevelMap';
import { SettingSlider } from '@/modules/studio/components/SettingSlider';
import {
  type StudioMessageKey,
  useStudioTranslation,
} from '@/modules/studio/hooks/useStudioTranslation';
import {
  type BlockForm,
  blockFormOf,
  blockFormSchema,
  LEVEL_FIELDS,
  type LevelForm,
  lookOfForm,
  levelFormSchema,
  type NewLevelForm,
  newLevelSchemaFor,
} from '@/modules/studio/infra/level.schema';
import {
  addBlock,
  addPatrol,
  type FloorPoint,
  lookOf,
  newLevel,
  removeBlock,
  removePatrol,
  resizeFloor,
  restyleBlock,
  snap,
  withLevel,
} from '@/modules/studio/lib/levelEditor';

/** What "Play here" hands the arena: the level, and an enemy on each of its patrols. */
export interface LevelPlay {
  level: string;
  count: number;
}

export interface LevelTabProps {
  content: Content;
  onChange: (content: Content) => void;
  /** What each level wears, as the workbench has it (`lib/surface.ts`), and what picks it. */
  dressing: Dressing;
  onDress: (dressing: Dressing) => void;
  /** The page's files: a surface's picture is read from its maps' file. */
  store: AssetStore;
  onPlay: (play: LevelPlay) => void;
  /** The level it opens on: the game's, unless told. */
  initialLevel?: string;
}

const ADD_NAMES: Record<BlockKind, StudioMessageKey> = {
  wall: 'workbench.level.add.wall',
  pillar: 'workbench.level.add.pillar',
  barricade: 'workbench.level.add.barricade',
  block: 'workbench.level.add.block',
};

const CHECK_NAMES: Record<LevelCheck, StudioMessageKey> = {
  patrol: 'workbench.level.check.patrol',
  start: 'workbench.level.check.start',
  cover: 'workbench.level.check.cover',
  hiding: 'workbench.level.check.hiding',
  reach: 'workbench.level.check.reach',
  room: 'workbench.level.check.room',
};

/** The level the tab opens on: the one asked for, the game's, or the first. */
function openingLevel(content: Content, wanted?: string): string {
  const ids = content.levels.map(({ id }) => id);
  return [wanted, GAME_LEVEL].find((id) => id !== undefined && ids.includes(id)) ?? ids[0] ?? '';
}

/**
 * The workbench's Level tab: a level from above (`LevelMap`), drawn by hand. Pick a level or make
 * a new one; add walls, pillars, barricades and blocks, drag them about and resize them, give a
 * block a prop, draw the patrols, move the spawn. What `validateLevel` says of it is listed as it
 * is drawn, and marked where it is. "Play here" opens the arena on it as it is drawn; the header's
 * Export and Save to project take it to `content/levels/<id>.json`, as the other tabs' changes.
 */
export const LevelTab: FC<LevelTabProps> = ({
  content,
  onChange,
  dressing,
  onDress,
  store,
  onPlay,
  initialLevel,
}) => {
  const { t } = useStudioTranslation();
  const pickerId = useId();
  const [levelId, setLevelId] = useState(() => openingLevel(content, initialLevel));
  const level = content.levels.find(({ id }) => id === levelId);

  return (
    <div className="grid h-full min-h-0 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_24rem]">
      {level ? (
        <LevelWorkspace
          key={level.id}
          level={level}
          props={content.props}
          onChange={(next) => onChange(withLevel(content, next))}
          onPlay={() => onPlay({ level: level.id, count: level.enemies.length })}
          dress={
            <LevelDress
              level={level.id}
              levels={content.levels.map(({ id }) => id)}
              dressing={dressing}
              onChange={onDress}
              store={store}
            />
          }
        >
          <Field className="gap-1.5">
            <FieldLabel id={pickerId}>{t('workbench.level.pick')}</FieldLabel>
            <Select
              value={levelId}
              onValueChange={(next: string | null) => next && setLevelId(next)}
            >
              <SelectTrigger aria-labelledby={pickerId} className="w-full">
                <SelectValue>
                  {(value: string | null) =>
                    content.levels.find(({ id }) => id === value)?.name ?? value
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {content.levels.map(({ id, name }) => (
                  <SelectItem key={id} value={id}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <NewLevel
            taken={content.levels.map(({ id }) => id)}
            onCreate={(made) => {
              onChange(withLevel(content, made));
              setLevelId(made.id);
            }}
          />
        </LevelWorkspace>
      ) : (
        <p className="p-4 text-sm text-muted-foreground">{t('workbench.level.none')}</p>
      )}
    </div>
  );
};

interface LevelWorkspaceProps {
  level: LevelDefinition;
  props: Content['props'];
  onChange: (level: LevelDefinition) => void;
  onPlay: () => void;
  /** What the level wears, under its settings in the side panel. */
  dress: ReactNode;
  /** The picker and the new level's form, at the top of the side panel. */
  children: ReactNode;
}

/** One level being drawn: the map, its tools, and the side panel. */
const LevelWorkspace: FC<LevelWorkspaceProps> = ({
  level,
  props,
  onChange,
  onPlay,
  dress,
  children,
}) => {
  const { t } = useStudioTranslation();
  const [selection, setSelection] = useState<MapSelection | null>(null);
  const [drawing, setDrawing] = useState<FloorPoint[] | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  // Checked as it is drawn: a few milliseconds, put off while the map is busy.
  const checked = useDeferredValue(level);
  const problems = useMemo(() => validateLevel(checked), [checked]);
  const focusedProblem = focused === null ? null : (problems[focused] ?? null);

  const add = (kind: BlockKind) => {
    // In the middle of the floor: drag it from there.
    const next = addBlock(level, { kind, at: { x: 0, z: 0 } });
    onChange(next);
    setSelection({ kind: 'block', index: next.blocks.length - 1 });
  };
  const finishDrawing = () => {
    if (drawing && drawing.length > 0) {
      const next = addPatrol(level, drawing);
      onChange(next);
      setSelection({ kind: 'patrol', index: next.enemies.length - 1 });
    }
    setDrawing(null);
  };

  return (
    <>
      <section
        aria-label={t('workbench.level.drawing_area')}
        className="flex min-h-0 flex-col gap-3 p-4"
      >
        <div
          role="toolbar"
          aria-label={t('workbench.level.tools')}
          className="flex flex-wrap gap-2"
        >
          {BLOCK_KINDS.map((kind) => (
            <Button
              key={kind}
              variant="outline"
              size="sm"
              disabled={drawing !== null}
              onClick={() => add(kind)}
            >
              <PlusIcon />
              {t(ADD_NAMES[kind])}
            </Button>
          ))}
          {drawing === null ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSelection(null);
                setDrawing([]);
              }}
            >
              <RouteIcon />
              {t('workbench.level.draw_patrol')}
            </Button>
          ) : (
            <>
              <Button size="sm" disabled={drawing.length === 0} onClick={finishDrawing}>
                {t('workbench.level.finish_patrol')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setDrawing(null)}>
                {t('workbench.level.cancel_patrol')}
              </Button>
            </>
          )}
        </div>
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {drawing === null
            ? t('workbench.level.how')
            : t('workbench.level.drawing_hint', { count: drawing.length })}
        </p>
        <div className="flex min-h-0 flex-1 items-start justify-center">
          <LevelMap
            level={level}
            selection={selection}
            problems={problems}
            focused={focusedProblem}
            drawing={drawing}
            onSelect={setSelection}
            onChange={onChange}
            onDrawPoint={({ x, z }) =>
              setDrawing((points) => [...(points ?? []), { x: snap(x), z: snap(z) }])
            }
            onFinishDrawing={finishDrawing}
            onCancelDrawing={() => setDrawing(null)}
          />
        </div>
      </section>
      <aside className="flex min-h-0 flex-col gap-6 overflow-y-auto border-t p-4 lg:border-t-0 lg:border-l">
        <div className="flex flex-col gap-3">{children}</div>
        <div className="flex flex-col gap-1.5">
          <Button onClick={onPlay}>
            <PlayIcon />
            {t('workbench.level.play')}
          </Button>
          <p className="text-xs text-muted-foreground">
            {level.enemies.length === 0
              ? t('workbench.arena.no_patrols')
              : t('workbench.level.play_hint', { count: level.enemies.length })}
          </p>
        </div>
        <LevelSettings level={level} onChange={onChange} />
        {dress}
        <Picked
          level={level}
          props={props}
          selection={selection}
          onChange={onChange}
          onSelect={setSelection}
        />
        <Problems problems={problems} focused={focused} onFocus={setFocused} />
      </aside>
    </>
  );
};

interface NewLevelProps {
  taken: readonly string[];
  onCreate: (level: LevelDefinition) => void;
}

/** A new level: its file's name and its name, then an empty floor to draw on. */
const NewLevel: FC<NewLevelProps> = ({ taken, onCreate }) => {
  const { t } = useStudioTranslation();
  const [open, setOpen] = useState(false);
  const schema = useMemo(() => newLevelSchemaFor(taken), [taken]);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<NewLevelForm>({
    resolver: zodResolver(schema),
    defaultValues: { id: '', name: '' },
  });
  const idField = useId();
  const nameField = useId();

  if (!open) {
    return (
      <Button variant="outline" size="sm" className="self-start" onClick={() => setOpen(true)}>
        <PlusIcon />
        {t('workbench.level.new')}
      </Button>
    );
  }

  return (
    <form
      aria-label={t('workbench.level.new')}
      className="flex flex-col gap-3 rounded-md border p-3"
      onSubmit={handleSubmit((values) => {
        const { id, name } = schema.parse(values);
        onCreate(newLevel({ id, name }));
        reset();
        setOpen(false);
      })}
    >
      <Field className="gap-1.5" data-invalid={Boolean(errors.id)}>
        <FieldLabel htmlFor={idField}>{t('workbench.level.new_id')}</FieldLabel>
        <Input id={idField} autoComplete="off" spellCheck={false} {...register('id')} />
        <FieldDescription>{t('workbench.level.new_id_hint')}</FieldDescription>
        <FieldError errors={[errors.id && { message: t(errors.id.message as StudioMessageKey) }]} />
      </Field>
      <Field className="gap-1.5" data-invalid={Boolean(errors.name)}>
        <FieldLabel htmlFor={nameField}>{t('workbench.level.name')}</FieldLabel>
        <Input id={nameField} autoComplete="off" {...register('name')} />
        <FieldError
          errors={[errors.name && { message: t(errors.name.message as StudioMessageKey) }]}
        />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" size="sm">
          {t('workbench.level.create')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            reset();
            setOpen(false);
          }}
        >
          {t('workbench.level.cancel')}
        </Button>
      </div>
    </form>
  );
};

interface LevelSettingsProps {
  level: LevelDefinition;
  onChange: (level: LevelDefinition) => void;
}

/** The level's name and the size of its floor, applied as they change. */
const LevelSettings: FC<LevelSettingsProps> = ({ level, onChange }) => {
  const { t } = useStudioTranslation();
  const nameField = useId();
  const [start] = useState(level);
  const {
    control,
    register,
    subscribe,
    formState: { errors },
  } = useForm<LevelForm>({
    resolver: zodResolver(levelFormSchema),
    defaultValues: { name: level.name, halfExtent: level.halfExtent },
    mode: 'onChange',
  });

  const report = useEffectEvent((values: unknown) => {
    const parsed = levelFormSchema.safeParse(values);
    if (parsed.success) {
      onChange(resizeFloor({ ...level, name: parsed.data.name }, parsed.data.halfExtent));
    }
  });
  useEffect(
    () => subscribe({ formState: { values: true }, callback: ({ values }) => report(values) }),
    [subscribe],
  );

  return (
    <form
      aria-label={t('workbench.level.settings')}
      className="flex flex-col gap-4"
      onSubmit={(event) => event.preventDefault()}
    >
      <Field className="gap-1.5" data-invalid={Boolean(errors.name)}>
        <FieldLabel htmlFor={nameField}>{t('workbench.level.name')}</FieldLabel>
        <Input id={nameField} autoComplete="off" {...register('name')} />
        <FieldDescription>
          {t('workbench.level.file', { file: `content/levels/${level.id}.json` })}
        </FieldDescription>
        <FieldError
          errors={[errors.name && { message: t(errors.name.message as StudioMessageKey) }]}
        />
      </Field>
      <SettingSlider
        name="halfExtent"
        field={LEVEL_FIELDS.size}
        defaultValue={start.halfExtent}
        control={control}
      />
    </form>
  );
};

interface PickedProps {
  level: LevelDefinition;
  props: Content['props'];
  selection: MapSelection | null;
  onChange: (level: LevelDefinition) => void;
  onSelect: (selection: MapSelection | null) => void;
}

/** What is picked on the map, to change or remove; or how to pick something. */
const Picked: FC<PickedProps> = ({ level, props, selection, onChange, onSelect }) => {
  const { t } = useStudioTranslation();

  if (selection?.kind === 'block' && level.blocks[selection.index]) {
    return (
      <BlockSettings
        key={selection.index}
        level={level}
        index={selection.index}
        props={props}
        onChange={onChange}
        onRemove={() => {
          onSelect(null);
          onChange(removeBlock(level, selection.index));
        }}
      />
    );
  }
  if (selection?.kind === 'patrol' && level.enemies[selection.index]) {
    return (
      <section aria-labelledby="picked-patrol" className="flex flex-col gap-2">
        <h3 id="picked-patrol" className="text-sm font-semibold">
          {t('workbench.level.patrol_label', { number: selection.index })}
        </h3>
        <p className="text-xs text-muted-foreground">
          {t('workbench.level.patrol_points', {
            count: level.enemies[selection.index].patrol.length,
          })}
        </p>
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => {
            onSelect(null);
            onChange(removePatrol(level, selection.index));
          }}
        >
          <Trash2Icon />
          {t('workbench.level.remove_patrol')}
        </Button>
      </section>
    );
  }
  if (selection?.kind === 'spawn') {
    return (
      <section aria-labelledby="picked-spawn" className="flex flex-col gap-2">
        <h3 id="picked-spawn" className="text-sm font-semibold">
          {t('workbench.level.spawn')}
        </h3>
        <p className="text-xs text-muted-foreground">{t('workbench.level.spawn_hint')}</p>
      </section>
    );
  }

  return <p className="text-xs text-muted-foreground">{t('workbench.level.nothing_picked')}</p>;
};

/** The prop picker's value for none (the box itself): no prop's id has brackets. */
const NO_PROP = '(none)';

interface BlockSettingsProps {
  level: LevelDefinition;
  index: number;
  props: Content['props'];
  onChange: (level: LevelDefinition) => void;
  onRemove: () => void;
}

/** The block picked: its kind, its prop, a plain block's height. Applied as they change. */
const BlockSettings: FC<BlockSettingsProps> = ({ level, index, props, onChange, onRemove }) => {
  const { t } = useStudioTranslation();
  const kindField = useId();
  const propField = useId();
  const picked = level.blocks[index];
  const [start] = useState(() => blockFormOf(lookOf(picked)));
  const { control, subscribe } = useForm<BlockForm>({
    resolver: zodResolver(blockFormSchema),
    defaultValues: start,
    mode: 'onChange',
  });
  const kind = useWatch({ control, name: 'kind' });

  const report = useEffectEvent((values: unknown) => {
    const parsed = blockFormSchema.safeParse(values);
    if (parsed.success) {
      onChange(restyleBlock(level, { index, look: lookOfForm(parsed.data) }));
    }
  });
  useEffect(
    () => subscribe({ formState: { values: true }, callback: ({ values }) => report(values) }),
    [subscribe],
  );

  return (
    <section aria-labelledby={`${kindField}-title`} className="flex flex-col gap-4">
      <h3 id={`${kindField}-title`} className="text-sm font-semibold">
        {t('workbench.level.block_title', { kind: t(KIND_NAMES[picked.kind]), number: index })}
      </h3>
      <form className="flex flex-col gap-4" onSubmit={(event) => event.preventDefault()}>
        <Controller
          name="kind"
          control={control}
          render={({ field }) => (
            <Field className="gap-1.5">
              <FieldLabel id={kindField}>{t('workbench.level.kind')}</FieldLabel>
              <Select
                value={field.value}
                onValueChange={(next: BlockKind | null) => next && field.onChange(next)}
              >
                <SelectTrigger aria-labelledby={kindField} className="w-full">
                  <SelectValue>
                    {(value: BlockKind | null) => (value ? t(KIND_NAMES[value]) : '')}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {BLOCK_KINDS.map((each) => (
                    <SelectItem key={each} value={each}>
                      {t(KIND_NAMES[each])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>{t('workbench.level.kind_hint')}</FieldDescription>
            </Field>
          )}
        />
        <Controller
          name="prop"
          control={control}
          render={({ field }) => (
            <Field className="gap-1.5">
              <FieldLabel id={propField}>{t('workbench.level.prop')}</FieldLabel>
              <Select
                value={field.value === '' ? NO_PROP : field.value}
                onValueChange={(next: string | null) =>
                  field.onChange(next === null || next === NO_PROP ? '' : next)
                }
              >
                <SelectTrigger aria-labelledby={propField} className="w-full">
                  <SelectValue>
                    {(value: string | null) =>
                      !value || value === NO_PROP
                        ? t('workbench.level.no_prop')
                        : (props.find(({ id }) => id === value)?.label ?? value)
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_PROP}>{t('workbench.level.no_prop')}</SelectItem>
                  {props.map(({ id, label }) => (
                    <SelectItem key={id} value={id}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>
                {props.length === 0
                  ? t('workbench.level.no_props')
                  : t('workbench.level.prop_hint')}
              </FieldDescription>
            </Field>
          )}
        />
        {kind === 'block' && (
          <SettingSlider
            name="height"
            field={LEVEL_FIELDS.height}
            defaultValue={start.height}
            control={control}
          />
        )}
      </form>
      <Button variant="outline" size="sm" className="self-start" onClick={onRemove}>
        <Trash2Icon />
        {t('workbench.level.remove_block')}
      </Button>
    </section>
  );
};

interface ProblemsProps {
  problems: readonly LevelProblem[];
  focused: number | null;
  onFocus: (index: number | null) => void;
}

/** What `validateLevel` says, as it is drawn: pick one to see only its marks on the map. */
const Problems: FC<ProblemsProps> = ({ problems, focused, onFocus }) => {
  const { t } = useStudioTranslation();

  return (
    <section aria-labelledby="level-problems" className="flex flex-col gap-2">
      <h3 id="level-problems" className="text-sm font-semibold">
        {t('workbench.level.problems', { count: problems.length })}
      </h3>
      {problems.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t('workbench.level.no_problems')}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {problems.map((problem, index) => (
            <li key={`${problem.check}-${problem.message}`}>
              <button
                type="button"
                aria-pressed={focused === index}
                className={cn(
                  'w-full rounded-md border px-2.5 py-2 text-left text-xs transition-colors hover:bg-muted',
                  focused === index && 'border-destructive bg-destructive/10',
                )}
                onClick={() => onFocus(focused === index ? null : index)}
              >
                <span className="font-medium text-destructive">
                  {t(CHECK_NAMES[problem.check])}
                </span>{' '}
                {/* The checks' reports are not translated: the tests and the scripts read them. */}
                <span lang="en">{problem.message}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

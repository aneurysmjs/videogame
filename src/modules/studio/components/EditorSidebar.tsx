import { zodResolver } from '@hookform/resolvers/zod';
import {
  BotIcon,
  CrosshairIcon,
  DroneIcon,
  PersonStandingIcon,
  RotateCcwIcon,
  XIcon,
} from 'lucide-react';
import {
  type FC,
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { type Control, Controller, useForm, useWatch } from 'react-hook-form';
import { Trans } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { createLatest, type Latest } from '@/lib/createLatest';
import { cn } from '@/lib/utils';
import { type AssetStore, createAssetStore } from '@/modules/game/infra/assetStore';
import {
  type CharacterModel,
  characterAnimationsPath,
  characterFileSize,
  characterModel,
  characterModelPath,
  type EnemyModels,
  enemyModelsOf,
} from '@/modules/game/infra/characterModels';
import { CONTENT, DEFAULT_TUNING } from '@/modules/game/infra/content';
import { DEFAULT_LOOK, LOOK_DEFINITION } from '@/modules/game/infra/look';
import { SOUND_FILES } from '@/modules/game/infra/soundFiles';
import { tuningSchema } from '@/modules/game/infra/tuning.schema';
import { rosterOf } from '@/modules/game/lib/content';
import { settingsReadBy } from '@/modules/game/lib/drones';
import { type EnemyType, spawnPercents } from '@/modules/game/lib/enemies';
import { BLAST_FALLOFFS, type BlastFalloff } from '@/modules/game/lib/explosions';
import type { Look } from '@/modules/game/lib/look';
import { DEFAULT_RENDERER, type RendererChoice } from '@/modules/game/lib/renderer';
import {
  type Tuning,
  TUNING_FIELDS,
  WEAPON_GROUPS,
  type WeaponGroup,
} from '@/modules/game/lib/tuning';
import { carriersOf, findWeapon, weaponCategory } from '@/modules/game/lib/weaponRegistry';
import { ContentActions, type SaveContent } from '@/modules/studio/components/ContentActions';
import { DraftStatus } from '@/modules/studio/components/DraftStatus';
import { ResetButton, Section } from '@/modules/studio/components/EditorSection';
import { EnemySoundsPanel } from '@/modules/studio/components/EnemySoundsPanel';
import { LookSection } from '@/modules/studio/components/LookSection';
import { ModelPreview } from '@/modules/studio/components/ModelPreview';
import { RendererSection } from '@/modules/studio/components/RendererSection';
import { ResizeHandle } from '@/modules/studio/components/ResizeHandle';
import { TuningPanel } from '@/modules/studio/components/TuningPanel';
import {
  STUDIO_NAMESPACE,
  type StudioMessageKey,
  useStudioTranslation,
} from '@/modules/studio/hooks/useStudioTranslation';
import type { DraftSaveStatus } from '@/modules/studio/hooks/useTuningDraftSaver';
import { characterLabel } from '@/modules/studio/lib/characterLabel';
import { contentChanges, lookChanges, tunedContent } from '@/modules/studio/lib/contentDiff';
import { EDITOR_WIDTH } from '@/modules/studio/lib/editorWidth';

interface EditorSidebarProps {
  id?: string;
  /**
   * Each character's model, by her id, shown in their section when she is picked; `null` or none
   * while there is none (the capsule).
   */
  characterModels?: Readonly<Record<string, CharacterModel | null>>;
  /** Each type of enemy's model, shown when that type is picked; none: it is a robot. */
  enemyModels?: Partial<EnemyModels>;
  /**
   * Where the model previews' files come from: the game's store, so opening a preview fetches
   * nothing the game already has. Keep it the same object from render to render.
   */
  assets?: AssetStore;
  /** The recordings an enemy can be given (file name → url): those in `assets/sounds/`. */
  soundFiles?: Record<string, string>;
  /**
   * Where the sliders start: read once, as the sidebar mounts. A new one after that draws nothing
   * (the game's view hands it the game's tuning, new after every change the sidebar reports).
   */
  initialTuning?: Tuning;
  /** Called with every valid change, as the sliders move. */
  onTuningChange: (tuning: Tuning) => void;
  /**
   * Where the look's sliders start (`LookSection`): read once, as the sidebar mounts. The
   * project's (`content/look.json`) by default.
   */
  initialLook?: Look;
  /** Called with every valid change of the look. Keep it the same from render to render. */
  onLookChange?: (look: Look) => void;
  /**
   * Whether the game is drawn as it was before it had a look, to compare (`LookSection`), and
   * what its switch calls. Off, and nothing called, by default.
   */
  asItWas?: boolean;
  onAsItWas?: (asItWas: boolean) => void;
  /**
   * Which renderer of three.js draws the game, and what a pick of another calls
   * (`RendererSection`). Without `onRendererChange` the section is not shown. Keep it the same
   * from render to render.
   */
  renderer?: RendererChoice;
  onRendererChange?: (renderer: RendererChoice) => void;
  /**
   * The render scale the admin set, `null` for the tier's own, and what another calls once its
   * slider is let go of (`RendererSection`). Without `onRenderScaleChange` it has no slider.
   */
  renderScale?: number | null;
  onRenderScaleChange?: (renderScale: number | null) => void;
  /** Writes what differs from the project's files into them: given only under `pnpm dev`. */
  onSave?: SaveContent;
  /** How saving the draft on the admin's account is going: nothing said without one. */
  draftStatus?: DraftSaveStatus;
  /** How wide it is, in pixels. */
  width?: number;
  /** Called as its edge is dragged (or moved with the arrow keys) with the new width. */
  onWidthChange?: (width: number) => void;
  onClose: () => void;
  className?: string;
}

type Reset = (
  path:
    | 'characters'
    | `characters.${string}`
    | 'drones'
    | `drones.${string}`
    | 'enemies'
    | `enemies.${EnemyType}`
    | 'weapons'
    | `weapons.${string}`,
) => void;

/** Every type of enemy, in order, by its id: the editor shows what the definitions say. */
const ENEMY_DEFINITIONS = new Map(CONTENT.enemies.map((definition) => [definition.id, definition]));
/** Every character, in order, by her id: likewise. */
const CHARACTER_DEFINITIONS = new Map(
  CONTENT.characters.map((definition) => [definition.id, definition]),
);
/** Every type of drone, in order, by its id: likewise. */
const DRONE_DEFINITIONS = new Map(CONTENT.drones.map((definition) => [definition.id, definition]));

/**
 * The shipped models, found once. Never in a default parameter: that would be a new object on
 * every render, and a preview given a new model starts again (each hit the player takes draws
 * the game view, and this, again: the preview flickered and restarted).
 */
const CHARACTER_MODELS = Object.fromEntries(
  CONTENT.characters.map(({ id, model }) => [id, characterModel(model)]),
);
const ENEMY_MODELS = enemyModelsOf(CONTENT.enemies);
/** What a callback the sidebar was not given does. Made once: a memoized section's prop. */
const NOTHING = () => {};

/** A store of its own, for an editor shown with no game (the game view gives its). */
const OWN_ASSETS = createAssetStore({ sizeOf: characterFileSize });

/** How a path is shown in the notes on the models: the `<model>` and `<animations>` of their text. */
const PATH = <code className="break-all text-foreground" />;

/** How a type of enemy is named in the editor: its definition's `label` (data: never translated). */
function enemyTypeLabel(type: EnemyType): string {
  return ENEMY_DEFINITIONS.get(type)?.label ?? type;
}

/** How a type of drone is named in the editor: its definition's `label` (data: never translated). */
function droneName(id: string): string {
  return DRONE_DEFINITIONS.get(id)?.label ?? id;
}

/**
 * Each type of drone's settings that none of its capabilities read (`settingsReadBy`), by its id:
 * the sliders its part of the Drones section leaves out. Made once, so a type's panel is given the
 * same list each time.
 */
const DRONE_OMITS: ReadonlyMap<string, readonly string[]> = new Map(
  CONTENT.drones.map((definition) => {
    const read = settingsReadBy(definition);

    return [
      definition.id,
      TUNING_FIELDS.drones.map(({ key }) => key).filter((key) => !read.has(key)),
    ];
  }),
);

/** How a character is named in the editor: her definition's `label` (data: never translated). */
function characterName(id: string): string {
  return CHARACTER_DEFINITIONS.get(id)?.label ?? id;
}

/** How a weapon is named in the editor: its definition's `label` (data: never translated). */
function weaponLabel(id: string): string {
  return findWeapon(CONTENT.weapons, id)?.label ?? id;
}

/** Whether every setting in `values` is its default, however deep the group, lists included. */
function atDefaults(values: unknown, defaults: unknown): boolean {
  if (typeof defaults !== 'object' || defaults === null) {
    return values === defaults;
  }
  if (Array.isArray(defaults) && (!Array.isArray(values) || values.length !== defaults.length)) {
    return false;
  }

  return Object.entries(defaults).every(([key, value]) =>
    atDefaults((values as Record<string, unknown> | undefined)?.[key], value),
  );
}

/**
 * The editor: a sidebar beside the game with its settings, one section per group, one after
 * another, and an edge to drag to make it wider or narrower. A form like any other
 * (react-hook-form, checked by `tuningSchema`), except that it never submits: every valid change
 * is reported as it happens, so the game changes while you watch.
 *
 * Memoized, and given stable props by the game view: what happens in the game (a hit, a robot
 * down, the HUD) never draws it again, so nothing in it (a model preview, an open list, a drag)
 * is disturbed by play. Keep its props stable: a callback made in render undoes this.
 *
 * A change draws only what reads it: the slider moved, its section's header (whether it can be
 * reset), and what differs from the project's files. The sidebar itself keeps no state a
 * change sets, and its sections and panels are memoized too, given stable props: a section added
 * without `memo`, or given an object made in render, is drawn again on every change.
 */
export const EditorSidebar = memo<EditorSidebarProps>(function EditorSidebar({
  id,
  characterModels = CHARACTER_MODELS,
  enemyModels = ENEMY_MODELS,
  assets = OWN_ASSETS,
  soundFiles = SOUND_FILES,
  initialTuning = DEFAULT_TUNING,
  onTuningChange,
  initialLook = DEFAULT_LOOK,
  onLookChange = NOTHING,
  asItWas = false,
  onAsItWas = NOTHING,
  renderer = DEFAULT_RENDERER,
  onRendererChange,
  renderScale = null,
  onRenderScaleChange,
  onSave,
  draftStatus,
  width = EDITOR_WIDTH.initial,
  onWidthChange = () => {},
  onClose,
  className,
}) {
  const { t } = useStudioTranslation();
  const { control, subscribe, setValue } = useForm<Tuning>({
    resolver: zodResolver(tuningSchema),
    defaultValues: initialTuning,
    mode: 'onChange',
  });

  /**
   * The latest valid settings: what Export and Save take to the project's files. Kept outside
   * React's state, so a change draws only `TuningChanges`, which reads it, and not the sidebar.
   */
  const [valid] = useState(() => createLatest(initialTuning));

  const report = useEffectEvent((values: unknown) => {
    const parsed = tuningSchema.safeParse(values);

    if (parsed.success) {
      valid.set(parsed.data);
      onTuningChange(parsed.data);
    }
  });

  useEffect(
    () => subscribe({ formState: { values: true }, callback: ({ values }) => report(values) }),
    [subscribe],
  );

  /** The latest valid look, as `valid` is the latest tuning: what Export and Save take. */
  const [validLook] = useState(() => createLatest(initialLook));
  const reportLook = useCallback(
    (look: Look) => {
      validLook.set(look);
      onLookChange(look);
    },
    [validLook, onLookChange],
  );

  // The enemies' resets put back their sounds too: every type's, or the picked type's. The
  // weapons', every part of a weapon (its magazine, recoil, rockets, grenades): every weapon's, or
  // the picked one's. The drones', the squad too, or the picked type only.
  const reset = useCallback<Reset>(
    (path) => {
      const [group, type] = path.split('.') as [
        'characters' | 'drones' | 'enemies' | 'weapons',
        string?,
      ];
      const options = { shouldDirty: true, shouldValidate: true };

      if (group === 'weapons') {
        for (const part of WEAPON_GROUPS) {
          if (type === undefined) {
            setValue(part, DEFAULT_TUNING[part] as never, options);
          } else if (DEFAULT_TUNING[part][type]) {
            setValue(`${part}.${type}`, DEFAULT_TUNING[part][type] as never, options);
          }
        }
      } else if (group === 'characters' && type !== undefined) {
        setValue(`characters.${type}`, DEFAULT_TUNING.characters[type], options);
      } else if (group === 'drones' && type !== undefined) {
        setValue(`drones.${type}`, DEFAULT_TUNING.drones[type], options);
      } else if (group === 'drones') {
        setValue('drones', DEFAULT_TUNING.drones, options);
        setValue('squad', DEFAULT_TUNING.squad, options);
      } else if (group !== 'enemies') {
        setValue(group, DEFAULT_TUNING[group] as never, options);
      } else if (type === undefined) {
        setValue('enemies', DEFAULT_TUNING.enemies, options);
        setValue('enemySounds', DEFAULT_TUNING.enemySounds, options);
      } else {
        setValue(`enemies.${type}`, DEFAULT_TUNING.enemies[type], options);
        setValue(`enemySounds.${type}`, DEFAULT_TUNING.enemySounds[type], options);
      }
    },
    [setValue],
  );

  return (
    <aside
      id={id}
      aria-label={t('editor.label')}
      style={{ width }}
      // Never wider than leaves the game its room, even when the window shrinks after a drag.
      className={cn(
        'relative flex max-w-[calc(100vw-320px)] min-w-[260px] flex-col border-l bg-background text-foreground',
        className,
      )}
    >
      <ResizeHandle width={width} onResize={onWidthChange} />
      <header className="flex items-start justify-between gap-2 border-b p-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-semibold">{t('editor.title')}</h2>
          <p className="text-xs text-muted-foreground">{t('editor.description')}</p>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label={t('editor.close')} onClick={onClose}>
          <XIcon />
        </Button>
      </header>
      <div className="border-b px-4 py-3">
        <TuningChanges valid={valid} look={validLook} onSave={onSave} />
        <DraftStatus status={draftStatus} className="mt-2" />
      </div>
      {/* One section after another, in one scroll: each header stays in view over its settings. */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <LookSection
          initialLook={initialLook}
          onLookChange={reportLook}
          asItWas={asItWas}
          onAsItWas={onAsItWas}
        />
        {onRendererChange && (
          <RendererSection
            renderer={renderer}
            onRendererChange={onRendererChange}
            renderScale={renderScale}
            onRenderScaleChange={onRenderScaleChange}
          />
        )}
        <CharactersSection
          control={control}
          models={characterModels}
          assets={assets}
          onReset={reset}
        />
        <DronesSection control={control} onReset={reset} />
        <EnemiesSection
          control={control}
          models={enemyModels}
          assets={assets}
          soundFiles={soundFiles}
          onReset={reset}
        />
        <WeaponsSection control={control} onReset={reset} />
      </div>
    </aside>
  );
}, samePropsButWhereItStarts);

/**
 * `memo`'s own comparison, but for `initialTuning` and `initialLook`: each is read only as the
 * sidebar mounts, so a new one (after every change, from the game's view) is no reason to draw it
 * again.
 */
function samePropsButWhereItStarts(prev: EditorSidebarProps, next: EditorSidebarProps): boolean {
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]) as Set<
    keyof EditorSidebarProps
  >;
  keys.delete('initialTuning');
  keys.delete('initialLook');

  return [...keys].every((key) => Object.is(prev[key], next[key]));
}

// Made once, so a memoized section is given the same element every time.
const CHARACTER_ICON = <PersonStandingIcon />;
const DRONES_ICON = <DroneIcon />;
const ENEMIES_ICON = <BotIcon />;
const WEAPONS_ICON = <CrosshairIcon />;

interface TuningChangesProps {
  valid: Latest<Tuning>;
  look: Latest<Look>;
  onSave?: SaveContent;
}

/**
 * What differs from the project's files, and Export and Save: the one part that reads `valid` and
 * the latest look. The look's file comes last, after the content's.
 */
const TuningChanges: FC<TuningChangesProps> = ({ valid, look: validLook, onSave }) => {
  const tuning = useSyncExternalStore(valid.subscribe, valid.get);
  const look = useSyncExternalStore(validLook.subscribe, validLook.get);
  const changes = useMemo(
    () => [
      ...contentChanges(CONTENT, tunedContent(CONTENT, tuning)),
      ...lookChanges(LOOK_DEFINITION, look),
    ],
    [tuning, look],
  );

  return <ContentActions changes={changes} onSave={onSave} />;
};

interface DronesSectionProps {
  control: Control<Tuning>;
  onReset: Reset;
}

/**
 * The drones: first what the whole squad shares (the gap between turns; how many fly, and of
 * which types, is her loadout's), then each type of drone, picked as a character is. With one type
 * there is nothing to pick, and no picker. A type shows the sliders its capabilities read
 * (`settingsReadBy`): the Sentinel its lap and range, the Medic its repair.
 * The header's reset puts back the squad and every type; the one beside the picker, the picked
 * type only.
 */
const DronesSection = memo<DronesSectionProps>(function DronesSection({ control, onReset }) {
  const { t } = useStudioTranslation();
  const [id, setId] = useState(CONTENT.drones[0].id);
  const pickerId = useId();
  const drones = useWatch({ control, name: 'drones' });
  const squad = useWatch({ control, name: 'squad' });

  return (
    <Section
      title={t('editor.drones.title')}
      description={t('editor.drones.description')}
      icon={DRONES_ICON}
      pristine={
        atDefaults(squad, DEFAULT_TUNING.squad) && atDefaults(drones, DEFAULT_TUNING.drones)
      }
      onReset={() => onReset('drones')}
    >
      <TuningPanel group="squad" control={control} />
      {CONTENT.drones.length > 1 && (
        <Field className="gap-1.5">
          <FieldLabel id={pickerId}>{t('editor.drones.pick')}</FieldLabel>
          <div className="flex items-center gap-1">
            <Select value={id} onValueChange={(next) => next && setId(next)}>
              <SelectTrigger aria-labelledby={pickerId} className="w-full">
                <SelectValue>
                  {(value: string | null) => (value ? droneName(value) : '')}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {CONTENT.drones.map(({ id: each }) => (
                  <SelectItem key={each} value={each}>
                    {droneName(each)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <ResetButton
              label={t('editor.drones.reset_picked', { drone: droneName(id) })}
              disabled={atDefaults(drones[id], DEFAULT_TUNING.drones[id])}
              onClick={() => onReset(`drones.${id}`)}
            />
          </div>
        </Field>
      )}
      {/*
        Keyed by the type: its sliders are another type's settings, not these ones moving. Only
        those its capabilities read: an orbiter's lap, a shooter's range, a Medic's repair.
      */}
      <TuningPanel key={id} group="drones" type={id} control={control} omit={DRONE_OMITS.get(id)} />
    </Section>
  );
});

interface CharactersSectionProps {
  control: Control<Tuning>;
  models: Readonly<Record<string, CharacterModel | null>>;
  assets: AssetStore;
  onReset: Reset;
}

/**
 * Every character in one section, as the types of enemy are: pick a character, and her model and
 * settings show below. With one character there is nothing to pick, and no picker. The header's
 * reset puts back every character; the one beside the picker, the picked character only.
 */
const CharactersSection = memo<CharactersSectionProps>(function CharactersSection({
  control,
  models,
  assets,
  onReset,
}) {
  const { t } = useStudioTranslation();
  const [id, setId] = useState(CONTENT.characters[0].id);
  const pickerId = useId();
  const characters = useWatch({ control, name: 'characters' });
  const name = characterName(id);

  return (
    <Section
      title={t('editor.character.title')}
      description={t('editor.character.description')}
      icon={CHARACTER_ICON}
      pristine={atDefaults(characters, DEFAULT_TUNING.characters)}
      onReset={() => onReset('characters')}
    >
      {CONTENT.characters.length > 1 && (
        <Field className="gap-1.5">
          <FieldLabel id={pickerId}>{t('editor.character.pick')}</FieldLabel>
          <div className="flex items-center gap-1">
            <Select value={id} onValueChange={(next) => next && setId(next)}>
              <SelectTrigger aria-labelledby={pickerId} className="w-full">
                <SelectValue>
                  {(value: string | null) => (value ? characterName(value) : '')}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {CONTENT.characters.map(({ id: each }) => (
                  <SelectItem key={each} value={each}>
                    {characterName(each)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <ResetButton
              label={t('editor.character.reset_picked', { character: name })}
              disabled={atDefaults(characters[id], DEFAULT_TUNING.characters[id])}
              onClick={() => onReset(`characters.${id}`)}
            />
          </div>
        </Field>
      )}
      <ModelNote
        model={models[id] ?? null}
        assets={assets}
        name={CHARACTER_DEFINITIONS.get(id)?.model ?? id}
        turn={`characters.${id}.turn`}
        without={t('editor.character.no_model')}
        control={control}
      />
      {/* Keyed by the character: her sliders are another's settings, not these ones moving. */}
      <TuningPanel key={id} group="characters" type={id} control={control} />
    </Section>
  );
});

/**
 * Every type of enemy in one section, however many there are: pick a type (each with the share
 * of enemies that spawn as it), and its model and settings show below. The header's reset puts
 * back every type; the one beside the picker, the picked type only.
 */
const EnemiesSection = memo<{
  control: Control<Tuning>;
  models: Partial<EnemyModels>;
  assets: AssetStore;
  soundFiles: Record<string, string>;
  onReset: Reset;
}>(function EnemiesSection({ control, models, assets, soundFiles, onReset }) {
  const { t } = useStudioTranslation();
  const [type, setType] = useState<EnemyType>(CONTENT.enemies[0].id);
  const pickerId = useId();
  const enemies = useWatch({ control, name: 'enemies' });
  const sounds = useWatch({ control, name: 'enemySounds' });
  const percents = spawnPercents(rosterOf(CONTENT, { ...DEFAULT_TUNING, enemies }));
  const label = enemyTypeLabel(type);

  return (
    <Section
      title={t('editor.enemies.title')}
      description={t('editor.enemies.description')}
      icon={ENEMIES_ICON}
      pristine={
        atDefaults(enemies, DEFAULT_TUNING.enemies) &&
        atDefaults(sounds, DEFAULT_TUNING.enemySounds)
      }
      onReset={() => onReset('enemies')}
    >
      <Field className="gap-1.5">
        <FieldLabel id={pickerId}>{t('editor.enemies.type')}</FieldLabel>
        <div className="flex items-center gap-1">
          <Select value={type} onValueChange={(next) => next && setType(next as EnemyType)}>
            <SelectTrigger aria-labelledby={pickerId} className="w-full">
              <SelectValue>
                {(value: EnemyType | null) => (value ? enemyTypeLabel(value) : '')}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {CONTENT.enemies.map(({ id: each }) => (
                <SelectItem key={each} value={each}>
                  <span className="flex-1">{enemyTypeLabel(each)}</span>{' '}
                  <span className="text-muted-foreground tabular-nums">{percents[each]}%</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <ResetButton
            label={t('editor.enemies.reset_type', { type: label })}
            disabled={
              atDefaults(enemies[type], DEFAULT_TUNING.enemies[type]) &&
              atDefaults(sounds[type], DEFAULT_TUNING.enemySounds[type])
            }
            onClick={() => onReset(`enemies.${type}`)}
          />
        </div>
        <p className="text-xs text-muted-foreground tabular-nums">
          {t('editor.enemies.spawn_share', { percent: percents[type], type: label })}
        </p>
      </Field>
      <ModelNote
        model={models[type] ?? null}
        assets={assets}
        name={ENEMY_DEFINITIONS.get(type)?.model ?? type}
        turn={`enemies.${type}.turn`}
        without={t('editor.enemies.no_model', { type: label })}
        control={control}
      />
      {/* Keyed by the type: its sliders are another type's settings, not these ones moving. */}
      <TuningPanel key={type} group="enemies" type={type} control={control} />
      <EnemySoundsPanel key={`${type}-sounds`} type={type} control={control} files={soundFiles} />
    </Section>
  );
});

interface WeaponsSectionProps {
  control: Control<Tuning>;
  onReset: Reset;
}

/**
 * Every weapon in one section, as the enemies are: pick a weapon, see who carries it, and change
 * what its shots do, and a launcher's rockets. The header's reset puts back every weapon; the one
 * beside the picker, the picked weapon only. Which weapon a character carries is a line of its
 * file, not a setting.
 */
const WeaponsSection = memo<WeaponsSectionProps>(function WeaponsSection({ control, onReset }) {
  const { t, i18n } = useStudioTranslation();
  const [weapon, setWeapon] = useState(CONTENT.weapons[0]?.id ?? '');
  const pickerId = useId();
  const groups = useWatch({ control, name: [...WEAPON_GROUPS] });
  /** Each of the weapons' groups as the form has it now. */
  const parts = WEAPON_GROUPS.map((group, index) => ({ group, values: groups[index] }));
  const label = weaponLabel(weapon);
  /**
   * What the picked weapon fires (the registry's): a hitscan weapon's shots have no speed, unless
   * a type of enemy carries it too, whose shots fly at it (`enemyWeaponProblems`).
   */
  const picked = findWeapon(CONTENT.weapons, weapon);
  const category = picked && weaponCategory(picked);
  const nothingFlies =
    category === 'hitscan' && !CONTENT.enemies.some((each) => each.weapon === weapon);
  const carriers = carriersOf(CONTENT, weapon).map((id) =>
    CHARACTER_DEFINITIONS.has(id)
      ? (characterLabel(CONTENT, id) ?? t('editor.weapons.you'))
      : DRONE_DEFINITIONS.has(id)
        ? droneName(id)
        : enemyTypeLabel(id),
  );

  if (CONTENT.weapons.length === 0) {
    return null;
  }

  return (
    <Section
      title={t('editor.weapons.title')}
      description={t('editor.weapons.description')}
      icon={WEAPONS_ICON}
      pristine={parts.every(({ group, values }) => atDefaults(values, DEFAULT_TUNING[group]))}
      onReset={() => onReset('weapons')}
    >
      <Field className="gap-1.5">
        <FieldLabel id={pickerId}>{t('editor.weapons.weapon')}</FieldLabel>
        <div className="flex items-center gap-1">
          <Select value={weapon} onValueChange={(next) => next && setWeapon(next)}>
            <SelectTrigger aria-labelledby={pickerId} className="w-full">
              <SelectValue>
                {(value: string | null) => (value ? weaponLabel(value) : '')}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {CONTENT.weapons.map(({ id: each }) => (
                <SelectItem key={each} value={each}>
                  {weaponLabel(each)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <ResetButton
            label={t('editor.weapons.reset_weapon', { weapon: label })}
            disabled={parts.every(
              ({ group, values }) =>
                DEFAULT_TUNING[group][weapon] === undefined ||
                atDefaults(values[weapon], DEFAULT_TUNING[group][weapon]),
            )}
            onClick={() => onReset(`weapons.${weapon}`)}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          {carriers.length > 0
            ? t('editor.weapons.carried_by', {
                carriers: new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(
                  carriers,
                ),
              })
            : t('editor.weapons.carried_by_none')}
        </p>
      </Field>
      {/* Keyed by the weapon: its sliders are another weapon's settings, not these ones moving.
          None for a beam: it fires no shots, so there is nothing of its shots to tune. No speed
          for a hitscan weapon no enemy carries: its shots hit at once, and nothing flies. */}
      {DEFAULT_TUNING.weapons[weapon] !== undefined && (
        <TuningPanel
          key={weapon}
          group="weapons"
          type={weapon}
          control={control}
          omit={nothingFlies ? HITSCAN_OMITS : undefined}
        />
      )}
      {PARTS.filter(({ group }) => DEFAULT_TUNING[group][weapon] !== undefined).map(
        ({ group, title }) => (
          <WeaponPart
            key={`${weapon}-${group}`}
            group={group}
            weapon={weapon}
            title={t(title)}
            control={control}
          />
        ),
      )}
    </Section>
  );
});

/** What a hitscan weapon's shots do of what every weapon's may: no speed, where none flies. */
const HITSCAN_OMITS: readonly string[] = ['speed'];

/** A part a weapon may have under its own sliders, and its heading. */
interface WeaponPartRow {
  group: Exclude<WeaponGroup, 'weapons'>;
  title: StudioMessageKey;
}

/** The parts a weapon may have under its own sliders, in order. */
const PARTS: readonly WeaponPartRow[] = [
  { group: 'fires', title: 'editor.weapons.fire' },
  { group: 'charges', title: 'editor.weapons.charge' },
  { group: 'hitscans', title: 'editor.weapons.hitscan' },
  { group: 'magazines', title: 'editor.weapons.magazine' },
  { group: 'heats', title: 'editor.weapons.heat' },
  { group: 'recoils', title: 'editor.weapons.recoil' },
  { group: 'handlings', title: 'editor.weapons.handling' },
  { group: 'aims', title: 'editor.weapons.aim' },
  { group: 'scopes', title: 'editor.weapons.scope' },
  { group: 'switches', title: 'editor.weapons.switch' },
  { group: 'launchers', title: 'editor.weapons.rockets' },
  { group: 'salvos', title: 'editor.weapons.salvo' },
  { group: 'grenades', title: 'editor.weapons.grenades' },
  { group: 'blasts', title: 'editor.weapons.blast' },
  { group: 'shrapnels', title: 'editor.weapons.shrapnel' },
  { group: 'throws', title: 'editor.weapons.throw' },
  { group: 'plants', title: 'editor.weapons.plant' },
];

interface WeaponPartProps {
  group: Exclude<WeaponGroup, 'weapons'>;
  weapon: string;
  title: string;
  control: Control<Tuning>;
}

/** One part of a weapon's settings (its magazine, its recoil, its rockets…), under a heading. */
const WeaponPart = memo<WeaponPartProps>(function WeaponPart({ group, weapon, title, control }) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4 border-t pt-4">
      <h4 id={headingId} className="text-sm font-semibold">
        {title}
      </h4>
      <TuningPanel group={group} type={weapon} control={control} />
      {group === 'blasts' && <FalloffPicker weapon={weapon} control={control} />}
    </section>
  );
});

/** Each curve a blast may fall by, as a key of the locale files. */
const FALLOFF_LABELS: Record<BlastFalloff, StudioMessageKey> = {
  linear: 'editor.weapons.falloff_linear',
  quadratic: 'editor.weapons.falloff_quadratic',
};

interface FalloffPickerProps {
  weapon: string;
  control: Control<Tuning>;
}

/** The curve a blast falls by past its inner radius: a word, so it is picked, not slid. */
const FalloffPicker: FC<FalloffPickerProps> = ({ weapon, control }) => {
  const { t } = useStudioTranslation();
  const labelId = useId();

  return (
    <Controller
      name={`blasts.${weapon}.falloff`}
      control={control}
      render={({ field }) => (
        <Field className="gap-1.5">
          <FieldLabel id={labelId}>{t('editor.weapons.falloff')}</FieldLabel>
          <Select value={field.value} onValueChange={(next) => next && field.onChange(next)}>
            <SelectTrigger aria-labelledby={labelId} className="w-full">
              <SelectValue>
                {(value: BlastFalloff | null) => (value ? t(FALLOFF_LABELS[value]) : '')}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {BLAST_FALLOFFS.map((each) => (
                <SelectItem key={each} value={each}>
                  {t(FALLOFF_LABELS[each])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
    />
  );
};

/**
 * A character's model, in 3D, turned as its "Turn the model" setting (`turn`) turns it, and where
 * its file is. Without one: where a model goes (`name`), and what is drawn instead (`without`).
 */
const ModelNote = memo<{
  model: CharacterModel | null;
  assets: AssetStore;
  name: string;
  turn: `characters.${string}.turn` | `enemies.${EnemyType}.turn`;
  without: string;
  control: Control<Tuning>;
}>(function ModelNote({ model, assets, name, turn, without, control }) {
  const degrees = useWatch({ control, name: turn });

  return (
    <>
      {/* Keyed by its file: another model is a new preview, not this one reloading. */}
      {model && <ModelPreview key={model.url} model={model} store={assets} turn={degrees} />}
      <p className="rounded-md border p-3 text-xs text-muted-foreground">
        {model ? (
          <Trans
            ns={STUDIO_NAMESPACE}
            i18nKey="editor.model.drawn"
            values={{ model: characterModelPath(name), animations: characterAnimationsPath(name) }}
            components={{ model: PATH, animations: PATH }}
          />
        ) : (
          <>
            {without}{' '}
            <Trans
              ns={STUDIO_NAMESPACE}
              i18nKey="editor.model.add"
              values={{ model: characterModelPath(name) }}
              components={{ model: PATH }}
            />
          </>
        )}
      </p>
    </>
  );
});

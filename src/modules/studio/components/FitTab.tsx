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
  useRef,
  useState,
} from 'react';
import { type Control, Controller, useForm, type UseFormSetValue, useWatch } from 'react-hook-form';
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
import { cn } from '@/lib/utils';
import { MANIFEST } from '@/modules/game/infra/assetManifest';
import type { Manifest } from '@/modules/game/infra/assetManifest.schema';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import { characterModel, characterModelPath } from '@/modules/game/infra/characterModels';
import { CONTENT } from '@/modules/game/infra/content';
import { weaponModelUrl } from '@/modules/game/infra/propModels';
import { SOUND_FILES } from '@/modules/game/infra/soundFiles';
import { BUDGETS, KB } from '@/modules/game/lib/budgets';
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
  type WeaponDefinition,
} from '@/modules/game/lib/content';
import { ENEMY } from '@/modules/game/lib/enemies';
import { defaultCharacter, findCharacter } from '@/modules/game/lib/loadout';
import { sameData } from '@/modules/game/lib/stableJson';
import type { TuningField } from '@/modules/game/lib/tuning';
import { POINT_MARKS, POINT_FIELDS, type Stance } from '@/modules/game/lib/weapon';
import {
  carriedBy,
  carriersOf,
  findWeapon,
  heldAt,
  weaponModelProblems,
} from '@/modules/game/lib/weaponRegistry';
import { FitPreview } from '@/modules/studio/components/FitPreview';
import { SettingSlider } from '@/modules/studio/components/SettingSlider';
import type { FitMotion, PreviewFit } from '@/modules/studio/engine/modelPreview';
import { type PortraitShot, usePortraitShot } from '@/modules/studio/hooks/usePortraitShot';
import {
  type StudioMessageKey,
  useStudioTranslation,
} from '@/modules/studio/hooks/useStudioTranslation';
import type { SavePortrait } from '@/modules/studio/infra/contentSave';
import { fitSchemaFor } from '@/modules/studio/infra/fit.schema';
import { modelClips, weaponModels } from '@/modules/studio/lib/assets';
import { characterLabel } from '@/modules/studio/lib/characterLabel';
import {
  carriedWeaponOf,
  definitionOf,
  type FitDefinition,
  fitDefinition,
  fitFields,
  type FitKind,
  type FitSubject,
  type FitValues,
  fitValuesOf,
  fitWeapon,
  type InHand,
  isCharacter,
  ownHeldOf,
  shownBy,
  subjectKey,
  weaponChoiceOf,
  withDefinition,
  withWeapon,
} from '@/modules/studio/lib/fit';
import { PORTRAIT_HEIGHT, PORTRAIT_WIDTH } from '@/modules/studio/lib/portrait';

/** What the character is shown doing, as the buttons name it (keys of the locale files). */
const MOTIONS: Record<FitMotion, StudioMessageKey> = {
  stand: 'workbench.fit.motion.stand',
  walk: 'workbench.fit.motion.walk',
  run: 'workbench.fit.motion.run',
  back: 'workbench.fit.motion.back',
  jump: 'workbench.fit.motion.jump',
  down: 'workbench.fit.motion.down',
};

const STANCES: Record<Stance, StudioMessageKey> = {
  lowered: 'workbench.fit.stance.lowered',
  ready: 'workbench.fit.stance.ready',
  aimed: 'workbench.fit.stance.aimed',
};

/** What each part is, as a clip picker names it. */
const PARTS: Record<ClipPart, StudioMessageKey> = {
  idle: 'workbench.fit.part.idle',
  walk: 'workbench.fit.part.walk',
  run: 'workbench.fit.part.run',
  back: 'workbench.fit.part.back',
  jump: 'workbench.fit.part.jump',
  death: 'workbench.fit.part.death',
  throw: 'workbench.fit.part.throw',
};

/** The clip pickers' value for "none": no clip is called this (Meshy's have no brackets). */
const NO_CLIP = '(none)';

/**
 * A character or a type of enemy the workbench fits, and its name: its label (content, shown as its
 * file has it), or `null` for the one character there is, named "the player" in the admin's
 * language where it is shown (`characterLabel`).
 */
interface SubjectOption {
  subject: FitSubject;
  label: string | null;
}

/** Each character, then each type of enemy, in order. */
function subjectsOf(content: Content): SubjectOption[] {
  return [
    ...content.characters.map(({ id }) => ({
      subject: { kind: 'character' as const, id },
      label: characterLabel(content, id),
    })),
    ...content.enemies.map(({ id, label }) => ({ subject: { kind: 'enemy' as const, id }, label })),
  ];
}

interface PreviewFitParams {
  definition: FitDefinition;
  /** The weapons there are. */
  weapons: readonly WeaponDefinition[];
  /**
   * Which of her weapons is in her hands: a character's weapon with a hold of its own, or the weapon
   * it carries.
   */
  inHand: InHand;
}

/**
 * A definition as the preview draws it, with the weapon it carries, one of `weapons`, or the
 * character's weapon with a hold of its own, held where she holds it (as the game does: `heldAt`). An
 * enemy walks back at its walk's stride, as in the game.
 */
function previewFitOf({ definition, weapons, inHand }: PreviewFitParams): PreviewFit {
  const { height, turn, runFrom, stride, runStride } = definition.tuning;
  const backStride = isCharacter(definition) ? definition.tuning.backStride : stride;
  const id =
    (inHand === 'ownHeld' ? ownHeldOf(definition) : undefined) ?? carriedWeaponOf(definition);
  const held = isCharacter(definition) ? heldAt(definition, id) : definition.hold;
  const { weapon, hold, design } = carriedBy({ hold: held, weapon: id }, weapons);

  return {
    hold,
    design,
    weaponModel: weapon.model === undefined ? null : weaponModelUrl(weapon.model),
    clips: definition.clips,
    look: { height, turn, runFrom, stride, runStride, backStride },
  };
}

/** What the Fit tab's form makes: the character's definition, and the weapon's it carries. */
interface Fitted {
  definition: FitDefinition;
  weapon: WeaponDefinition;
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
  /**
   * Writes a character's portrait into the project: given only under `pnpm dev`. Without it, the
   * Portrait button downloads the picture.
   */
  onSavePortrait?: SavePortrait;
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
  onSavePortrait,
}) => {
  const { t, i18n } = useStudioTranslation();
  const [key, setKey] = useState(() =>
    subjectKey({ kind: 'character', id: defaultCharacter(content).id }),
  );
  const [motion, setMotion] = useState<FitMotion>('stand');
  const [stance, setStance] = useState<Stance>('aimed');
  const [inHand, setInHand] = useState<InHand>('weapon');
  /** Bumped by Reset all: the form starts again from the project's definition. */
  const [resets, setResets] = useState(0);
  const pickerId = useId();
  const motionId = useId();
  const stanceId = useId();
  const handId = useId();

  const subjects = subjectsOf(content);
  const { subject, label } =
    subjects.find((each) => subjectKey(each.subject) === key) ?? subjects[0];
  // Every subject listed is in `content`.
  const definition = definitionOf(content, subject) as FitDefinition;
  const project = definitionOf(CONTENT, subject) ?? definition;
  /** Her weapon with a hold of its own, a character's: no enemy holds one at a place of its own. */
  const ownId = ownHeldOf(definition);
  const ownHeld = ownId === undefined ? null : findWeapon(content.weapons, ownId);
  const shows: InHand = ownHeld ? inHand : 'weapon';

  const folder = definition.model;
  const model = useMemo(() => characterModel(folder), [folder]);
  const clips = useMemo(() => modelClips(manifest)[folder] ?? [], [manifest, folder]);
  const files = useMemo(() => Object.keys(model?.animations ?? {}), [model]);
  const fit = useMemo(
    () => previewFitOf({ definition, weapons: content.weapons, inHand: shows }),
    [definition, content.weapons, shows],
  );
  /** A character's portrait is taken holding the weapon he carries, whatever is in his hands now. */
  const portraitFit = useMemo(
    () =>
      isCharacter(definition)
        ? previewFitOf({ definition, weapons: content.weapons, inHand: 'weapon' })
        : undefined,
    [definition, content.weapons],
  );
  const portraits = usePortraitShot({
    characters: content.characters.map(({ id }) => id),
    onSave: onSavePortrait,
  });
  const problems = useMemo(
    () => [
      ...contentProblems(content, Object.keys(sounds)),
      ...clipProblems(content, modelClips(manifest)),
      ...weaponModelProblems(content, weaponModels(manifest)),
    ],
    [content, sounds, manifest],
  );

  const onFit = useCallback(
    (next: Fitted) =>
      onChange(
        withWeapon(withDefinition(content, { subject, definition: next.definition }), next.weapon),
      ),
    [content, subject, onChange],
  );

  /** The weapons this character carries now and in the project's files, as the project has them. */
  const projectWeapons = [carriedWeaponOf(definition), carriedWeaponOf(project)].flatMap(
    (id) => findWeapon(CONTENT.weapons, id) ?? [],
  );
  /** Nothing of this character or its weapon differs from the project's files: nothing to reset. */
  const pristine =
    sameData(definition, project) &&
    projectWeapons.every((weapon) => sameData(findWeapon(content.weapons, weapon.id), weapon));
  const resetAll = () => {
    onChange(
      projectWeapons.reduce(withWeapon, withDefinition(content, { subject, definition: project })),
    );
    setResets((count) => count + 1);
  };

  /** Who carries its weapon, in the workbench's definitions, as one list in the player's language. */
  const carriers = new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(
    carriersOf(content, carriedWeaponOf(definition)).map((id) =>
      findCharacter(content, id)
        ? (characterLabel(content, id) ?? t('workbench.fit.weapon.player'))
        : ([...content.enemies, ...content.drones].find((each) => each.id === id)?.label ?? id),
    ),
  );
  const shared = carriersOf(content, carriedWeaponOf(definition)).length > 1;

  /**
   * Whoever the picker names: the one character as the player in the admin's language, anyone else
   * by its label.
   */
  const nameOf = (option: SubjectOption | undefined): string =>
    option ? (option.label ?? t('workbench.the_player')) : '';

  return (
    <div className="grid h-full min-h-0 grid-cols-1 md:grid-cols-[minmax(320px,2fr)_3fr]">
      <section
        aria-label={t('workbench.fit.definition')}
        className="flex min-h-0 flex-col gap-6 overflow-y-auto border-r px-4 pb-4"
      >
        {/* Stays in view while the sliders scroll under it, the reset with it. */}
        <div className="sticky top-0 z-10 -mx-4 flex items-end gap-2 border-b bg-background px-4 pt-4 pb-3">
          <Field className="min-w-0 flex-1 gap-1.5">
            <FieldLabel id={pickerId}>{t('workbench.fit.character')}</FieldLabel>
            <Select value={key} onValueChange={(next) => next && setKey(next)}>
              <SelectTrigger aria-labelledby={pickerId} className="w-full">
                <SelectValue>
                  {(value: string | null) =>
                    nameOf(subjects.find((each) => subjectKey(each.subject) === value))
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {subjects.map((each) => (
                  <SelectItem key={subjectKey(each.subject)} value={subjectKey(each.subject)}>
                    {nameOf(each)}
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
              {t('workbench.fit.reset_all')}
            </TooltipTrigger>
            <TooltipContent>{t('workbench.fit.reset_all_tip')}</TooltipContent>
          </Tooltip>
        </div>
        <p className="-mt-3 text-xs text-muted-foreground">
          {model
            ? t('workbench.fit.model_at', { path: characterModelPath(folder) })
            : t('workbench.fit.model_missing', {
                path: characterModelPath(folder),
                // A copy in a template: the React Compiler takes a value handed to `t` as one it
                // may change, and would give up memoizing everything `label` comes from.
                label: `${label ?? t('workbench.the_player')}`,
              })}
        </p>
        {problems.length > 0 && (
          <section
            aria-label={t('workbench.fit.checks')}
            className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm"
          >
            <h2 className="flex items-center gap-2 font-medium text-destructive">
              <TriangleAlertIcon className="size-4" />
              {t('workbench.fit.not_right')}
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
          weapons={content.weapons}
          carriers={shared ? carriers : null}
          ownHeld={ownHeld?.label ?? null}
          clips={clips}
          files={files}
          onFit={onFit}
          onShow={setInHand}
        />
      </section>
      <section
        aria-label={t('workbench.fit.preview')}
        className="flex min-h-[420px] flex-col gap-3 p-4"
      >
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <div className="flex items-center gap-2">
            <span id={motionId} className="text-sm font-medium">
              {t('workbench.fit.motion')}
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
                  {t(name)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          <div className="flex items-center gap-2">
            <span id={stanceId} className="text-sm font-medium">
              {t('workbench.fit.stance')}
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
                  {t(name)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          {ownHeld && (
            <div className="flex items-center gap-2">
              <span id={handId} className="text-sm font-medium">
                {t('workbench.fit.in_hand')}
              </span>
              <ToggleGroup
                aria-labelledby={handId}
                variant="outline"
                size="sm"
                spacing={0}
                value={[shows]}
                onValueChange={(next: string[]) => next[0] && setInHand(next[0] as InHand)}
              >
                {/* The weapons as their files name them (content: not translated). */}
                <ToggleGroupItem value="weapon">
                  {findWeapon(content.weapons, carriedWeaponOf(definition))?.label ??
                    carriedWeaponOf(definition)}
                </ToggleGroupItem>
                <ToggleGroupItem value="ownHeld">{ownHeld.label}</ToggleGroupItem>
              </ToggleGroup>
            </div>
          )}
          <PointsLegend />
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
            portraitFit={portraitFit}
            onPortrait={(picture) => portraits.take(subject.id, picture)}
          />
        ) : (
          <p className="grid flex-1 place-items-center rounded-md border bg-muted/50 p-6 text-center text-sm text-muted-foreground">
            {t('workbench.fit.no_model')}
          </p>
        )}
        {portraits.shot && portraitFit && portraits.shot.id === subject.id && (
          <PortraitResult shot={portraits.shot} name={`${label ?? t('workbench.the_player')}`} />
        )}
      </section>
    </div>
  );
};

interface PortraitResultProps {
  shot: PortraitShot;
  /** Whose it is, as the admin reads it. */
  name: string;
}

/** A portrait just taken: the picture, its size, and whether it was saved or why not. */
const PortraitResult: FC<PortraitResultProps> = ({ shot, name }) => {
  const { t, i18n } = useStudioTranslation();
  const kilobytes = (bytes: number) =>
    (bytes / KB).toLocaleString(i18n.language, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
  const messages: Record<PortraitShot['status'], string> = {
    saving: t('workbench.fit.portrait.saving', { path: shot.detail ?? '' }),
    saved: t('workbench.fit.portrait.saved', { path: shot.detail ?? '' }),
    downloaded: t('workbench.fit.portrait.downloaded', {
      file: `${shot.id}.webp`,
      folder: shot.detail ?? '',
    }),
    not_taken: t('workbench.fit.portrait.not_taken'),
    save_failed: t('workbench.fit.portrait.save_failed', { reason: shot.detail ?? '' }),
    not_character: t('workbench.fit.portrait.not_character'),
    not_webp: t('workbench.fit.portrait.not_webp', { type: shot.type || '?' }),
    over_budget: t('workbench.fit.portrait.over_budget', {
      budget: kilobytes(BUDGETS.portrait),
    }),
  };
  const wrong = !['saving', 'saved', 'downloaded'].includes(shot.status);

  return (
    <div className="flex items-center gap-3 rounded-md border p-3">
      {shot.url && (
        // Four times as sharp as shown: 512 by 768 px drawn at 128 by 192.
        <img
          src={shot.url}
          alt={t('workbench.fit.portrait.alt', { name })}
          width={PORTRAIT_WIDTH / 4}
          height={PORTRAIT_HEIGHT / 4}
          className="h-48 w-32 shrink-0 rounded-lg bg-muted"
        />
      )}
      <div className="flex min-w-0 flex-col gap-1 text-sm">
        <p className="font-medium">
          {t('workbench.fit.portrait.alt', { name })}
          {shot.url && (
            <span className="ml-2 font-normal text-muted-foreground">
              {t('workbench.fit.portrait.size', { size: kilobytes(shot.bytes) })}
            </span>
          )}
        </p>
        <output
          className={cn(
            'block text-xs break-words',
            wrong ? 'text-destructive' : 'text-muted-foreground',
          )}
        >
          {messages[shot.status]}
        </output>
      </div>
    </div>
  );
};

interface FitFormProps {
  kind: FitKind;
  /** The definition as the workbench has it: where the form starts. */
  definition: FitDefinition;
  /** The definition in the project's files: what each reset puts back. */
  project: FitDefinition;
  /** The weapons as the workbench has them: what it may carry. */
  weapons: readonly WeaponDefinition[];
  /** Who carries its weapon, when others do too; `null` when it is the only one. */
  carriers: string | null;
  /** A character's weapon with a hold of its own, by its label: `null` for anyone without one. */
  ownHeld: string | null;
  /** Its model's own clips. */
  clips: readonly string[];
  /** Its animations in files of their own, by name. */
  files: readonly string[];
  onFit: (fitted: Fitted) => void;
  /**
   * A change is to be seen on this weapon (`shownBy`): her weapon with a hold of its own, or the
   * one she carries.
   */
  onShow: (inHand: InHand) => void;
}

const SET = { shouldDirty: true, shouldValidate: true } as const;

/**
 * The form for one character or enemy: its look, hold, weapon and clips, and a character's own-held weapon's
 * hold.
 * Its weapon group is the weapon it carries (another is picked in it), and that weapon's size and
 * points, which go into the weapon's own definition.
 */
const FitForm: FC<FitFormProps> = ({
  kind,
  definition,
  project,
  weapons,
  carriers,
  ownHeld,
  clips,
  files,
  onFit,
  onShow,
}) => {
  const { t } = useStudioTranslation();
  const fields = fitFields(kind);
  const ids = useMemo(() => weapons.map(({ id }) => id), [weapons]);
  const schema = useMemo(() => fitSchemaFor(kind, { clips, weapons: ids }), [kind, clips, ids]);
  // Where it started: what the form does not hold (colours, sounds…) is kept from it.
  const [start] = useState(definition);
  const [initial] = useState(() => fitValuesOf(definition, kind, weapons));
  /** The values last reported: what a change is told apart from. */
  const last = useRef(initial);
  const { control, subscribe, setValue } = useForm<FitValues>({
    resolver: zodResolver(schema),
    defaultValues: initial,
    mode: 'onChange',
  });
  const weapon = useWatch({ control, name: 'weapon.id' });
  // What each slider's reset puts back: the project's, the weapon's as the project has it.
  const defaults = useMemo(() => {
    const values = fitValuesOf(project, kind, CONTENT.weapons);
    const carried = findWeapon(CONTENT.weapons, weapon) ?? findWeapon(weapons, weapon);

    return carried ? { ...values, weapon: weaponChoiceOf(carried) } : values;
  }, [project, kind, weapon, weapons]);

  const report = useEffectEvent((values: unknown) => {
    const parsed = schema.safeParse(values);
    const carried = parsed.success && findWeapon(weapons, parsed.data.weapon.id);

    if (parsed.success && carried) {
      const shows = shownBy({ before: last.current, after: parsed.data });
      last.current = parsed.data;
      if (shows) {
        onShow(shows);
      }
      onFit({
        definition: fitDefinition(start, parsed.data),
        weapon: fitWeapon(carried, parsed.data.weapon),
      });
    }
  });

  /** Carry another weapon: its id, and its size and points as the workbench has them, at once. */
  const carry = (id: string) => {
    const next = findWeapon(weapons, id);

    if (next) {
      setValue('weapon', weaponChoiceOf(next), SET);
    }
  };

  useEffect(
    () => subscribe({ formState: { values: true }, callback: ({ values }) => report(values) }),
    [subscribe],
  );

  return (
    <form className="flex flex-col gap-6" onSubmit={(event) => event.preventDefault()}>
      <Group title={t('workbench.fit.look.title')} line={t('workbench.fit.look.line')}>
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
        title={t('workbench.fit.hold.title')}
        line={
          kind === 'character'
            ? t('workbench.fit.hold.line_player')
            : t('workbench.fit.hold.line_enemy', { height: ENEMY.eyeHeight })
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
      <Group title={t('workbench.fit.weapon.title')} line={t('workbench.fit.weapon.line')}>
        <WeaponPicker weapons={weapons} value={weapon} onPick={carry} carriers={carriers} />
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
      {ownHeld && (
        <Group
          title={t('workbench.fit.own_hold.title')}
          line={t('workbench.fit.own_hold.line', { weapon: ownHeld })}
        >
          {fields.ownHold.map((field) => (
            <Slider
              key={field.key}
              group="ownHold"
              field={field}
              defaults={defaults}
              control={control}
            />
          ))}
        </Group>
      )}
      <Group
        title={t('workbench.fit.clips.title')}
        line={clips.length > 0 ? t('workbench.fit.clips.line') : t('workbench.fit.clips.line_none')}
        action={
          clips.length > 0 && (
            <Button variant="outline" size="xs" onClick={() => guess(setValue, clips)}>
              <WandSparklesIcon />
              {t('workbench.fit.guess')}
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
  group: 'look' | 'hold' | 'weapon' | 'ownHold';
  field: TuningField;
  defaults: FitValues;
  control: Control<FitValues>;
}

/**
 * One number of the form, from its row. Her own-held weapon's hold resets to the project's, or to
 * where she holds her weapon when the project gives it no place of its own.
 */
const Slider: FC<SliderProps> = ({ group, field, defaults, control }) => (
  <SettingSlider<FitValues>
    name={`${group}.${field.key}` as never}
    field={field}
    defaultValue={
      ((defaults[group] ?? defaults.hold) as unknown as Record<string, number>)[field.key]
    }
    control={control}
  />
);

interface WeaponPickerProps {
  weapons: readonly WeaponDefinition[];
  /** The id of the weapon carried. */
  value: string;
  onPick: (id: string) => void;
  /** Who carries it, when others do too. */
  carriers: string | null;
}

/** Which weapon the character carries: one line of its definition. */
const WeaponPicker: FC<WeaponPickerProps> = ({ weapons, value, onPick, carriers }) => {
  const labelId = useId();
  const { t } = useStudioTranslation();
  /** A weapon as its file names it (content: not translated). */
  const labelOf = (id: string | null) => findWeapon(weapons, id ?? '')?.label ?? id ?? '';

  return (
    <Field className="gap-1.5">
      <FieldLabel id={labelId}>{t('workbench.fit.weapon.carried')}</FieldLabel>
      <Select value={value} onValueChange={(next) => next && onPick(next)}>
        <SelectTrigger aria-labelledby={labelId} className="w-full">
          <SelectValue>{(id: string | null) => labelOf(id)}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {weapons.map(({ id, label }) => (
            <SelectItem key={id} value={id}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {carriers && (
        <p className="text-xs text-muted-foreground">
          {t('workbench.fit.weapon.shared', { carriers })}
        </p>
      )}
    </Field>
  );
};

/** What the marks on the preview's weapon are: each point in its colour. */
const PointsLegend: FC = () => {
  const { t } = useStudioTranslation();

  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="font-medium">{t('workbench.fit.points')}</span>
      <ul className="flex items-center gap-3 text-xs text-muted-foreground">
        {POINT_FIELDS.map(({ key, label }) => (
          <li key={key} className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-2.5 rounded-full"
              style={{ backgroundColor: POINT_MARKS[key] }}
            />
            {t(label as StudioMessageKey)}
          </li>
        ))}
      </ul>
    </div>
  );
};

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
  const { t } = useStudioTranslation();
  // A slot of `CLIP_FILES` as its picker names it: `aim-walk` is "Walk, weapon up".
  const use = clipFileUse(slot);
  const label = !use
    ? slot
    : use.up
      ? t('workbench.fit.part_up', { part: t(PARTS[use.part]) })
      : t(PARTS[use.part]);

  return (
    <Controller
      name={`clips.${slot}`}
      control={control}
      render={({ field }) => (
        <Field className="gap-1.5">
          <FieldLabel id={labelId}>{label}</FieldLabel>
          <Select
            value={field.value === '' ? NO_CLIP : field.value}
            onValueChange={(next) => field.onChange(next === NO_CLIP || next === null ? '' : next)}
          >
            <SelectTrigger aria-labelledby={labelId} className="w-full">
              <SelectValue>
                {(value: string | null) =>
                  !value || value === NO_CLIP ? t('common.none') : clipLabel(value)
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_CLIP}>{t('common.none')}</SelectItem>
              {clips.map((clip) => (
                <SelectItem key={clip} value={clip}>
                  {clipLabel(clip)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {file && (
            <p className="text-xs text-muted-foreground">
              {t('workbench.fit.file_wins', { slot })}
            </p>
          )}
        </Field>
      )}
    />
  );
};

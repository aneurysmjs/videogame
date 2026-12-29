import { zodResolver } from '@hookform/resolvers/zod';
import {
  DicesIcon,
  PauseIcon,
  PlayIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  StepForwardIcon,
} from 'lucide-react';
import {
  type FC,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { type Control, Controller, useForm, useWatch } from 'react-hook-form';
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
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { createLatest } from '@/lib/createLatest';
import { ControlsHint } from '@/modules/game/components/ControlsHint';
import { Crosshair } from '@/modules/game/components/Crosshair';
import { LoadingBar } from '@/modules/game/components/LoadingBar';
import { MouseHint } from '@/modules/game/components/MouseHint';
import { PlayerHud } from '@/modules/game/components/PlayerHud';
import type { Game } from '@/modules/game/engine/createGame';
import type { AssetProgress, AssetStore } from '@/modules/game/infra/assetStore';
import { ARENA_LEVEL } from '@/modules/game/infra/content';
import { loadEngine } from '@/modules/game/infra/loadEngine';
import { type Content, defaultTuning } from '@/modules/game/lib/content';
import { type EnemyMode, ENEMY_MODES } from '@/modules/game/lib/enemies';
import { type HudState, initialHud, reportHealth, weaponSlots } from '@/modules/game/lib/hud';
import { characterOf, defaultCharacter } from '@/modules/game/lib/loadout';
import type { Dressing } from '@/modules/game/lib/surface';
import { PhysicsDebugLegend } from '@/modules/studio/components/PhysicsDebugLegend';
import { usePhysicsDebug } from '@/modules/studio/hooks/usePhysicsDebug';
import {
  type StudioMessageKey,
  useStudioTranslation,
} from '@/modules/studio/hooks/useStudioTranslation';
import {
  type ArenaForm,
  arenaSchema,
  type ArenaSettings,
  MAX_SEED,
  MIN_SEED,
} from '@/modules/studio/infra/arena.schema';
import { ARENA_SPEEDS, arenaContent, arenaLoadout, arenaSquad } from '@/modules/studio/lib/arena';

type Status = 'loading' | 'running' | 'error';

/** The arena form's control: it holds an `ArenaForm`, and gives `ArenaSettings`. */
type ArenaControl = Control<ArenaForm, unknown, ArenaSettings>;

/** What a game in the arena was started with: a new one is started when any of it changes. */
interface Run {
  /** The id of the character played. */
  character: string;
  type: string;
  level: string;
  count: number;
  seed: number;
  /** Bumped by Restart: the same settings, a new game. */
  session: number;
}

/** How many enemies it starts with, when nothing says otherwise. */
const COUNT = 3;

/**
 * All of the health of the character `id` of `content`: her file's, as the arena plays her numbers
 * (`defaultTuning`).
 */
function healthOf(content: Content, id: string): number {
  return characterOf(content, id).tuning.health;
}

/** How many patrols the level `id` of `content` has: 0 for one it lacks. */
function patrolsOf(content: Content, id: string): number {
  return content.levels.find((level) => level.id === id)?.enemies.length ?? 0;
}

/** The level the arena opens on: `wanted`, else the arena's own, else the first there is. */
function openingLevel(content: Content, wanted: string | undefined): string {
  const has = (id: string | undefined) => content.levels.some((level) => level.id === id);

  if (wanted !== undefined && has(wanted)) {
    return wanted;
  }
  return has(ARENA_LEVEL) ? ARENA_LEVEL : (content.levels[0]?.id ?? '');
}

/** Another seed than `now`, from `MIN_SEED` to `MAX_SEED`. */
function otherSeed(now: number): number {
  const seed = MIN_SEED + Math.floor(Math.random() * (MAX_SEED - MIN_SEED));
  return seed >= now ? seed + 1 : seed;
}

/** How each of `EnemyMode` is named in the arena (keys of the locale files). */
const ENEMY_MODE_KEYS: Record<EnemyMode, StudioMessageKey> = {
  fighting: 'workbench.arena.mode.fighting',
  patrolling: 'workbench.arena.mode.patrolling',
  frozen: 'workbench.arena.mode.frozen',
};

/** A speed as its button says it, before its unit (`units.times`, "×"): `0.25` is "¼". */
function speedFraction(speed: number): string {
  const fractions: Record<number, string> = { 1: '1', 0.5: '½', 0.25: '¼', 0.1: '⅒' };
  return fractions[speed] ?? String(speed);
}

export interface ArenaTabProps {
  /** The definitions as the workbench has them: what the arena plays, its levels included. */
  content: Content;
  /** What each level wears, as the workbench has it: what the arena is drawn with. */
  dressing?: Dressing;
  store: AssetStore;
  /** The level it opens on, by id (the level editor's Play here): the arena's own by default. */
  initialLevel?: string;
  /** How many of its patrols have an enemy on them at first: 3 by default. */
  initialCount?: number;
}

/**
 * The workbench's Arena tab: the real game (`createGame`) in a small level (`arenaLevel`) with a
 * roster of one type, to watch it walk, fire, be cut and fall. The character played (picked from
 * two), how many there are, the type and the seed start a new game; what the enemies do, whether
 * the player can be hurt, the drones and the speed change the game running. Paused, it goes a step at a time. A seed replays a fight:
 * the same seed, the same moves, the same game.
 */
export const ArenaTab: FC<ArenaTabProps> = ({
  content,
  dressing,
  store,
  initialLevel,
  initialCount = COUNT,
}) => {
  const { t } = useStudioTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  /** The pointer is locked to the game: the mouse aims. */
  const [locked, setLocked] = useState(false);
  const [paused, setPaused] = useState(false);

  const [initial] = useState<ArenaSettings>(() => {
    const level = openingLevel(content, initialLevel);

    const character = defaultCharacter(content).id;

    return {
      character,
      type: content.enemies[0]?.id ?? '',
      level,
      count: Math.max(1, Math.min(initialCount, patrolsOf(content, level))),
      mode: 'fighting',
      untouchable: true,
      drones: false,
      squad: arenaSquad(content, character),
      speed: 1,
      // Every arena starts on the same seed: what it rolls is the same each time it opens.
      seed: MIN_SEED,
      debug: false,
    };
  });
  /** The latest valid settings: what a new game starts with, and what is applied as it runs. */
  const settings = useRef(initial);
  const [run, setRun] = useState<Run>({
    character: initial.character,
    type: initial.type,
    level: initial.level,
    count: initial.count,
    seed: initial.seed,
    session: 0,
  });
  /** All of her health, the HUD's max. */
  const maxHealth = healthOf(content, run.character);

  // What the game reports goes into stores: only what shows it is drawn again.
  const [hud] = useState(() => createLatest<HudState>(initialHud(maxHealth)));
  const [enemiesDown] = useState(() => createLatest(0));
  const [loading] = useState(() => createLatest<AssetProgress>({ loaded: 0, total: 0 }));
  const onPlayerHealth = useCallback(
    (health: number) => hud.set(reportHealth(hud.get(), health)),
    [hud],
  );

  const {
    control,
    register,
    subscribe,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<ArenaForm, unknown, ArenaSettings>({
    resolver: zodResolver(arenaSchema),
    defaultValues: { ...initial, seed: String(initial.seed) },
    mode: 'onChange',
  });

  /** The physics debug view, once switched on and loaded: drawn over every game it starts. */
  const debug = usePhysicsDebug(useWatch({ control, name: 'debug' }));
  /** Whether her drones fly: the Drones switch, as it is. */
  const flying = useWatch({ control, name: 'drones' });
  /** The type of drone in each of her slots, as picked: what flies while the switch is on. */
  const squad = useWatch({ control, name: 'squad' });
  /**
   * What she carries: her whole arsenal on her keys, so every weapon of hers can be tried, and
   * the drones in her slots while they fly. A game starts with it; the switch and the slots change
   * the drones of the game running (`setDrones`), never starting another.
   */
  const loadout = useMemo(
    () => arenaLoadout(content, run.character, flying ? squad : []),
    [content, run.character, flying, squad],
  );
  /** Her weapons on their keys, as the controls list them. */
  const slots = useMemo(() => weaponSlots(content, loadout), [content, loadout]);

  /** A new game with `next`'s character, type, count and seed. */
  const restart = (next: ArenaSettings) => {
    setStatus('loading');
    enemiesDown.set(0);
    // All of the health of who plays it: a new game, not a hit.
    hud.set(initialHud(healthOf(content, next.character)));
    setRun(({ session }) => ({
      character: next.character,
      type: next.type,
      level: next.level,
      count: next.count,
      seed: next.seed,
      session: session + 1,
    }));
  };

  // What changes the game running is applied to it; the character, the type or how many start a
  // new one. The seed starts one only when asked (Restart, Enter, New seed), not at every digit
  // typed.
  const report = useEffectEvent((values: unknown) => {
    const parsed = arenaSchema.safeParse(values);
    if (!parsed.success) {
      return;
    }

    const next = parsed.data;
    // Another character has slots of her own: they open on her own drones, and her game starts with
    // them (the report that follows, with them in, starts it).
    if (next.character !== run.character) {
      const own = arenaSquad(content, next.character);
      if (!sameTypes(next.squad, own)) {
        setValue('squad', own);
        return;
      }
    }
    const before = settings.current;
    settings.current = next;
    const game = gameRef.current;

    if (next.mode !== before.mode) {
      game?.setEnemyMode(next.mode);
    }
    if (next.untouchable !== before.untouchable) {
      game?.setUntouchable(next.untouchable);
    }
    if (next.speed !== before.speed) {
      game?.setTimeScale(next.speed);
    }
    if (next.drones !== before.drones || !sameTypes(next.squad, before.squad)) {
      game?.setDrones(next.drones ? next.squad : []);
    }
    // Another level may have fewer patrols than the count: the count follows it down.
    const most = patrolsOf(content, next.level);
    if (next.level !== run.level && next.count > most && most > 0) {
      setValue('count', most);
      return;
    }
    if (
      next.character !== run.character ||
      next.type !== run.type ||
      next.count !== run.count ||
      next.level !== run.level
    ) {
      restart(next);
    }
  });

  useEffect(
    () => subscribe({ formState: { values: true }, callback: ({ values }) => report(values) }),
    [subscribe],
  );

  // Reads the settings as they are when the game starts, without starting again on each change.
  const startGame = useEffectEvent(
    (
      createGame: typeof import('@/modules/game/engine/createGame').createGame,
      container: HTMLElement,
    ): Game | null => {
      const played = arenaContent(content, run);
      if (!played) {
        return null;
      }

      const { mode, untouchable, speed } = settings.current;
      const game = createGame(container, {
        level: run.level,
        content: played,
        // The game's own (what ships) unless the workbench has picked another.
        ...(dressing ? { dressing } : {}),
        loadout,
        tuning: defaultTuning(played),
        seed: run.seed,
        assets: store,
        enemyMode: mode,
        untouchable,
        events: {
          onEnemiesDown: enemiesDown.set,
          onPlayerHealth,
          onLoading: loading.set,
          onPointerLock: setLocked,
        },
      });
      game.setTimeScale(speed);
      game.setPaused(paused);
      if (debug) {
        game.setOverlay(debug);
      }

      return game;
    },
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    let game: Game | null = null;
    let cancelled = false;

    // Loaded here, as the game page does: three.js stays out of the page until it is needed.
    loadEngine()
      .then(({ createGame }) => {
        if (cancelled) {
          return;
        }

        game = startGame(createGame, container);
        gameRef.current = game;
        setStatus(game ? 'running' : 'error');
        container.focus();
      })
      .catch((error: unknown) => {
        console.error(error);
        if (!cancelled) {
          setStatus('error');
        }
      });

    return () => {
      cancelled = true;
      game?.dispose();
      gameRef.current = null;
      setLocked(false);
    };
  }, [run, store]);

  useEffect(() => {
    gameRef.current?.setPaused(paused);
  }, [paused]);

  useEffect(() => {
    gameRef.current?.setOverlay(debug);
  }, [debug]);

  const newSeed = () => {
    const seed = otherSeed(settings.current.seed);
    setValue('seed', String(seed), { shouldValidate: true });
    restart({ ...settings.current, seed });
  };

  // With the pointer locked, Escape is the browser's: it lets go of the mouse, and pauses nothing
  // (the panel is used with the fight going on). Escape again pauses.
  const onGameKeyDown = (event: KeyboardEvent) => {
    if (
      event.key === 'Escape' &&
      !event.repeat &&
      document.pointerLockElement !== containerRef.current
    ) {
      event.preventDefault();
      setPaused((was) => !was);
    }
  };

  const typeLabel = content.enemies.find(({ id }) => id === run.type)?.label ?? run.type;
  const levelName = content.levels.find(({ id }) => id === run.level)?.name ?? run.level;

  return (
    <div className="grid h-full min-h-0 grid-cols-1 md:grid-cols-[300px_1fr]">
      <form
        aria-label={t('workbench.arena.form')}
        className="flex min-h-0 flex-col gap-6 overflow-y-auto border-r p-4"
        onSubmit={handleSubmit(restart)}
      >
        <Group title={t('workbench.arena.level')}>
          <Controller
            name="level"
            control={control}
            render={({ field }) => (
              <Labelled label={t('workbench.arena.level')}>
                {(labelId) => (
                  <Select
                    value={field.value}
                    onValueChange={(next) => next && field.onChange(next)}
                  >
                    <SelectTrigger aria-labelledby={labelId} className="w-full">
                      <SelectValue>
                        {(value: string | null) =>
                          content.levels.find(({ id }) => id === value)?.name ?? ''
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
                )}
              </Labelled>
            )}
          />
        </Group>

        <Group title={t('workbench.arena.enemies')}>
          <Controller
            name="type"
            control={control}
            render={({ field }) => (
              <Labelled label={t('workbench.arena.type')}>
                {(labelId) => (
                  <Select
                    value={field.value}
                    onValueChange={(next) => next && field.onChange(next)}
                  >
                    <SelectTrigger aria-labelledby={labelId} className="w-full">
                      <SelectValue>
                        {(value: string | null) =>
                          content.enemies.find(({ id }) => id === value)?.label ?? ''
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {content.enemies.map(({ id, label }) => (
                        <SelectItem key={id} value={id}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </Labelled>
            )}
          />
          <CountChoice content={content} control={control} />
          <Choice
            name="mode"
            label={t('workbench.arena.mode')}
            control={control}
            options={ENEMY_MODES.map((mode) => [mode, t(ENEMY_MODE_KEYS[mode])])}
            description={t('workbench.arena.mode_line')}
          />
          <Button
            variant="outline"
            className="self-start"
            disabled={status !== 'running'}
            onClick={() => gameRef.current?.respawnEnemies()}
          >
            <RotateCcwIcon />
            {t('workbench.arena.bring_back')}
          </Button>
        </Group>

        <Group title={t('workbench.arena.player')}>
          {/* A character is picked from two, as in the editor. */}
          {content.characters.length > 1 && (
            <Controller
              name="character"
              control={control}
              render={({ field }) => (
                <Labelled label={t('editor.character.pick')}>
                  {(labelId) => (
                    <Select
                      value={field.value}
                      onValueChange={(next) => next && field.onChange(next)}
                    >
                      <SelectTrigger aria-labelledby={labelId} className="w-full">
                        <SelectValue>
                          {(value: string | null) =>
                            content.characters.find(({ id }) => id === value)?.label ?? ''
                          }
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {content.characters.map(({ id, label }) => (
                          <SelectItem key={id} value={id}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </Labelled>
              )}
            />
          )}
          <Toggle
            name="untouchable"
            label={t('workbench.arena.untouchable')}
            description={t('workbench.arena.untouchable_line')}
            control={control}
          />
          <Toggle
            name="drones"
            label={t('workbench.arena.drones')}
            description={t('workbench.arena.drones_line')}
            control={control}
          />
          {flying && <DroneSlots content={content} control={control} slots={squad.length} />}
        </Group>

        <Group title={t('workbench.arena.time')}>
          <Choice
            name="speed"
            label={t('workbench.arena.speed')}
            control={control}
            options={ARENA_SPEEDS.map((speed) => [
              speed,
              `${speedFraction(speed)}${t('units.times')}`,
            ])}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={status !== 'running'}
              onClick={() => setPaused((was) => !was)}
            >
              {paused ? <PlayIcon /> : <PauseIcon />}
              {paused ? t('workbench.arena.resume') : t('workbench.arena.pause')}
            </Button>
            <Button
              variant="outline"
              disabled={status !== 'running' || !paused}
              onClick={() => gameRef.current?.stepOnce()}
            >
              <StepForwardIcon />
              {t('workbench.arena.step')}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">{t('workbench.arena.time_line')}</p>
        </Group>

        <Group title={t('workbench.arena.debug')}>
          <Toggle
            name="debug"
            label={t('workbench.arena.physics_debug')}
            description={t('workbench.arena.physics_debug_line')}
            control={control}
          />
        </Group>

        <Group title={t('workbench.arena.chance')}>
          <Field data-invalid={errors.seed ? true : undefined} className="gap-1.5">
            <FieldLabel htmlFor="arena-seed">{t('workbench.arena.seed')}</FieldLabel>
            <div className="flex gap-2">
              <Input
                id="arena-seed"
                inputMode="numeric"
                autoComplete="off"
                aria-invalid={errors.seed ? true : undefined}
                {...register('seed')}
              />
              <Button variant="outline" onClick={newSeed}>
                <DicesIcon />
                {t('workbench.arena.new_seed')}
              </Button>
            </div>
            <FieldDescription className="text-xs">
              {t('workbench.arena.seed_line', { seed: run.seed })}
            </FieldDescription>
            <FieldError
              errors={[
                errors.seed && {
                  // The schema's message is a key; the range goes into it here.
                  message: t(errors.seed.message as StudioMessageKey, {
                    min: MIN_SEED,
                    max: MAX_SEED,
                  }),
                },
              ]}
            />
          </Field>
          <Button type="submit" className="self-start">
            <RefreshCwIcon />
            {t('workbench.arena.restart')}
          </Button>
        </Group>
      </form>

      <div className="relative min-h-[420px] overflow-hidden bg-[#9ccbea]">
        {/* `application` is the ARIA role for a surface that takes its own keyboard input, so it
          is focusable and interactive; jsx-a11y just doesn't count it as either. */}
        {/* oxlint-disable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}
        <div
          ref={containerRef}
          role="application"
          aria-label={t('workbench.arena.game', {
            level: levelName,
            number: Math.min(run.count, patrolsOf(content, run.level)),
            type: typeLabel,
          })}
          tabIndex={0}
          className="absolute inset-0 cursor-pointer touch-none outline-none select-none"
          onKeyDown={onGameKeyDown}
        />
        {/* oxlint-enable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}

        {status === 'loading' && (
          <p className="absolute inset-0 grid place-items-center text-sm text-slate-700">
            {t('common.loading')}
          </p>
        )}
        {status === 'error' && (
          <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-slate-700">
            {t('workbench.arena.error')}
          </p>
        )}
        {status === 'running' && (
          <>
            <Crosshair />
            <PlayerHud hud={hud} maxHealth={maxHealth} enemiesDown={enemiesDown} />
            <LoadingBar
              progress={loading}
              className="absolute bottom-4 left-1/2 -translate-x-1/2"
            />
            <ControlsHint
              playing={locked}
              slots={slots}
              onPlay={() => gameRef.current?.play()}
              className="absolute bottom-4 left-4"
            />
            <div className="pointer-events-none absolute top-4 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2">
              {locked && <MouseHint />}
              {paused && (
                <p className="rounded-md bg-background/90 px-3 py-1 text-sm font-medium text-foreground shadow-sm">
                  {t('workbench.arena.paused')}
                </p>
              )}
            </div>
            {debug && <PhysicsDebugLegend className="absolute top-4 right-4" />}
          </>
        )}
      </div>
    </div>
  );
};

interface GroupProps {
  title: string;
  children: ReactNode;
}

/** A part of the controls, named by its heading. */
const Group: FC<GroupProps> = ({ title, children }) => {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 id={headingId} className="text-sm font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
};

interface LabelledProps {
  label: string;
  description?: string;
  /** The control, given the id of its label. */
  children: (labelId: string) => ReactNode;
}

/** A control with its label above it, and a line under it. */
const Labelled: FC<LabelledProps> = ({ label, description, children }) => {
  const labelId = useId();

  return (
    <Field className="gap-1.5">
      <FieldLabel id={labelId}>{label}</FieldLabel>
      {children(labelId)}
      {description && <FieldDescription className="text-xs">{description}</FieldDescription>}
    </Field>
  );
};

/** A field of the form that is picked from a few values. */
type ChoiceName = 'count' | 'mode' | 'speed';

interface ChoiceProps {
  name: ChoiceName;
  label: string;
  control: ArenaControl;
  /** Each value, and what its button says. */
  options: ReadonlyArray<readonly [string | number, string]>;
  description?: string;
}

/** One of a few values, as a row of buttons. */
const Choice: FC<ChoiceProps> = ({ name, label, control, options, description }) => (
  <Controller
    name={name}
    control={control}
    render={({ field }) => (
      <Labelled label={label} description={description}>
        {(labelId) => (
          // In a div: a field stretches what it holds, and the row of buttons is as wide as they are.
          <div>
            <ToggleGroup
              aria-labelledby={labelId}
              variant="outline"
              size="sm"
              spacing={0}
              value={[String(field.value)]}
              onValueChange={(next: string[]) => {
                const picked = options.find(([value]) => String(value) === next[0]);
                if (picked) {
                  field.onChange(picked[0]);
                }
              }}
            >
              {options.map(([value, text]) => (
                <ToggleGroupItem key={value} value={String(value)}>
                  {text}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        )}
      </Labelled>
    )}
  />
);

interface CountChoiceProps {
  content: Content;
  control: ArenaControl;
}

/** How many enemies: one to as many as the level picked has patrols. */
const CountChoice: FC<CountChoiceProps> = ({ content, control }) => {
  const { t } = useStudioTranslation();
  const level = useWatch({ control, name: 'level' });
  const counts = Array.from({ length: patrolsOf(content, level) }, (_, index) => index + 1);

  return (
    <Choice
      name="count"
      label={t('workbench.arena.count')}
      control={control}
      options={counts.map((count) => [count, String(count)])}
      description={counts.length === 0 ? t('workbench.arena.no_patrols') : undefined}
    />
  );
};

/** Whether two lists of types of drone are the same, slot by slot. */
function sameTypes(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((type, slot) => type === b[slot]);
}

interface DroneSlotsProps {
  content: Content;
  control: ArenaControl;
  /** How many slots she has (`carries.drones`): one picker each. */
  slots: number;
}

/**
 * One picker a slot of hers while her drones fly, each listing every type of drone and opening on
 * her own loadout's (`arenaSquad`). A change flies at once (`setDrones`, through the form's
 * report), in slot order; the game gives out the lanes by the types' order. No slot is ever empty.
 */
const DroneSlots: FC<DroneSlotsProps> = ({ content, control, slots }) => {
  const { t } = useStudioTranslation();

  return (
    <>
      {Array.from({ length: slots }, (_, slot) => (
        <Controller
          key={slot}
          name={`squad.${slot}`}
          control={control}
          render={({ field }) => (
            <Labelled label={t('workbench.arena.drone_slot', { slot: slot + 1 })}>
              {(labelId) => (
                <Select value={field.value} onValueChange={(next) => next && field.onChange(next)}>
                  <SelectTrigger aria-labelledby={labelId} className="w-full">
                    <SelectValue>
                      {(value: string | null) =>
                        content.drones.find(({ id }) => id === value)?.label ?? ''
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {content.drones.map(({ id, label }) => (
                      <SelectItem key={id} value={id}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Labelled>
          )}
        />
      ))}
    </>
  );
};

interface ToggleProps {
  name: 'untouchable' | 'drones' | 'debug';
  label: string;
  description: string;
  control: ArenaControl;
}

/** An on/off setting, as a switch beside its label. */
const Toggle: FC<ToggleProps> = ({ name, label, description, control }) => {
  const id = useId();

  return (
    <Controller
      name={name}
      control={control}
      render={({ field }) => (
        <Field orientation="horizontal" className="items-start justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            <FieldDescription className="text-xs">{description}</FieldDescription>
          </div>
          <Switch id={id} checked={field.value} onCheckedChange={field.onChange} />
        </Field>
      )}
    />
  );
};

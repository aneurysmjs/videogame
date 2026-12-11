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
  useRef,
  useState,
} from 'react';
import { type Control, Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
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
import type { MessageKey } from '@/lib/i18n';
import { ControlsHint } from '@/modules/game/components/ControlsHint';
import { LoadingBar } from '@/modules/game/components/LoadingBar';
import { PlayerHud } from '@/modules/game/components/PlayerHud';
import type { Game } from '@/modules/game/engine/createGame';
import type { AssetProgress, AssetStore } from '@/modules/game/infra/assetStore';
import { ARENA, arenaLevel } from '@/modules/game/lib/arena';
import type { Content } from '@/modules/game/lib/content';
import { type EnemyMode, ENEMY_MODES } from '@/modules/game/lib/enemies';
import { type HudState, INITIAL_HUD, reportHealth } from '@/modules/game/lib/hud';
import { VITALS } from '@/modules/game/lib/vitals';
import {
  type ArenaForm,
  arenaSchema,
  type ArenaSettings,
  MAX_SEED,
  MIN_SEED,
} from '@/modules/workbench/infra/arena.schema';
import { ARENA_SPEEDS, arenaContent, arenaTuning } from '@/modules/workbench/lib/arena';

type Status = 'loading' | 'running' | 'error';

/** The arena form's control: it holds an `ArenaForm`, and gives `ArenaSettings`. */
type ArenaControl = Control<ArenaForm, unknown, ArenaSettings>;

/** What a game in the arena was started with: a new one is started when any of it changes. */
interface Run {
  type: string;
  count: number;
  seed: number;
  /** Bumped by Restart: the same settings, a new game. */
  session: number;
}

const COUNTS = Array.from({ length: ARENA.most }, (_, index) => index + 1);

/** Another seed than `now`, from `MIN_SEED` to `MAX_SEED`. */
function otherSeed(now: number): number {
  const seed = MIN_SEED + Math.floor(Math.random() * (MAX_SEED - MIN_SEED));
  return seed >= now ? seed + 1 : seed;
}

/** How each of `EnemyMode` is named in the arena (keys of the locale files). */
const ENEMY_MODE_KEYS: Record<EnemyMode, MessageKey> = {
  fighting: 'workbench.arena.mode.fighting',
  patrolling: 'workbench.arena.mode.patrolling',
  frozen: 'workbench.arena.mode.frozen',
};

/** A speed as its button says it, before its unit (`units.times`, "×"): `0.25` is "¼". */
function speedFraction(speed: number): string {
  const fractions: Record<number, string> = { 1: '1', 0.5: '½', 0.25: '¼', 0.1: '⅒' };
  return fractions[speed] ?? String(speed);
}

interface ArenaTabProps {
  /** The definitions as the workbench has them: what the arena plays. */
  content: Content;
  store: AssetStore;
}

/**
 * The workbench's Arena tab: the real game (`createGame`) in a small level (`arenaLevel`) with a
 * roster of one type, to watch it walk, fire, be cut and fall. How many there are, the type and
 * the seed start a new game; what the enemies do, whether the player can be hurt, the drones and
 * the speed change the game running. Paused, it goes a step at a time. A seed replays a fight:
 * the same seed, the same moves, the same game.
 */
export const ArenaTab: FC<ArenaTabProps> = ({ content, store }) => {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [focused, setFocused] = useState(false);
  const [paused, setPaused] = useState(false);

  const [initial] = useState<ArenaSettings>(() => ({
    type: content.enemies[0]?.id ?? '',
    count: 3,
    mode: 'fighting',
    untouchable: true,
    drones: false,
    speed: 1,
    // Every arena starts on the same seed: what it rolls is the same each time it opens.
    seed: MIN_SEED,
  }));
  /** The latest valid settings: what a new game starts with, and what is applied as it runs. */
  const settings = useRef(initial);
  const [run, setRun] = useState<Run>({
    type: initial.type,
    count: initial.count,
    seed: initial.seed,
    session: 0,
  });

  // What the game reports goes into stores: only what shows it is drawn again.
  const [hud] = useState(() => createLatest<HudState>(INITIAL_HUD));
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

  /** A new game with `next`'s type, count and seed. */
  const restart = (next: ArenaSettings) => {
    setStatus('loading');
    enemiesDown.set(0);
    onPlayerHealth(VITALS.maxHealth);
    setRun(({ session }) => ({
      type: next.type,
      count: next.count,
      seed: next.seed,
      session: session + 1,
    }));
  };

  // What changes the game running is applied to it; the type or how many start a new one. The
  // seed starts one only when asked (Restart, Enter, New seed), not at every digit typed.
  const report = useEffectEvent((values: unknown) => {
    const parsed = arenaSchema.safeParse(values);
    if (!parsed.success) {
      return;
    }

    const before = settings.current;
    const next = parsed.data;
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
    const played = arenaContent(content, run.type);
    if (next.drones !== before.drones && played) {
      game?.setTuning(arenaTuning(played, next.drones));
    }
    if (next.type !== run.type || next.count !== run.count) {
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
      const played = arenaContent(content, run.type);
      if (!played) {
        return null;
      }

      const { mode, untouchable, drones, speed } = settings.current;
      const game = createGame(container, {
        level: arenaLevel(run.count),
        content: played,
        tuning: arenaTuning(played, drones),
        seed: run.seed,
        assets: store,
        enemyMode: mode,
        untouchable,
        events: { onEnemiesDown: enemiesDown.set, onPlayerHealth, onLoading: loading.set },
      });
      game.setTimeScale(speed);
      game.setPaused(paused);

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
    import('@/modules/game/engine/createGame')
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
    };
  }, [run, store]);

  useEffect(() => {
    gameRef.current?.setPaused(paused);
  }, [paused]);

  const newSeed = () => {
    const seed = otherSeed(settings.current.seed);
    setValue('seed', String(seed), { shouldValidate: true });
    restart({ ...settings.current, seed });
  };

  const onGameKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !event.repeat) {
      event.preventDefault();
      setPaused((was) => !was);
    }
  };

  const typeLabel = content.enemies.find(({ id }) => id === run.type)?.label ?? run.type;

  return (
    <div className="grid h-full min-h-0 grid-cols-1 md:grid-cols-[300px_1fr]">
      <form
        aria-label={t('workbench.arena.form')}
        className="flex min-h-0 flex-col gap-6 overflow-y-auto border-r p-4"
        onSubmit={handleSubmit(restart)}
      >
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
          <Choice
            name="count"
            label={t('workbench.arena.count')}
            control={control}
            options={COUNTS.map((count) => [count, String(count)])}
          />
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
                  message: t(errors.seed.message as MessageKey, { min: MIN_SEED, max: MAX_SEED }),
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
          aria-label={t('workbench.arena.game', { number: run.count, type: typeLabel })}
          tabIndex={0}
          className="absolute inset-0 cursor-crosshair touch-none outline-none select-none"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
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
            <PlayerHud hud={hud} enemiesDown={enemiesDown} />
            <LoadingBar
              progress={loading}
              className="absolute bottom-4 left-1/2 -translate-x-1/2"
            />
            <ControlsHint
              playing={focused}
              onPlay={() => containerRef.current?.focus()}
              className="absolute bottom-4 left-4"
            />
            {paused && (
              <p className="absolute top-4 left-1/2 -translate-x-1/2 rounded-md bg-background/90 px-3 py-1 text-sm font-medium text-foreground shadow-sm">
                {t('workbench.arena.paused')}
              </p>
            )}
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

interface ToggleProps {
  name: 'untouchable' | 'drones';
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

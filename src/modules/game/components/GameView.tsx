import { Link } from '@tanstack/react-router';
import { MousePointerClickIcon } from 'lucide-react';
import {
  type FC,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffectEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { createLatest } from '@/lib/createLatest';
import { AimAreaRing } from '@/modules/game/components/AimAreaRing';
import { ChargeIndicator } from '@/modules/game/components/ChargeIndicator';
import { Crosshair } from '@/modules/game/components/Crosshair';
import { GameToolbar } from '@/modules/game/components/GameToolbar';
import { HelpMenu } from '@/modules/game/components/HelpMenu';
import { InterceptorAmmo } from '@/modules/game/components/InterceptorAmmo';
import { LoadingBar } from '@/modules/game/components/LoadingBar';
import { MouseHint } from '@/modules/game/components/MouseHint';
import { PauseMenu } from '@/modules/game/components/PauseMenu';
import { FinalScore, PlayerHud } from '@/modules/game/components/PlayerHud';
import { WeaponBar } from '@/modules/game/components/WeaponBar';
import type { Game } from '@/modules/game/engine/createGame';
import type { MakeDrawer } from '@/modules/game/engine/drawer';
import type { MakeOverlay } from '@/modules/game/engine/frame';
import { type GameRun, type GameRuns, NO_RUNS } from '@/modules/game/hooks/useGameRuns';
import {
  type AssetProgress,
  type AssetStore,
  createAssetStore,
} from '@/modules/game/infra/assetStore';
import { CONTENT, DEFAULT_TUNING, GAME_LEVEL } from '@/modules/game/infra/content';
import { loadEngine } from '@/modules/game/infra/loadEngine';
import { DEFAULT_LOOK } from '@/modules/game/infra/look';
import { modelFileSize } from '@/modules/game/infra/propModels';
import { characterTuningOf } from '@/modules/game/lib/character';
import type { Loadout } from '@/modules/game/lib/content';
import {
  type HudState,
  initialHud,
  INITIAL_WEAPON_HUD,
  NO_SQUAD_AMMO,
  reportHealth,
  retuneHealth,
  type SquadAmmo,
  type WeaponHud,
  weaponSlots,
} from '@/modules/game/lib/hud';
import { characterOf, defaultCharacter, defaultLoadout } from '@/modules/game/lib/loadout';
import type { Look } from '@/modules/game/lib/look';
import type { Quality } from '@/modules/game/lib/quality';
import { clockTime, type RunEnding } from '@/modules/game/lib/run';
import { sameData } from '@/modules/game/lib/stableJson';
import type { GameStats } from '@/modules/game/lib/stats';
import type { Tuning } from '@/modules/game/lib/tuning';

type Status = 'loading' | 'running' | 'error';

/** The menu over the game, if one is open: the pause menu, or the Help panel. Either pauses it. */
type OpenMenu = 'pause' | 'help' | null;

/** The first character's own loadout (her file's), played when the page gives none. */
const HER_LOADOUT = defaultLoadout(defaultCharacter(CONTENT));

/**
 * What a game is shown with: the admin's tools, which the studio puts in (`EditableGame`). The
 * game knows them only as these places; a player's game has none.
 */
export interface GameTools {
  /** In the game's toolbar, before the menu (the editor's button). */
  toolbar?: ReactNode;
  /** Over the game while it plays (what frames cost). */
  overlay?: ReactNode;
  /**
   * Beside the game, which narrows to make room (the editor's sidebar), so the game area, and
   * with it what "the middle of the screen" means to the camera, is only what is left visible.
   * Shown while a game is on: not over an error, nor beside the exit screen.
   */
  aside?: ReactNode;
  /** The tools are in use (the editor open): letting go of the mouse to use them pauses nothing. */
  inUse?: boolean;
  /**
   * Under the words a game that could not be drawn is told with, where the other tools do not
   * show (the way back from a renderer that cannot start).
   */
  failed?: ReactNode;
  /**
   * Drawn in the game's own scene, over what it draws (`Game.setOverlay`: the physics debug
   * view), or `null` for nothing. A change goes to the game running; a new game starts with it.
   * Left out, the game is never asked.
   */
  debug?: MakeOverlay | null;
}

/** What a game is started with, besides what the view holds. */
interface StartGameParams {
  createGame: typeof import('@/modules/game/engine/createGame').createGame;
  container: HTMLElement;
  /** What makes the renderer picked, its code fetched: the engine's own without. */
  drawer: MakeDrawer | undefined;
  /** Called when what draws the game cannot go on (`GameEvents.onFailure`). */
  onFailure: (error: unknown) => void;
}

interface GameViewProps {
  /** The level to play, by its id (`content/levels/<id>.json`): the game's own by default. */
  level?: string;
  /**
   * Who plays and the weapons she carries, on her keys in its order: her own by default. The HUD
   * lists what the game plays; Restart and Play again keep it, and a change starts a new game with
   * it, as a change of level does. The picker keeps her to her cap (`loadoutProblems`): the game
   * plays any loadout of her keys.
   */
  loadout?: Loadout;
  /**
   * The settings the game plays with: a change goes to the game running, and a new game (Restart,
   * Play again) starts with the latest. The content's by default.
   */
  tuning?: Tuning;
  /**
   * The look the picture is drawn with (`lib/look.ts`): a change goes to the game running, and a
   * new game starts with the latest. What ships (`content/look.json`) by default; the studio's
   * editor gives its own.
   */
  look?: Look;
  /**
   * Fetches what makes the renderer that draws the game, or nothing for today's
   * (`infra/loadDrawer.ts`): given by the studio's editor to try three.js's new one, and never by
   * a player's page, which so holds none of it. A change starts a new game: keep it the same
   * from render to render.
   */
  loadDrawer?: () => Promise<MakeDrawer | undefined>;
  /**
   * How much of the picture the game is drawn with (`lib/quality.ts`). Not given, the engine
   * reads the tier the player picked on the Preferences page as it makes each game
   * (`storedQuality`): that page is another, so a pick is in force by the time a game is made,
   * and this one carries nothing of the tiers. The studio's editor gives its own (the tier, at
   * the render scale the admin set). A change starts a new game: keep it the same from render
   * to render.
   */
  quality?: Quality;
  /**
   * Where each game's run is kept (`useGameRuns`: the player's account, with an API). A game begins
   * its run as the mouse is first taken, and ends it as the game ends: Exit, Restart, or leaving.
   * None by default.
   */
  runs?: GameRuns;
  /**
   * The page's files, shared with whatever else draws them (the editor's model previews): each
   * fetched once. Read once; one of the view's own by default.
   */
  assets?: AssetStore;
  /** What frames cost, every `STATS.every` seconds. Without it, nothing is measured. */
  onStats?: (stats: GameStats) => void;
  /** The admin's tools, in their places round the game. None by default. */
  tools?: GameTools;
  /**
   * Back to the screen the loadout is picked on, from the exit screen and the pause menu ("Change
   * loadout"): the page that holds the loadout shows it, and starts a new game with the pick. From
   * the pause menu the game ends as Exit ends it (its run ends `exit`). Without it, neither shows
   * the button: the game never imports the screen.
   */
  onChangeLoadout?: () => void;
}

/**
 * The React boundary of the game. React owns the element, the HUD and the menu; the engine owns
 * everything inside the canvas. They meet in one effect (create on mount, dispose on unmount) and
 * through the `Game` handle: the tuning and the pause go in through it. It knows nothing of the
 * editor: the studio wraps it (`EditableGame`), and puts its tools in the places `tools` names.
 */
export const GameView: FC<GameViewProps> = ({
  level = GAME_LEVEL,
  loadout = HER_LOADOUT,
  tuning = DEFAULT_TUNING,
  look = DEFAULT_LOOK,
  loadDrawer,
  quality,
  runs = NO_RUNS,
  assets,
  onStats,
  tools,
  onChangeLoadout,
}) => {
  const { t } = useTranslation();
  /**
   * What the loadout is, as a word: a new game starts when it changes, not when the page hands over
   * another object of the same weapons.
   */
  const loadoutKey = `${loadout.character}:${loadout.weapons.join(',')}`;
  /** Her weapons on their keys, as the HUD names them: those of the loadout the game plays. */
  const slots = useMemo(() => weaponSlots(CONTENT, loadout), [loadout]);
  /** All of her health, as the HUD shows it: her character's, as tuned now. */
  const maxHealth = characterTuningOf({
    tuning,
    character: characterOf(CONTENT, loadout.character),
  }).health;
  const containerRef = useRef<HTMLDivElement>(null);
  const playAgainRef = useRef<HTMLButtonElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  /** The pointer is locked to the game: she aims with the mouse. */
  const [locked, setLocked] = useState(false);
  const [menu, setMenu] = useState<OpenMenu>(null);
  /**
   * A new game waits, standing still, until the mouse is first taken: until then she cannot aim,
   * and enemies would shoot her where she stands.
   */
  const [waiting, setWaiting] = useState(true);
  const [exited, setExited] = useState(false);
  /** Bumped to throw the game away and start a new one. */
  const [session, setSession] = useState(0);
  /** The game's run, once the mouse was first taken; ended, and let go of, as the game ends. */
  const runRef = useRef<GameRun | null>(null);
  /** How the game is ending: set by Exit and Restart, and `left` otherwise (the view went). */
  const endingRef = useRef<RunEnding>('left');
  /**
   * The run of the game ended by Exit: null if it had none (the mouse never taken). The exit screen
   * shows the best the API answered for this run alone, never one a game before it came to.
   */
  const [exitedRun, setExitedRun] = useState<GameRun | null>(null);
  /**
   * What the game reports as it plays (health, score) is kept out of this component's state: only
   * what shows it reads it (`PlayerHud`). Health is reported on every point, a dozen times a second
   * while it comes back, and each report drawing this view would draw it again, and with it
   * whatever it holds.
   */
  const [hud] = useState(() => createLatest<HudState>(initialHud(maxHealth)));
  const [enemiesDown] = useState(() => createLatest(0));
  const [weapon] = useState(() => createLatest<WeaponHud>(INITIAL_WEAPON_HUD));
  /** How far the crosshair opens: her weapon's spread, in pixels. */
  const [spread] = useState(() => createLatest(0));
  /** How full the charge of the weapon in her hand is: what the charge indicator shows. */
  const [charge] = useState(() => createLatest(0));
  /** How far round the crosshair the aim area of the weapon in her hand reaches, in pixels. */
  const [aimArea] = useState(() => createLatest(0));
  /** Whether she looks through a scope: its red dot takes the crosshair's place. */
  const [scoped] = useState(() => createLatest(false));
  /** What her drones' interceptors have left: none until a game says what its squad holds. */
  const [interceptors] = useState(() => createLatest<SquadAmmo>(NO_SQUAD_AMMO));
  const [loading] = useState(() => createLatest<AssetProgress>({ loaded: 0, total: 0 }));
  /**
   * The page's files: each fetched once. Never disposed: each user lets go of what it holds, so
   * an idle store holds nothing.
   */
  const [assetStore] = useState(() => assets ?? createAssetStore({ sizeOf: modelFileSize }));
  const onPlayerHealth = useCallback(
    (health: number) => hud.set(reportHealth(hud.get(), health)),
    [hud],
  );
  const onHealthRetuned = useCallback(
    (health: number) => hud.set(retuneHealth(hud.get(), health)),
    [hud],
  );

  /**
   * The mouse was taken, or let go of (Escape, another window). Letting go pauses, as Escape
   * always has; not with the tools in use (the editor open): the admin lets go of the mouse to use
   * them, and watches the game take each change. Taking it carries on (a click on the paused game
   * takes it).
   */
  const onPointerLock = useEffectEvent((now: boolean) => {
    setLocked(now);

    // The game begins as the mouse is first taken: its run with it.
    const game = gameRef.current;
    if (now && game && runRef.current === null) {
      runRef.current = runs.begin({
        level,
        tuningChanged: !sameData(tuning, DEFAULT_TUNING),
        played: () => game.played(),
      });
    }

    if (now) {
      setMenu(null);
      setWaiting(false);
    } else if (!tools?.inUse) {
      setMenu('pause');
    }
  });

  // Reads the tuning as it is when the game starts, without restarting it on every change.
  const startGame = useEffectEvent(
    ({ createGame, container, drawer, onFailure }: StartGameParams) => {
      const game = createGame(container, {
        level,
        loadout,
        drawer,
        quality,
        events: {
          onFailure,
          onEnemiesDown: enemiesDown.set,
          onPlayerHealth,
          onHealthRetuned,
          onWeapon: weapon.set,
          onSpread: spread.set,
          onCharge: charge.set,
          onAimArea: aimArea.set,
          onScoped: scoped.set,
          onInterceptors: interceptors.set,
          // Only the admin's tools show what frames cost; for everyone else nothing is measured.
          onStats,
          onLoading: loading.set,
          onPointerLock,
        },
        assets: assetStore,
        tuning,
        look,
      });
      if (tools?.debug) {
        game.setOverlay(tools.debug);
      }

      return game;
    },
  );

  useEffect(() => {
    const container = containerRef.current;
    // A new game ends by leaving unless Exit or Restart says otherwise.
    endingRef.current = 'left';

    if (!container || exited) {
      return;
    }
    // The game has the focus as it opens, while it loads too: whatever started it (Start, Play
    // again, Restart) is gone, and its keys (Enter, to take the mouse) go to it.
    container.focus({ preventScroll: true });

    let game: Game | undefined;
    let cancelled = false;

    /**
     * The game cannot be played: its code never came, or what draws it could not start, or lost
     * its device since. What there is of it goes, and the page says so.
     */
    const fail = (error: unknown) => {
      console.error(error);

      if (cancelled) {
        return;
      }
      game?.dispose();
      game = undefined;
      gameRef.current = null;
      setLocked(false);
      setStatus('error');
    };

    // Loaded here, not imported at the top: three.js is client-only work, so it stays out of the
    // SSR render and out of the initial bundle. Fetched once: the page may have asked already.
    // The renderer's code is in the engine's, unless the studio picked three.js's new one.
    Promise.all([loadEngine(), loadDrawer?.()])
      .then(([{ createGame }, drawer]) => {
        if (cancelled) {
          return;
        }

        game = startGame({ createGame, container, drawer, onFailure: fail });
        gameRef.current = game;
        setStatus('running');
      })
      .catch(fail);

    return () => {
      cancelled = true;
      // The game ends here, however it ends, and its run with it: read before it is disposed.
      runRef.current?.end(endingRef.current);
      runRef.current = null;
      game?.dispose();
      gameRef.current = null;
      // A game disposed says nothing: the next one starts with the mouse free.
      setLocked(false);
    };
  }, [session, exited, level, loadoutKey, loadDrawer, quality]);

  // The game stands still while a menu is open (pause or Help), and until the mouse is first
  // taken. Said again once a game is running, which starts it waiting.
  useEffect(() => {
    gameRef.current?.setPaused(menu !== null || waiting);
  }, [menu, waiting, status]);

  // Out of the game, the way back in has the focus.
  useEffect(() => {
    if (exited) {
      playAgainRef.current?.focus();
    }
  }, [exited]);

  // A change of settings goes to the game running (a new one starts with the latest: `startGame`).
  useEffect(() => {
    gameRef.current?.setTuning(tuning);
  }, [tuning]);

  // So does a change of look, which only the studio's editor makes.
  useEffect(() => {
    gameRef.current?.setLook(look);
  }, [look]);

  // So does the debug view switched on or off; a game that was never given one is never asked.
  const debug = tools?.debug;
  useEffect(() => {
    if (debug !== undefined) {
      gameRef.current?.setOverlay(debug);
    }
  }, [debug]);

  const playing = status === 'running' && !exited;
  const finished =
    exitedRun !== null && runs.exited?.run === exitedRun ? runs.exited.finished : undefined;

  /** A fresh game: health, score and the level start over; the tuning stays. */
  const startOver = () => {
    endingRef.current = 'restart';
    setMenu(null);
    setWaiting(true);
    setExited(false);
    setStatus('loading');
    enemiesDown.set(0);
    onPlayerHealth(maxHealth);
    weapon.set(INITIAL_WEAPON_HUD);
    charge.set(0);
    setSession((count) => count + 1);
  };

  /** Take the mouse again (from a click or a key: browsers lock the pointer only then). */
  const play = () => gameRef.current?.play();

  /** Back to the game from the menu, the mouse taken again when Resume was clicked. */
  const resume = () => {
    setMenu(null);
    play();
  };

  /** The game ends as Exit ends it: its run `exit`, and the exit screen, its best with it. */
  const exit = () => {
    endingRef.current = 'exit';
    setExitedRun(runRef.current);
    setMenu(null);
    setExited(true);
  };

  /** Out of the game to change her loadout: it ends as Exit ends it, and the page shows its screen. */
  const changeLoadout = () => {
    if (!exited) {
      exit();
    }
    onChangeLoadout?.();
  };

  // With the pointer locked, Escape is the browser's: it lets go, and that pauses (above). Enter on
  // the game with the mouse free takes it, as a click does: a keyboard alone starts a game.
  const onGameKeyDown = (event: KeyboardEvent) => {
    if (event.repeat || !playing) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      setMenu('pause');
    } else if (event.key === 'Enter' && !locked) {
      event.preventDefault();
      play();
    }
  };

  /** A game is on: the tools beside it are shown, as is the toolbar (unless the mouse is locked). */
  const on = status !== 'error' && !exited;

  return (
    <div className="flex size-full min-h-0">
      <div className="relative min-w-0 flex-1 overflow-hidden bg-[#9ccbea]">
        {/* `application` is the ARIA role for a surface that takes its own keyboard input, so it
          is focusable and interactive; jsx-a11y just doesn't count it as either. */}
        {/* oxlint-disable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}
        <div
          ref={containerRef}
          role="application"
          aria-label={t('game.view.label')}
          tabIndex={exited ? -1 : 0}
          className="absolute inset-0 cursor-pointer touch-none outline-none select-none"
          onKeyDown={onGameKeyDown}
        />
        {/* oxlint-enable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}

        {status === 'loading' && !exited && (
          <p className="absolute inset-0 grid place-items-center text-sm text-slate-700">
            {t('common.loading')}
          </p>
        )}

        {status === 'error' && (
          <div className="absolute inset-0 grid place-content-center justify-items-center gap-3 p-6 text-center text-sm text-slate-700">
            <p>{t('game.view.error')}</p>
            {tools?.failed}
          </div>
        )}

        {/* Stays mounted while a new game loads, so its buttons don't blink. With the mouse
          locked it can't be clicked: in its place, how to get the cursor back. */}
        {on && locked && <MouseHint className="absolute top-4 left-1/2 -translate-x-1/2" />}
        {on && !locked && (
          <GameToolbar
            onOpenMenu={() => setMenu('pause')}
            onOpenHelp={() => setMenu('help')}
            tools={tools?.toolbar}
            className="absolute top-4 left-1/2 -translate-x-1/2"
          />
        )}

        {playing && (
          <>
            <AimAreaRing radius={aimArea} charge={charge} weapon={weapon} />
            <Crosshair spread={spread} weapon={weapon} scoped={scoped} />
            <ChargeIndicator charge={charge} aimArea={aimArea} />
            <PlayerHud hud={hud} maxHealth={maxHealth} enemiesDown={enemiesDown}>
              <InterceptorAmmo ammo={interceptors} />
            </PlayerHud>
            <WeaponBar slots={slots} weapon={weapon} className="absolute right-4 bottom-4" />
            <LoadingBar
              progress={loading}
              className="absolute bottom-4 left-1/2 -translate-x-1/2"
            />
            {tools?.overlay}
            {/* The keys are in Help (the toolbar's, the menu's): the corner keeps only the way in. */}
            {!locked && menu === null && (
              <Button onClick={play} className="absolute bottom-4 left-4 shadow-md">
                <MousePointerClickIcon />
                {t('game.controls.play')}
              </Button>
            )}
          </>
        )}

        {exited && (
          <div className="absolute inset-0 grid place-items-center p-6">
            <div className="flex flex-col items-center gap-3 rounded-xl bg-background/90 p-6 text-center text-foreground shadow-md backdrop-blur">
              <h2 className="text-lg font-semibold">{t('game.exit.title')}</h2>
              <p className="text-sm text-muted-foreground">
                <Trans
                  i18nKey="game.exit.score"
                  components={{ score: <FinalScore enemiesDown={enemiesDown} /> }}
                />
              </p>
              {finished?.best && (
                <p className="text-sm text-muted-foreground">
                  {finished.newBest && (
                    <span className="font-semibold text-foreground">
                      {t('game.exit.new_best')}{' '}
                    </span>
                  )}
                  <Trans
                    i18nKey="game.exit.best"
                    count={finished.best.enemies_down}
                    values={{ time: clockTime(finished.best.game_seconds) }}
                    components={{ score: <span className="font-semibold text-foreground" /> }}
                  />
                </p>
              )}
              {finished?.place && (
                <p className="text-sm text-muted-foreground">
                  {/* The best's place, not this game's: a game that did not beat it has none. */}
                  <Trans
                    i18nKey="game.exit.place"
                    count={finished.place.players}
                    values={{ rank: finished.place.rank }}
                    components={{ rank: <span className="font-semibold text-foreground" /> }}
                  />{' '}
                  <Link
                    to="/leaderboard"
                    className="font-medium text-foreground underline underline-offset-4"
                  >
                    {t('game.exit.see_board')}
                  </Link>
                </p>
              )}
              <div className="flex flex-wrap justify-center gap-2">
                <Button ref={playAgainRef} onClick={startOver}>
                  {t('game.exit.play_again')}
                </Button>
                {onChangeLoadout && (
                  <Button variant="outline" onClick={changeLoadout}>
                    {t('game.exit.change_loadout')}
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}

        <PauseMenu
          open={menu === 'pause'}
          onResume={resume}
          onHelp={() => setMenu('help')}
          onRestart={startOver}
          onChangeLoadout={onChangeLoadout && changeLoadout}
          onExit={exit}
        />
        <HelpMenu
          open={menu === 'help'}
          slots={slots}
          onResume={resume}
          onBack={() => setMenu('pause')}
        />
      </div>

      {/* Kept mounted across restarts, like the toolbar. The same element each time this view
        draws: what the game changes here never draws it again. */}
      {on && tools?.aside}
    </div>
  );
};

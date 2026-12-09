import {
  type FC,
  type KeyboardEvent,
  useCallback,
  useEffectEvent,
  useEffect,
  useReducer,
  useRef,
  useState,
} from 'react';
import { Button } from '@/components/ui/button';
import { useCommitPreference } from '@/hooks/useCommitPreference';
import { ControlsHint } from '@/modules/game/components/ControlsHint';
import { DamageFlash } from '@/modules/game/components/DamageFlash';
import { EditorToolbar } from '@/modules/game/components/EditorToolbar';
import { HealthBar } from '@/modules/game/components/HealthBar';
import { PauseMenu } from '@/modules/game/components/PauseMenu';
import { Scoreboard } from '@/modules/game/components/Scoreboard';
import type { Game } from '@/modules/game/engine/createGame';
import { useDebouncedCallback } from '@/modules/game/hooks/useDebouncedCallback';
import { setTuningServerFn } from '@/modules/game/infra/tuning.functions';
import { INITIAL_HUD, reportHealth } from '@/modules/game/lib/hud';
import { level } from '@/modules/game/lib/level';
import { DEFAULT_TUNING, type Tuning } from '@/modules/game/lib/tuning';
import { VITALS } from '@/modules/game/lib/vitals';

type Status = 'loading' | 'running' | 'error';

interface GameViewProps {
  /** The editor's settings as last saved: the game and the editor start from them. */
  savedTuning?: Tuning;
}

/** Saving waits for a slider to stop moving, so a drag is one save, not dozens. */
const SAVE_DELAY = 400;

/**
 * The React boundary of the game. React owns the element, the HUD, the editor and the menu; the
 * engine owns everything inside the canvas. They meet in one effect (create on mount, dispose on
 * unmount) and through the `Game` handle: the editor's tuning and the pause go in through it.
 */
export const GameView: FC<GameViewProps> = ({ savedTuning = DEFAULT_TUNING }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const playAgainRef = useRef<HTMLButtonElement>(null);
  const gameRef = useRef<Game | null>(null);
  /** The editor's latest tuning: a new game (restart, play again) starts with it. */
  const [tuning, setTuning] = useState<Tuning>(savedTuning);
  const commit = useCommitPreference();
  const saveTuning = useDebouncedCallback(
    (next: Tuning) => commit(setTuningServerFn, next),
    SAVE_DELAY,
  );
  const [status, setStatus] = useState<Status>('loading');
  const [focused, setFocused] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [exited, setExited] = useState(false);
  /** Bumped to throw the game away and start a new one. */
  const [session, setSession] = useState(0);
  const [enemiesDown, setEnemiesDown] = useState(0);
  const [hud, onPlayerHealth] = useReducer(reportHealth, INITIAL_HUD);

  // Reads the tuning as it is when the game starts, without restarting it on every change.
  const startGame = useEffectEvent(
    (
      createGame: typeof import('@/modules/game/engine/createGame').createGame,
      container: HTMLElement,
    ) => createGame(container, level, { onEnemiesDown: setEnemiesDown, onPlayerHealth }, tuning),
  );

  useEffect(() => {
    const container = containerRef.current;

    if (!container || exited) {
      return;
    }

    let game: Game | undefined;
    let cancelled = false;

    // Loaded here, not imported at the top: three.js is client-only work, so it stays out of the
    // SSR render and out of the initial bundle.
    import('@/modules/game/engine/createGame')
      .then(({ createGame }) => {
        if (cancelled) {
          return;
        }

        game = startGame(createGame, container);
        gameRef.current = game;
        setStatus('running');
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
  }, [session, exited]);

  // The game stands still while the menu is open.
  useEffect(() => {
    gameRef.current?.setPaused(menuOpen);
  }, [menuOpen]);

  const applyTuning = useCallback(
    (next: Tuning) => {
      setTuning(next);
      gameRef.current?.setTuning(next);
      saveTuning(next);
    },
    [saveTuning],
  );

  const playing = status === 'running' && !exited;

  /** A fresh game: health, score and the level start over; the editor's tuning stays. */
  const startOver = () => {
    setMenuOpen(false);
    setExited(false);
    setStatus('loading');
    setEnemiesDown(0);
    onPlayerHealth(VITALS.maxHealth);
    setSession((count) => count + 1);
  };

  const onGameKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !event.repeat && playing) {
      event.preventDefault();
      setMenuOpen(true);
    }
  };

  return (
    <div className="relative size-full min-h-0 overflow-hidden bg-[#9ccbea]">
      {/* `application` is the ARIA role for a surface that takes its own keyboard input, so it
          is focusable and interactive; jsx-a11y just doesn't count it as either. */}
      {/* oxlint-disable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}
      <div
        ref={containerRef}
        role="application"
        aria-label="Game. W and S walk, A and D turn, Q and E strafe, Space jumps, click to shoot the red robots, and dodge their bolts. Your drones shoot robots that come close. Move the mouse to look around; rest it near the left or right edge to keep turning. Escape pauses."
        tabIndex={exited ? -1 : 0}
        className="absolute inset-0 cursor-crosshair touch-none outline-none select-none"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={onGameKeyDown}
      />
      {/* oxlint-enable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}

      {status === 'loading' && !exited && (
        <p className="absolute inset-0 grid place-items-center text-sm text-slate-700">Loading…</p>
      )}

      {status === 'error' && (
        <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-slate-700">
          The game couldn’t start. Your browser may not support WebGL.
        </p>
      )}

      {/* The editor keeps its settings across restarts, so it stays mounted while loading. */}
      {status !== 'error' && !exited && (
        <EditorToolbar
          initialTuning={tuning}
          onTuningChange={applyTuning}
          onOpenMenu={() => setMenuOpen(true)}
          className="absolute top-4 left-1/2 -translate-x-1/2"
        />
      )}

      {playing && (
        <>
          <DamageFlash hits={hud.hits} />
          <div className="absolute top-4 left-4 flex flex-col items-start gap-2">
            <HealthBar health={hud.health} />
            <Scoreboard enemiesDown={enemiesDown} />
          </div>
          {hud.health === 0 && (
            <p className="pointer-events-none absolute inset-0 grid place-items-center">
              <span className="rounded-lg bg-background/85 px-4 py-2 text-base font-semibold text-foreground shadow-md backdrop-blur">
                You’re down. Back in a moment…
              </span>
            </p>
          )}
          <ControlsHint
            playing={focused}
            onPlay={() => containerRef.current?.focus()}
            className="absolute bottom-4 left-4"
          />
        </>
      )}

      {exited && (
        <div className="absolute inset-0 grid place-items-center p-6">
          <div className="flex flex-col items-center gap-3 rounded-xl bg-background/90 p-6 text-center text-foreground shadow-md backdrop-blur">
            <h2 className="text-lg font-semibold">You left the game</h2>
            <p className="text-sm text-muted-foreground">
              Enemies down: <span className="font-semibold text-foreground">{enemiesDown}</span>
            </p>
            <Button ref={playAgainRef} onClick={startOver}>
              Play again
            </Button>
          </div>
        </div>
      )}

      <PauseMenu
        open={menuOpen}
        onResume={() => setMenuOpen(false)}
        onRestart={startOver}
        onExit={() => {
          setMenuOpen(false);
          setExited(true);
        }}
        returnFocus={exited ? playAgainRef : containerRef}
      />
    </div>
  );
};

import { type FC, useEffect, useReducer, useRef, useState } from 'react';
import { ControlsHint } from '@/modules/game/components/ControlsHint';
import { DamageFlash } from '@/modules/game/components/DamageFlash';
import { HealthBar } from '@/modules/game/components/HealthBar';
import { Scoreboard } from '@/modules/game/components/Scoreboard';
import type { Game } from '@/modules/game/engine/createGame';
import { INITIAL_HUD, reportHealth } from '@/modules/game/lib/hud';
import { level } from '@/modules/game/lib/level';

type Status = 'loading' | 'running' | 'error';

/**
 * The React boundary of the game. React owns the element and the HUD; the engine owns everything
 * inside the canvas. They meet in one effect: create on mount, dispose on unmount.
 */
export const GameView: FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [focused, setFocused] = useState(false);
  const [enemiesDown, setEnemiesDown] = useState(0);
  const [hud, onPlayerHealth] = useReducer(reportHealth, INITIAL_HUD);

  useEffect(() => {
    const container = containerRef.current;

    if (!container) {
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

        game = createGame(container, level, { onEnemiesDown: setEnemiesDown, onPlayerHealth });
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
    };
  }, []);

  return (
    <div className="relative size-full min-h-0 overflow-hidden bg-[#9ccbea]">
      {/* `application` is the ARIA role for a surface that takes its own keyboard input, so it
          is focusable and interactive; jsx-a11y just doesn't count it as either. */}
      {/* oxlint-disable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}
      <div
        ref={containerRef}
        role="application"
        aria-label="Game. W and S walk, A and D turn, Q and E strafe, Space jumps, click to shoot the red robots, and dodge their bolts. Your drones shoot robots that come close. Move the mouse to look around; rest it near the left or right edge to keep turning."
        tabIndex={0}
        className="absolute inset-0 cursor-crosshair touch-none outline-none select-none"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
      {/* oxlint-enable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}

      {status === 'loading' && (
        <p className="absolute inset-0 grid place-items-center text-sm text-slate-700">Loading…</p>
      )}

      {status === 'error' && (
        <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-slate-700">
          The game couldn’t start. Your browser may not support WebGL.
        </p>
      )}

      {status === 'running' && (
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
    </div>
  );
};

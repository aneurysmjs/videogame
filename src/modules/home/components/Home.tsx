import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { useAdminStatus } from '@/modules/auth/hooks/useAdminStatus';
import { GameView } from '@/modules/game/components/GameView';
import { type GameRuns, useGameRuns, useRunOwner } from '@/modules/game/hooks/useGameRuns';
import { CONTENT, DEFAULT_TUNING } from '@/modules/game/infra/content';
import { preloadEngine } from '@/modules/game/infra/loadEngine';
import { PORTRAITS } from '@/modules/game/infra/portraits';
import type { Loadout } from '@/modules/game/lib/content';
import type { Tuning } from '@/modules/game/lib/tuning';
import {
  changeLoadout,
  NEW_VISIT,
  playedLoadout,
  startGame,
  type Visit,
} from '@/modules/home/lib/visit';
import { LoadoutScreen } from '@/modules/loadout/components/LoadoutScreen';
import { readLastCharacter } from '@/modules/loadout/infra/loadout.storage';
import { startingCharacter } from '@/modules/loadout/lib/startingLoadout';
import { Landing } from './Landing';

/**
 * The admin's game, with the studio's tools (the editor, its draft, Save to project). Fetched only
 * when an admin's game is shown: a player's page never holds the studio.
 */
const AdminGame = lazy(() =>
  // oxlint-disable-next-line no-restricted-imports -- the one way into the studio, for an admin only
  import('@/modules/studio/components/AdminGame').then((studio) => ({
    default: studio.AdminGame,
  })),
);

function Loading() {
  return (
    <div className="grid place-items-center">
      <Spinner />
    </div>
  );
}

/**
 * `/`: the setup screen then the game for a signed-in player (`PlayerVisit`), the landing page for
 * everyone else.
 */
export function Home() {
  const { state } = useAuth();
  // Kept here, not in the game, so a game's result is sent as the game is left, and the next
  // game's start waits for it.
  const runs = useGameRuns(useRunOwner());

  // Firebase is still finding out who this is: no landing page flashing past a signed-in player.
  if (state.status === 'loading') {
    return <Loading />;
  }

  if (state.status === 'signed-in') {
    // A different player starts a visit of their own: the screen first, with their pick.
    return <PlayerVisit key={state.user.uid} runs={runs} />;
  }

  return <Landing />;
}

interface PlayerVisitProps {
  runs: GameRuns;
}

/**
 * A signed-in player's visit (`lib/visit.ts`): the setup screen before the first game, on the
 * character picked last with his last pick, and Start focused; then the game with the pick, which
 * Restart and Play again keep; and the screen again from "Change loadout". The same for an admin,
 * whose game gets the editor and their saved settings (`AdminGame`, which reads their draft first,
 * and shows the screen with the draft's numbers); other players always play the defaults.
 *
 * The engine's code is fetched while the screen shows (`preloadEngine`), so Start is followed by
 * no wait for it.
 */
function PlayerVisit({ runs }: PlayerVisitProps) {
  const { isAdmin } = useAdminStatus();
  const [visit, setVisit] = useState<Visit>(NEW_VISIT);
  const onSetup = visit.screen === 'setup';
  const loadout = playedLoadout(visit);

  const start = useCallback((picked: Loadout) => setVisit((now) => startGame(now, picked)), []);
  const backToSetup = useCallback(() => setVisit(changeLoadout), []);
  // Each time it shows, the screen opens on the character picked last (`startingCharacter`), read
  // as it opens: the first time in a visit, after Change loadout, and as an admin's screen takes
  // the player's place.
  const screen = useCallback(
    (tuning: Tuning) => (
      <LoadoutScreen
        content={CONTENT}
        character={startingCharacter({ content: CONTENT, saved: readLastCharacter() })}
        portraits={PORTRAITS}
        tuning={tuning}
        onStart={start}
      />
    ),
    [start],
  );

  useEffect(() => (onSetup ? preloadEngine() : undefined), [onSetup]);

  // An admin whose role arrives after the game started (the account's sync is still on its way as
  // it mounts) gets a new game, as theirs: the game takes its settings and its editor when it
  // starts. A player's game is never held for the account, and never starts again for it.
  if (isAdmin) {
    return (
      <Suspense fallback={<Loading />}>
        <AdminGame
          runs={runs}
          loadout={loadout}
          onChangeLoadout={backToSetup}
          setup={onSetup ? screen : undefined}
        />
      </Suspense>
    );
  }

  return onSetup ? (
    screen(DEFAULT_TUNING)
  ) : (
    <GameView runs={runs} loadout={loadout} onChangeLoadout={backToSetup} />
  );
}

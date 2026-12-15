import { lazy, Suspense } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { useAdminStatus } from '@/modules/auth/hooks/useAdminStatus';
import { GameView } from '@/modules/game/components/GameView';
import { useGameRuns, useRunOwner } from '@/modules/game/hooks/useGameRuns';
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
 * `/`: the game for a signed-in player, the landing page for everyone else. Only the admin gets
 * the editor and their saved settings (`AdminGame`, which reads their draft first); other players
 * always start from the defaults.
 */
export function Home() {
  const { state } = useAuth();
  const { isAdmin } = useAdminStatus();
  // Kept here, not in the game, so a game's result is sent as the game is left, and the next
  // game's start waits for it.
  const runs = useGameRuns(useRunOwner());

  // Firebase is still finding out who this is: no landing page flashing past a signed-in player.
  if (state.status === 'loading') {
    return <Loading />;
  }

  if (state.status === 'signed-in') {
    // A different player gets a new game, not the last one's. So does an admin whose role arrives
    // after the game started (the account's sync is still on its way when it mounts): the game
    // takes its settings and its editor when it starts. A player's game is never held for the
    // account, and never starts again for it.
    const key = `${state.user.uid}:${isAdmin ? 'admin' : 'player'}`;

    return isAdmin ? (
      <Suspense fallback={<Loading />}>
        <AdminGame key={key} runs={runs} />
      </Suspense>
    ) : (
      <GameView key={key} runs={runs} />
    );
  }

  return <Landing />;
}

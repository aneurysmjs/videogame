import { skipToken, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { API_CONFIG } from '@/lib/apiConfig';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { useAccount } from '@/modules/auth/hooks/useAccount';
import type { Leaderboard } from '@/modules/game/infra/runs.types';
import { readLeaderboard } from '@/modules/game/infra/runsRepository';
import { gameKeys } from './gameKeys';

export interface UseLeaderboardParams {
  /** The level whose board it is. */
  level: string;
  /** Which content's board (`contentVersion`). */
  contentVersion: string;
}

/**
 * A level's board of one content version, as the signed-in player sees it. It is read once their
 * account is synced (the API answers 403 before), and afresh each time it is shown, so a name
 * changed since shows at once. Nothing is read for nobody, nor in a build with no API.
 */
export function useLeaderboard({
  level,
  contentVersion,
}: UseLeaderboardParams): UseQueryResult<Leaderboard> {
  const { state } = useAuth();
  const account = useAccount();
  const uid = state.status === 'signed-in' ? state.user.uid : null;

  return useQuery({
    queryKey: gameKeys.leaderboard(uid ?? '', level, contentVersion),
    queryFn:
      uid !== null && API_CONFIG.ok && account.data !== undefined
        ? ({ signal }) => readLeaderboard({ uid, level, contentVersion, signal })
        : skipToken,
    // Kept only while shown: a page opened later reads it afresh, never showing an old name first.
    gcTime: 0,
  });
}

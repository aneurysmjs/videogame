import { createApiClient } from '@/lib/apiClient';
import type { paths } from '@/modules/game/infra/runs.generated';

/**
 * The videogame API's `runs` module (its `openapi/runs.json`), where it keeps a player's games and
 * their best of each level. Its paths, bodies and answers are typed from `runs.generated.ts`:
 * regenerate it with `pnpm api:types runs`, never edit it.
 */
export const runsApi = createApiClient<paths>();

/** Where a run starts. */
export const RUNS_PATH = '/v1/runs' satisfies keyof paths;

/** Where a run's result goes, `{id}` filled in (the page's last send, `finishRunOnClose`, too). */
export const RUN_RESULT_PATH = '/v1/runs/{id}/result' satisfies keyof paths;

/** Where a level's board is read, `{level}` filled in and its content version in the query. */
export const LEADERBOARD_PATH = '/v1/runs/leaderboards/{level}' satisfies keyof paths;

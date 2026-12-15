import { createApiClient } from '@/lib/apiClient';
import type { paths } from '@/modules/game/infra/play.generated';

/**
 * The videogame API's `play` module (its `openapi/play.json`), which hands a signed-in player the
 * ticket an online match is joined with. Its paths, bodies and answers are typed from
 * `play.generated.ts`: regenerate it with `pnpm api:types play`, never edit it.
 */
export const playApi = createApiClient<paths>();

/** Where a ticket is asked for. */
export const PLAY_TICKETS_PATH = '/v1/play/tickets' satisfies keyof paths;

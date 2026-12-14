import { createApiClient } from '@/lib/apiClient';
import type { paths } from '@/modules/settings/infra/settings.generated';

/**
 * The videogame API's `settings` module (its `openapi/settings.json`), where it keeps a player's
 * theme and language. Its paths, bodies and answers are typed from `settings.generated.ts`:
 * regenerate it with `pnpm api:types settings`, never edit it.
 */
export const settingsApi = createApiClient<paths>();

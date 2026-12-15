import { createApiClient } from '@/lib/apiClient';
import type { paths } from '@/modules/studio/infra/workbench.generated';

/**
 * The videogame API's `workbench` module (its `openapi/workbench.json`), where it keeps the admin's
 * tuning draft: the game editor's settings, not yet saved into the project. Its paths, bodies and
 * answers are typed from `workbench.generated.ts`: regenerate it with `pnpm api:types workbench`,
 * never edit it.
 */
export const workbenchApi = createApiClient<paths>();

/** The draft's one path, which the page's last send (`sendTuningDraftOnClose`) also calls. */
export const TUNING_DRAFT_PATH = '/v1/workbench/tuning-draft' satisfies keyof paths;

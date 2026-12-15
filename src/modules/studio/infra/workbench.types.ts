import type { components } from '@/modules/studio/infra/workbench.generated';

/**
 * The admin's tuning draft, as the API keeps it on their account: the editor's settings as the
 * page sent them, never read by the API. `draft` and `updated_at` are null while there is none.
 */
export type SavedTuningDraft = components['schemas']['TuningDraftResponse'];

import type { components } from '@/modules/settings/infra/settings.generated';

/**
 * A player's settings, as the API keeps them on their account. `updated_at` is null while they
 * have saved nothing at all: `theme` and `language` are then the defaults, `system` and `device`.
 */
export type Preferences = components['schemas']['PreferencesResponse'];

/** A change of settings: one, or both. A setting left out stays as it is. */
export type PreferencesChange = components['schemas']['UpdatePreferencesRequest'];

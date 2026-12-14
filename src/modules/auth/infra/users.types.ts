import type { components } from '@/modules/auth/infra/users.generated';

/**
 * The signed-in player's account, as the API keeps it: made on their first sign-in, and brought up
 * to date (email, name, photo) from their ID token on later ones.
 */
export type Account = components['schemas']['AccountResponse'];

/** What the account may do: `admin` for the editor and the workbench, `player` for the game. */
export type AccountRole = components['schemas']['AccountRole'];

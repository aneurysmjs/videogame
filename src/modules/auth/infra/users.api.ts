import { createApiClient } from '@/lib/apiClient';
import type { paths } from '@/modules/auth/infra/users.generated';

/**
 * The videogame API's `users` module (its `openapi/users.json`), where it keeps the accounts. Its
 * paths, bodies and answers are typed from `users.generated.ts`: regenerate it with
 * `pnpm api:types users`, never edit it.
 */
export const usersApi = createApiClient<paths>();

import * as z from 'zod';

/**
 * Where the videogame API is: `VITE_API_URL` (`.env.local`; `pnpm dev:local` sets it to a local API
 * on port 4001). Vite inlines it into the bundle, so it is set where the site is built, not where it
 * runs. Without it the API is not called at all: the game plays as it did before there was one, and
 * only what needs the API (the player's account, so far) is missing.
 */
export type ApiConfig = { ok: true; baseUrl: string } | { ok: false; reason: 'unset' | 'invalid' };

/** An http(s) URL: the API's origin, or a path the API is served under. */
const apiUrlSchema = z.url({ protocol: /^https?$/ });

/**
 * Reads the API's address from an env object. Pure: the variable read from `import.meta.env` in the
 * app, a plain object in tests. The request paths start with `/v1`, so a trailing slash is dropped.
 */
export function readApiConfig(env: Record<string, unknown>): ApiConfig {
  const raw = env.VITE_API_URL;

  if (typeof raw !== 'string' || raw.trim() === '') {
    return { ok: false, reason: 'unset' };
  }

  const parsed = apiUrlSchema.safeParse(raw.trim());

  return parsed.success
    ? { ok: true, baseUrl: parsed.data.replace(/\/+$/, '') }
    : { ok: false, reason: 'invalid' };
}

/**
 * The API this build calls, if any. The variable is read by name, never `import.meta.env` whole:
 * Vite would then write every `VITE_*` variable set at build time into the bundle, read or not.
 */
export const API_CONFIG: ApiConfig = readApiConfig({ VITE_API_URL: import.meta.env.VITE_API_URL });

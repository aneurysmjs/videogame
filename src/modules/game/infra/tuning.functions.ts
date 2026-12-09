import { createServerFn } from '@tanstack/react-start';
import { getCookie, setCookie } from '@tanstack/react-start/server';
import { parseSavedTuning, tuningSchema } from '@/modules/game/infra/tuning.schema';

/**
 * The editor's settings, kept in a cookie so they survive a reload. Read on the server by the
 * game's route loader, so the page is rendered with them from the start.
 */

const storageKey = '_game-tuning';

/** A year: settings are kept until the player changes them, not until the browser closes. */
const MAX_AGE = 60 * 60 * 24 * 365;

/** Parsed setting by setting, never cast (`parseSavedTuning`): a cookie is input like any other. */
export const getTuningServerFn = createServerFn().handler(async () =>
  parseSavedTuning(getCookie(storageKey)),
);

export const setTuningServerFn = createServerFn({ method: 'POST' })
  .validator(tuningSchema)
  .handler(async ({ data }) =>
    setCookie(storageKey, JSON.stringify(data), {
      path: '/',
      maxAge: MAX_AGE,
      sameSite: 'lax',
      // Only the server reads it.
      httpOnly: true,
    }),
  );

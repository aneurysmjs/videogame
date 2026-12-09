import { createServerFn } from '@tanstack/react-start';
import { getCookie, setCookie } from '@tanstack/react-start/server';
import * as z from 'zod';

const postThemeValidator = z.union([z.literal('light'), z.literal('dark')]);
const storageKey = '_preferred-theme';

export type Theme = z.infer<typeof postThemeValidator>;

export const DEFAULT_THEME: Theme = 'dark';

/**
 * Validated, never just cast. The value lands as the class on `<html>`, so an unvalidated cookie
 * would put an attacker-chosen class name into the document: not an XSS (React escapes the
 * attribute), but `class="hidden"` is enough to blank the page. Every cookie-backed preference
 * should parse its cookie the same way.
 */
export const getThemeServerFn = createServerFn().handler(async () => {
  const parsed = postThemeValidator.safeParse(getCookie(storageKey));

  return parsed.success ? parsed.data : DEFAULT_THEME;
});

export const setThemeServerFn = createServerFn({ method: 'POST' })
  .validator(postThemeValidator)
  .handler(async ({ data }) => setCookie(storageKey, data));

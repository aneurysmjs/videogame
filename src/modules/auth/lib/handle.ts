/**
 * The name a player picks to be shown by on the leaderboard: 3 to 20 ASCII letters, digits, `_`
 * and `-`, starting with a letter or a digit, as the API holds it. The API also refuses a few
 * reserved names (`admin`, `anonymous`, …), which only it knows, and one another player holds in
 * any case.
 */
export const HANDLE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{2,19}$/;

/** The longest a handle may be. */
export const HANDLE_MAX_LENGTH = 20;

/** What the player typed, as a handle to send: without spaces around it, or null if it is not one. */
export function parseHandle(raw: string): string | null {
  const handle = raw.trim();

  return HANDLE_PATTERN.test(handle) ? handle : null;
}

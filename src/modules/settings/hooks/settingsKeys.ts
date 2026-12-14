/** The settings module's React Query keys. */
export const settingsKeys = {
  all: ['settings'] as const,
  /** A player's settings, by their Firebase uid: another player's is another entry. */
  preferences: (uid: string) => [...settingsKeys.all, 'preferences', uid] as const,
  /** Every save of a player's settings: what is kept is left alone while one is on its way. */
  savePreferences: () => [...settingsKeys.all, 'save-preferences'] as const,
};

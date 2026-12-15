/** The game module's React Query keys. */
export const gameKeys = {
  all: ['game'] as const,
  /** Every start of a player's run. */
  startRun: () => [...gameKeys.all, 'start-run'] as const,
  /** Every result of a player's run sent. */
  finishRun: () => [...gameKeys.all, 'finish-run'] as const,
  /**
   * A level's board of one content version, as the player `uid` sees it: their own row is marked,
   * so another player's is another entry.
   */
  leaderboard: (uid: string, level: string, contentVersion: string) =>
    [...gameKeys.all, 'leaderboard', uid, level, contentVersion] as const,
};

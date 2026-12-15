/** The game module's React Query keys. */
export const gameKeys = {
  all: ['game'] as const,
  /** An admin's tuning draft, read and settled, by their Firebase uid: another admin's is another entry. */
  tuningDraft: (uid: string) => [...gameKeys.all, 'tuning-draft', uid] as const,
  /** Every send of an admin's tuning draft to their account. */
  saveTuningDraft: () => [...gameKeys.all, 'save-tuning-draft'] as const,
  /** Every start of a player's run. */
  startRun: () => [...gameKeys.all, 'start-run'] as const,
  /** Every result of a player's run sent. */
  finishRun: () => [...gameKeys.all, 'finish-run'] as const,
};

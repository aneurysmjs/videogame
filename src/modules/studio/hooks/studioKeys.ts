/** The studio module's React Query keys. */
export const studioKeys = {
  all: ['studio'] as const,
  /** An admin's tuning draft, read and settled, by their Firebase uid: another admin's is another entry. */
  tuningDraft: (uid: string) => [...studioKeys.all, 'tuning-draft', uid] as const,
  /** Every send of an admin's tuning draft to their account. */
  saveTuningDraft: () => [...studioKeys.all, 'save-tuning-draft'] as const,
};

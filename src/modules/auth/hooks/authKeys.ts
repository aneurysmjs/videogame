/** The auth module's React Query keys. */
export const authKeys = {
  all: ['auth'] as const,
  accounts: () => [...authKeys.all, 'account'] as const,
  /** A player's account, by their Firebase uid: another player's is another entry. */
  account: (uid: string) => [...authKeys.accounts(), uid] as const,
  /** Deleting the signed-in player's account: no account is synced while it runs. */
  deleteAccount: () => [...authKeys.all, 'delete-account'] as const,
};

/** The signed-in player, as the UI needs it: plain data, never Firebase's `User` object. */
export interface AuthUser {
  uid: string;
  name: string;
  email: string | null;
  photoUrl: string | null;
}

export type AuthState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'signed-in'; user: AuthUser }
  /** Firebase isn't configured (no `.env.local`): the game still works, without accounts. */
  | { status: 'unavailable' };

interface FirebaseUserLike {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}

export function toAuthUser(user: FirebaseUserLike): AuthUser {
  return {
    uid: user.uid,
    // A Google account always has an email; the fallbacks are for the odd profile without a name.
    name: user.displayName?.trim() || user.email?.split('@')[0] || 'Player',
    email: user.email,
    photoUrl: user.photoURL,
  };
}

/** One or two letters for the avatar while (or instead of) the photo loads. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? '';
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? '') : '';

  return (first + last).toUpperCase() || '?';
}

/**
 * What to tell the player when Google sign-in fails, by Firebase error code. `null` when there is
 * nothing to say: they closed the popup or clicked again, which is their choice, not an error.
 */
export function signInErrorMessage(code: string | undefined): string | null {
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/user-cancelled':
      return null;
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.';
    case 'auth/network-request-failed':
      return 'Couldn’t reach Google. Check your connection and try again.';
    case 'auth/unauthorized-domain':
      return 'Sign-in isn’t enabled for this address yet.';
    // Authentication not set up in the console yet, or Google not enabled there.
    case 'auth/configuration-not-found':
    case 'auth/operation-not-allowed':
      return 'Google sign-in isn’t enabled for this game yet.';
    default:
      return 'Couldn’t sign in with Google. Try again.';
  }
}

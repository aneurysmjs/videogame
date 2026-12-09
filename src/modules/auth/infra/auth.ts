import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import { getFirebaseAuth } from '@/lib/firebase';
import { type AuthUser, toAuthUser } from '../lib/user';

/**
 * Firebase Auth, Google only. Signing in with Google for the first time creates the account, so
 * there is no separate sign-up. Which providers exist is decided in the Firebase console
 * (Authentication → Sign-in method): only Google should be enabled there, since that, not this
 * file, is what stops anyone creating an account another way.
 */

/** Calls `onChange` with the current user now and on every change; returns the unsubscribe. */
export function watchUser(onChange: (user: AuthUser | null) => void): () => void {
  return onAuthStateChanged(getFirebaseAuth(), (user) => onChange(user ? toAuthUser(user) : null));
}

/**
 * Opens Google's account chooser in a popup. Call it straight from a click handler: browsers block
 * popups that are not opened in response to one. Rejects with a Firebase error (`code`) on failure.
 */
export async function signInWithGoogle(): Promise<void> {
  const provider = new GoogleAuthProvider();

  // Always show the chooser, so someone with several Google accounts picks one on purpose.
  provider.setCustomParameters({ prompt: 'select_account' });
  await signInWithPopup(getFirebaseAuth(), provider);
}

export async function signOut(): Promise<void> {
  await firebaseSignOut(getFirebaseAuth());
}

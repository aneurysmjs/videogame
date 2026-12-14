import { FirebaseError } from 'firebase/app';
import {
  deleteUser,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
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

/**
 * The signed-in user, or a rejection as Firebase's own: a `FirebaseError` with the code Firebase
 * gives a call that needs a user and has none, so a caller reads `code` whatever failed.
 */
function signedInUser(): User {
  const user = getFirebaseAuth().currentUser;

  if (!user) {
    throw new FirebaseError('auth/null-user', 'Nobody is signed in.');
  }

  return user;
}

/**
 * Asks Google once more who the signed-in player is, in a popup, with their account offered first:
 * Firebase deletes a user only after a recent sign-in, and this is one. Call it straight from a
 * click, as `signInWithGoogle`. Rejects with a Firebase error (`code`), `auth/user-mismatch` when
 * they pick another Google account.
 */
export async function reauthenticate(): Promise<void> {
  const user = signedInUser();
  const provider = new GoogleAuthProvider();

  provider.setCustomParameters({
    prompt: 'select_account',
    ...(user.email && { login_hint: user.email }),
  });
  await reauthenticateWithPopup(user, provider);
}

/**
 * Deletes the Firebase user of the player `uid`, which signs them out, while they are the one
 * signed in. Rejects with a Firebase error (`code`): `auth/user-mismatch` when someone else is
 * signed in by now, deleting nothing; `auth/requires-recent-login` unless `reauthenticate` has
 * just run. Who is signed in and the user deleted are the one user object.
 */
export async function deleteSignedInUser(uid: string): Promise<void> {
  const user = signedInUser();

  if (user.uid !== uid) {
    throw new FirebaseError('auth/user-mismatch', 'Someone else is signed in now.');
  }
  await deleteUser(user);
}

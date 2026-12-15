import type { MessageKey } from '@/lib/i18n';
import type { AccountRole } from '../infra/users.types';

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
  /** Firebase isn't configured (no `.env.local`): nobody can sign in, so nobody can play. */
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

/** Whether the signed-in player is an admin, and whether that is known yet. */
export interface AdminStatus {
  /** They may use the editor and the workbench. */
  isAdmin: boolean;
  /** Not known yet: the account that says so is still on its way. */
  pending: boolean;
}

export interface AdminStatusParams {
  user: AuthUser | null;
  /** This build calls an API (`VITE_API_URL`): with none, there is no admin. */
  hasApi: boolean;
  /** The account's role, once its sync has answered. */
  role: AccountRole | undefined;
  /** The account's sync has not answered yet (it may be trying again). */
  syncing: boolean;
}

/**
 * Who is an admin: the account's role, and nothing else. The API sets it from its own list of
 * verified emails and holds every admin's route to it, so the page agrees with what the API will
 * allow. A sync that failed leaves nobody an admin, and so does a build with no API: there is no
 * account to ask, and the page never decides it alone.
 */
export function adminStatus({ user, hasApi, role, syncing }: AdminStatusParams): AdminStatus {
  if (!user || !hasApi) {
    return { isAdmin: false, pending: false };
  }

  return { isAdmin: role === 'admin', pending: role === undefined && syncing };
}

/** One or two letters for the avatar while (or instead of) the photo loads. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? '';
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? '') : '';

  return (first + last).toUpperCase() || '?';
}

/**
 * What to tell the player when Google sign-in fails, by Firebase error code: the message's key,
 * translated where the toast is raised. `null` when there is nothing to say: they closed the popup
 * or clicked again, which is their choice, not an error.
 */
export function signInErrorMessage(code: string | undefined): MessageKey | null {
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/user-cancelled':
      return null;
    case 'auth/popup-blocked':
      return 'auth.error.popup_blocked';
    case 'auth/network-request-failed':
      return 'auth.error.network';
    case 'auth/unauthorized-domain':
      return 'auth.error.unauthorized_domain';
    // Asked who they are again (before their account is deleted), they picked another account.
    case 'auth/user-mismatch':
      return 'auth.error.user_mismatch';
    // Authentication not set up in the console yet, or Google not enabled there.
    case 'auth/configuration-not-found':
    case 'auth/operation-not-allowed':
      return 'auth.error.not_enabled';
    default:
      return 'auth.error.unknown';
  }
}

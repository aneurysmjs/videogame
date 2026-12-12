import * as z from 'zod';
import type { MessageKey } from '@/lib/i18n';

/** The signed-in player, as the UI needs it: plain data, never Firebase's `User` object. */
export interface AuthUser {
  uid: string;
  name: string;
  email: string | null;
  /** Google has confirmed the player owns `email`: only then can it make them an admin. */
  emailVerified: boolean;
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
  emailVerified: boolean;
  photoURL: string | null;
}

export function toAuthUser(user: FirebaseUserLike): AuthUser {
  return {
    uid: user.uid,
    // A Google account always has an email; the fallbacks are for the odd profile without a name.
    name: user.displayName?.trim() || user.email?.split('@')[0] || 'Player',
    email: user.email,
    emailVerified: user.emailVerified,
    photoUrl: user.photoURL,
  };
}

/**
 * The admins' emails from the env (`VITE_ADMIN_EMAIL`: one, or several separated by commas),
 * normalized. An entry that is not an email is dropped, so a typo makes nobody an admin rather
 * than everybody; unset or empty, there are none.
 */
export function parseAdminEmails(raw: unknown): string[] {
  if (typeof raw !== 'string') {
    return [];
  }

  return raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((email) => z.email().safeParse(email).success);
}

/**
 * Whether the player may use the editor. Until there are roles, the admins are a list of emails,
 * each only once Google has verified it. This decides what the page shows, nothing more: it runs
 * in the browser, so anything that must really be protected (data, other players) needs Firebase
 * security rules or a server.
 */
export function isAdmin(user: AuthUser | null, adminEmails: readonly string[]): boolean {
  const email = user?.emailVerified ? user.email?.trim().toLowerCase() : undefined;

  return !!email && adminEmails.includes(email);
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
    // Authentication not set up in the console yet, or Google not enabled there.
    case 'auth/configuration-not-found':
    case 'auth/operation-not-allowed':
      return 'auth.error.not_enabled';
    default:
      return 'auth.error.unknown';
  }
}

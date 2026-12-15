import { describe, expect, it } from 'vitest';
import { getI18n } from '@/lib/i18n';
import {
  type AdminStatusParams,
  adminStatus,
  type AuthUser,
  initialsOf,
  signInErrorMessage,
  toAuthUser,
} from '@/modules/auth/lib/user';

describe('toAuthUser', () => {
  const base = {
    uid: 'u1',
    email: 'ada@gmail.com',
    photoURL: 'https://photo',
  };

  it('keeps what the UI shows', () => {
    expect(toAuthUser({ ...base, displayName: 'Ada Lovelace' })).toEqual({
      uid: 'u1',
      name: 'Ada Lovelace',
      email: 'ada@gmail.com',
      photoUrl: 'https://photo',
    });
  });

  it('falls back to the email’s name, then to “Player”', () => {
    expect(toAuthUser({ ...base, displayName: ' ' }).name).toBe('ada');
    expect(toAuthUser({ ...base, displayName: null, email: null }).name).toBe('Player');
  });
});

describe('initialsOf', () => {
  it('takes the first and last words', () => {
    expect(initialsOf('ada king lovelace')).toBe('AL');
    expect(initialsOf('ada')).toBe('A');
    expect(initialsOf('  ')).toBe('?');
  });
});

describe('signInErrorMessage', () => {
  /** What the toast says in English for `code`, or `null` for nothing. */
  const said = (code: string | undefined) => {
    const key = signInErrorMessage(code);

    return key && getI18n('en').t(key);
  };

  it('says nothing when the player closed the popup', () => {
    expect(signInErrorMessage('auth/popup-closed-by-user')).toBeNull();
    expect(signInErrorMessage('auth/cancelled-popup-request')).toBeNull();
  });

  it('explains a blocked popup, and has a message for anything else', () => {
    expect(said('auth/popup-blocked')).toMatch(/pop-ups/);
    expect(said('auth/user-mismatch')).toMatch(/another Google account/);
    expect(said('auth/configuration-not-found')).toMatch(/isn’t enabled/);
    expect(said('auth/internal-error')).toMatch(/Try again/);
    expect(said(undefined)).toMatch(/Try again/);
  });
});

describe('admin', () => {
  const ada: AuthUser = {
    uid: 'u1',
    name: 'Ada',
    email: 'Ada@Gmail.com',
    photoUrl: null,
  };

  describe('adminStatus', () => {
    /** Ada, with an API whose sync has answered that she is a player. */
    const params: AdminStatusParams = {
      user: ada,
      hasApi: true,
      role: 'player',
      syncing: false,
    };

    it('takes the account’s role, and nothing else', () => {
      expect(adminStatus(params)).toEqual({ isAdmin: false, pending: false });
      expect(adminStatus({ ...params, role: 'admin' })).toEqual({
        isAdmin: true,
        pending: false,
      });
    });

    it('is pending until the account’s sync answers, and nobody once it has failed', () => {
      expect(adminStatus({ ...params, role: undefined, syncing: true })).toEqual({
        isAdmin: false,
        pending: true,
      });
      expect(adminStatus({ ...params, role: undefined, syncing: false })).toEqual({
        isAdmin: false,
        pending: false,
      });
    });

    it('is nobody, and known, in a build with no API', () => {
      expect(adminStatus({ ...params, hasApi: false, role: undefined, syncing: true })).toEqual({
        isAdmin: false,
        pending: false,
      });
    });

    it('is nobody, and known, for nobody signed in', () => {
      expect(adminStatus({ ...params, user: null, role: 'admin', syncing: true })).toEqual({
        isAdmin: false,
        pending: false,
      });
    });
  });
});

import { describe, expect, it } from 'vitest';
import { getI18n } from '@/lib/i18n';
import {
  type AdminStatusParams,
  adminStatus,
  type AuthUser,
  initialsOf,
  isAdmin,
  parseAdminEmails,
  signInErrorMessage,
  toAuthUser,
} from '@/modules/auth/lib/user';

describe('toAuthUser', () => {
  const base = {
    uid: 'u1',
    email: 'ada@gmail.com',
    emailVerified: true,
    photoURL: 'https://photo',
  };

  it('keeps what the UI shows', () => {
    expect(toAuthUser({ ...base, displayName: 'Ada Lovelace' })).toEqual({
      uid: 'u1',
      name: 'Ada Lovelace',
      email: 'ada@gmail.com',
      emailVerified: true,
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
    emailVerified: true,
    photoUrl: null,
  };

  it('reads one admin email from the env', () => {
    expect(parseAdminEmails('  Ada@Gmail.com ')).toEqual(['ada@gmail.com']);
  });

  it('reads several, separated by commas, with or without spaces', () => {
    expect(parseAdminEmails('Ada@Gmail.com, bob@example.org,carol@example.org ,')).toEqual([
      'ada@gmail.com',
      'bob@example.org',
      'carol@example.org',
    ]);
  });

  it('drops an entry that is not an email, keeping the others', () => {
    expect(parseAdminEmails('ada, bob@example.org, carol@')).toEqual(['bob@example.org']);
  });

  it.each([undefined, '', '   ', ' , ,', 'ada', 'ada@', 42])('reads %j as no admins', (raw) => {
    expect(parseAdminEmails(raw)).toEqual([]);
  });

  it('is a player with any of the emails, whatever its case', () => {
    const admins = parseAdminEmails('bob@example.org, ada@gmail.com');

    expect(isAdmin(ada, admins)).toBe(true);
    expect(isAdmin({ ...ada, email: 'BOB@example.org' }, admins)).toBe(true);
    expect(isAdmin({ ...ada, email: 'eve@gmail.com' }, admins)).toBe(false);
  });

  it('is nobody without a verified email, a signed-in player or an admin email', () => {
    expect(isAdmin({ ...ada, emailVerified: false }, ['ada@gmail.com'])).toBe(false);
    expect(isAdmin({ ...ada, email: null }, ['ada@gmail.com'])).toBe(false);
    expect(isAdmin({ ...ada, email: '' }, ['ada@gmail.com'])).toBe(false);
    expect(isAdmin(null, ['ada@gmail.com'])).toBe(false);
    expect(isAdmin(ada, [])).toBe(false);
  });

  describe('adminStatus', () => {
    /** Ada, on the env's list, with an API whose sync has answered that she is a player. */
    const params: AdminStatusParams = {
      user: ada,
      hasApi: true,
      role: 'player',
      syncing: false,
      adminEmails: ['ada@gmail.com'],
    };

    it('takes the account’s role, and nothing else, when there is an API', () => {
      expect(adminStatus(params)).toEqual({ isAdmin: false, pending: false });
      expect(adminStatus({ ...params, role: 'admin', adminEmails: [] })).toEqual({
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

    it('reads the env’s list when there is no API', () => {
      const noApi = { ...params, hasApi: false, role: undefined, syncing: true };

      expect(adminStatus(noApi)).toEqual({ isAdmin: true, pending: false });
      expect(adminStatus({ ...noApi, adminEmails: [] })).toEqual({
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

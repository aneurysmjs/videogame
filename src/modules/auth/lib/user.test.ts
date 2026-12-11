import { describe, expect, it } from 'vitest';
import { getI18n } from '@/lib/i18n';
import {
  type AuthUser,
  initialsOf,
  isAdmin,
  parseAdminEmail,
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

  it('reads the admin email from the env, or none', () => {
    expect(parseAdminEmail('  Ada@Gmail.com ')).toBe('ada@gmail.com');
    for (const raw of [undefined, '', '   ', 'ada', 'ada@', 42]) {
      expect(parseAdminEmail(raw)).toBeNull();
    }
  });

  it('is the player with that email, whatever its case', () => {
    expect(isAdmin(ada, parseAdminEmail('ada@gmail.com'))).toBe(true);
    expect(isAdmin({ ...ada, email: 'bob@gmail.com' }, 'ada@gmail.com')).toBe(false);
  });

  it('is nobody without a verified email, a signed-in player or an admin email', () => {
    expect(isAdmin({ ...ada, emailVerified: false }, 'ada@gmail.com')).toBe(false);
    expect(isAdmin({ ...ada, email: null }, 'ada@gmail.com')).toBe(false);
    expect(isAdmin(null, 'ada@gmail.com')).toBe(false);
    expect(isAdmin(ada, null)).toBe(false);
  });
});

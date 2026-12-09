import { describe, expect, it } from 'vitest';
import { initialsOf, signInErrorMessage, toAuthUser } from '@/modules/auth/lib/user';

describe('toAuthUser', () => {
  const base = { uid: 'u1', email: 'ada@gmail.com', photoURL: 'https://photo' };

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
  it('says nothing when the player closed the popup', () => {
    expect(signInErrorMessage('auth/popup-closed-by-user')).toBeNull();
    expect(signInErrorMessage('auth/cancelled-popup-request')).toBeNull();
  });

  it('explains a blocked popup, and has a message for anything else', () => {
    expect(signInErrorMessage('auth/popup-blocked')).toMatch(/pop-ups/);
    expect(signInErrorMessage('auth/configuration-not-found')).toMatch(/isn’t enabled/);
    expect(signInErrorMessage('auth/internal-error')).toMatch(/Try again/);
    expect(signInErrorMessage(undefined)).toMatch(/Try again/);
  });
});

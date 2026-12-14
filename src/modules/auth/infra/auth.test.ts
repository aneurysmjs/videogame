import { FirebaseError } from 'firebase/app';
import type { User } from 'firebase/auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteSignedInUser, reauthenticate } from '@/modules/auth/infra/auth';

// Firebase Auth stands in: the test says who is signed in, and watches what is asked of it.
const firebase = vi.hoisted(() => ({
  currentUser: null as User | null,
  deleteUser: vi.fn<(user: User) => Promise<void>>(),
  reauthenticateWithPopup: vi.fn<(user: User) => Promise<void>>(),
}));

vi.mock('@/lib/firebase', () => ({
  getFirebaseAuth: () => ({ currentUser: firebase.currentUser }),
}));
vi.mock('firebase/auth', () => ({
  deleteUser: firebase.deleteUser,
  reauthenticateWithPopup: firebase.reauthenticateWithPopup,
  GoogleAuthProvider: vi.fn<() => { setCustomParameters: () => void }>(
    function GoogleAuthProvider() {
      return { setCustomParameters: vi.fn<() => void>() };
    },
  ),
  onAuthStateChanged: vi.fn<() => () => void>(),
  signInWithPopup: vi.fn<() => Promise<void>>(),
  signOut: vi.fn<() => Promise<void>>(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  firebase.currentUser = null;
  firebase.deleteUser.mockResolvedValue();
  firebase.reauthenticateWithPopup.mockResolvedValue();
});

describe('with nobody signed in', () => {
  it.each([
    ['reauthenticate', () => reauthenticate()],
    ['deleteSignedInUser', () => deleteSignedInUser('u1')],
  ])('%s rejects as Firebase does, with a code', async (_, call) => {
    const rejected = call();

    await expect(rejected).rejects.toBeInstanceOf(FirebaseError);
    await expect(rejected).rejects.toMatchObject({ code: 'auth/null-user' });
    expect(firebase.reauthenticateWithPopup).not.toHaveBeenCalled();
    expect(firebase.deleteUser).not.toHaveBeenCalled();
  });
});

describe('with a player signed in', () => {
  it('deletes that player’s Firebase user', async () => {
    const player = { uid: 'u1', email: 'u1@example.com' } as User;
    firebase.currentUser = player;

    await deleteSignedInUser('u1');

    expect(firebase.deleteUser).toHaveBeenCalledWith(player);
  });

  it('deletes no one else, who signed in on the way, and says so with a code', async () => {
    firebase.currentUser = { uid: 'u2', email: 'u2@example.com' } as User;

    const rejected = deleteSignedInUser('u1');

    await expect(rejected).rejects.toBeInstanceOf(FirebaseError);
    await expect(rejected).rejects.toMatchObject({ code: 'auth/user-mismatch' });
    expect(firebase.deleteUser).not.toHaveBeenCalled();
  });
});

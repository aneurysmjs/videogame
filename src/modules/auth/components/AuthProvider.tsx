import {
  type PropsWithChildren,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { createStableContext } from '@/lib/createStableContext';
import { type AuthState, signInErrorMessage } from '../lib/user';

type AuthApi = typeof import('../infra/auth');

interface AuthContextVal {
  state: AuthState;
  signIn: () => Promise<void>;
  /** Signs the player out. Whether they are now: false when Firebase failed, said in a toast. */
  signOut: () => Promise<boolean>;
  /**
   * Google asks the signed-in player who they are once more, in a popup: Firebase deletes a user
   * only after a recent sign-in. Call it straight from a click. Rejects with Firebase's error.
   */
  reauthenticate: () => Promise<void>;
  /**
   * Deletes the Firebase user of `uid`, which signs them out, while they are the one signed in.
   * Rejects with Firebase's error: `auth/user-mismatch` when someone else is by now.
   */
  deleteUser: (uid: string) => Promise<void>;
  /**
   * The signed-in player's account is not synced (`useAccount`): `useDeleteAccount` holds it while
   * it deletes the account, and after, for as long as that player stays signed in, so no sync
   * makes the account again. The next sign-in, even the same player's, syncs as any other.
   */
  accountSyncHeld: boolean;
  /** Holds the sync of the account of `uid` (the signed-in player), or releases it (`null`). */
  holdAccountSync: (uid: string | null) => void;
}

const AuthContext = createStableContext<AuthContextVal | null>('auth', null);

/**
 * Who is signed in. Firebase only runs in the browser and is loaded here with `import()`, so it
 * stays out of the prerendered shell and the first bundle. Until it has loaded and reported the
 * session (which Firebase keeps across reloads) the state is `loading`.
 */
export function AuthProvider({ children }: PropsWithChildren) {
  const { t } = useTranslation();
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const [syncHeldFor, setSyncHeldFor] = useState<string | null>(null);
  const api = useRef<AuthApi | null>(null);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;

    import('../infra/auth')
      .then((loaded) => {
        if (cancelled) {
          return;
        }
        api.current = loaded;
        unsubscribe = loaded.watchUser((user) => {
          setState(user ? { status: 'signed-in', user } : { status: 'signed-out' });
          // In the same render as the new session: a hold lasts while its player stays signed in.
          setSyncHeldFor((held) => (user && user.uid === held ? held : null));
        });
      })
      .catch((error: unknown) => {
        // Not configured (no .env.local) or failed to load: nobody can sign in.
        console.error(error);
        if (!cancelled) {
          setState({ status: 'unavailable' });
        }
      });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  // Called straight from a click: Firebase is already loaded by then (the button waits for it),
  // so the popup opens within the click and the browser lets it through.
  const signIn = useCallback(async () => {
    try {
      await api.current?.signInWithGoogle();
    } catch (error) {
      const message = signInErrorMessage((error as { code?: string }).code);

      if (message) {
        toast.error(t(message));
      }
    }
  }, [t]);

  const signOut = useCallback(async () => {
    try {
      await api.current?.signOut();
      return true;
    } catch {
      toast.error(t('auth.sign_out_failed'));
      return false;
    }
  }, [t]);

  // From a click too, and only for a signed-in player, so Firebase is loaded by then.
  const reauthenticate = useCallback(async () => {
    await loaded(api.current).reauthenticate();
  }, []);

  const deleteUser = useCallback(async (uid: string) => {
    await loaded(api.current).deleteSignedInUser(uid);
  }, []);

  const accountSyncHeld = state.status === 'signed-in' && state.user.uid === syncHeldFor;

  const value = useMemo(
    () => ({
      state,
      signIn,
      signOut,
      reauthenticate,
      deleteUser,
      accountSyncHeld,
      holdAccountSync: setSyncHeldFor,
    }),
    [state, signIn, signOut, reauthenticate, deleteUser, accountSyncHeld],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}

function loaded(api: AuthApi | null): AuthApi {
  if (!api) {
    throw new Error('Firebase is not loaded: nobody is signed in.');
  }

  return api;
}

export function useAuth() {
  const val = use(AuthContext);

  if (!val) {
    throw new Error('useAuth called outside of AuthProvider!');
  }

  return val;
}

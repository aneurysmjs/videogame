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
import { type AuthState, isAdmin, parseAdminEmails, signInErrorMessage } from '../lib/user';

type AuthApi = typeof import('../infra/auth');

interface AuthContextVal {
  state: AuthState;
  /** The signed-in player may use the editor (see `isAdmin`). */
  isAdmin: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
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
        unsubscribe = loaded.watchUser((user) =>
          setState(user ? { status: 'signed-in', user } : { status: 'signed-out' }),
        );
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
    } catch {
      toast.error(t('auth.sign_out_failed'));
    }
  }, [t]);

  const value = useMemo(
    () => ({
      state,
      isAdmin: isAdmin(
        state.status === 'signed-in' ? state.user : null,
        parseAdminEmails(import.meta.env.VITE_ADMIN_EMAIL),
      ),
      signIn,
      signOut,
    }),
    [state, signIn, signOut],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth() {
  const val = use(AuthContext);

  if (!val) {
    throw new Error('useAuth called outside of AuthProvider!');
  }

  return val;
}

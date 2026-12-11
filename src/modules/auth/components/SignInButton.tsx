import { LogIn } from 'lucide-react';
import { type ComponentProps, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from './AuthProvider';

type SignInButtonProps = Omit<ComponentProps<typeof Button>, 'onClick' | 'disabled'> & {
  /** Already translated; "Sign in with Google" without one. */
  label?: string;
};

/**
 * "Sign in with Google". Busy while Firebase loads and while the popup is open; disabled when
 * sign-in isn't available. Signing in the first time creates the account.
 */
export function SignInButton({ label, ...props }: SignInButtonProps) {
  const { t } = useTranslation();
  const { state, signIn } = useAuth();
  const [signingIn, setSigningIn] = useState(false);
  const busy = state.status === 'loading' || signingIn;

  async function handleSignIn() {
    setSigningIn(true);
    try {
      await signIn();
    } finally {
      setSigningIn(false);
    }
  }

  return (
    <Button
      {...props}
      onClick={handleSignIn}
      disabled={busy || state.status === 'unavailable'}
      aria-busy={busy}
    >
      {busy ? <Spinner data-icon="inline-start" /> : <LogIn data-icon="inline-start" />}
      {label ?? t('auth.sign_in')}
    </Button>
  );
}

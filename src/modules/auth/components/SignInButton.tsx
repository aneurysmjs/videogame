import { LogIn } from 'lucide-react';
import { type ComponentProps, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from './AuthProvider';

type SignInButtonProps = Omit<ComponentProps<typeof Button>, 'onClick' | 'disabled'> & {
  label?: string;
};

/**
 * "Sign in with Google". Busy while Firebase loads and while the popup is open; disabled when
 * sign-in isn't available. Signing in the first time creates the account.
 */
export function SignInButton({ label = 'Sign in with Google', ...props }: SignInButtonProps) {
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
      {label}
    </Button>
  );
}

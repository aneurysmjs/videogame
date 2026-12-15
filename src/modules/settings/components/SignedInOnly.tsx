import type { FC, PropsWithChildren } from 'react';
import { useTranslation } from 'react-i18next';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { SignInButton } from '@/modules/auth/components/SignInButton';

export interface SignedInOnlyProps {
  /** What someone signed out is told this is; the settings' by default. */
  title?: string;
  /** And what signing in gives them. */
  hint?: string;
}

/**
 * What only a signed-in player sees: a spinner while it is not yet known who this is, and for
 * anyone else a line saying to sign in (with the button, when sign-in works at all).
 */
export const SignedInOnly: FC<PropsWithChildren<SignedInOnlyProps>> = ({
  title,
  hint,
  children,
}) => {
  const { state } = useAuth();
  const { t } = useTranslation();

  if (state.status === 'loading') {
    return (
      <div className="grid place-items-center">
        <Spinner />
      </div>
    );
  }

  if (state.status === 'signed-in') {
    return children;
  }

  return (
    <div className="grid place-items-center p-6">
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">
        <h1 className="text-lg font-semibold">{title ?? t('settings.signed_out')}</h1>
        <p className="text-sm text-muted-foreground">{hint ?? t('settings.signed_out_hint')}</p>
        {state.status === 'signed-out' && <SignInButton />}
      </div>
    </div>
  );
};

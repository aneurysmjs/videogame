import { LogIn, LogOut } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { type AuthUser, initialsOf } from '../lib/user';
import { useAuth } from './AuthProvider';

/** The header's account control: "Sign in with Google", or the player's menu once signed in. */
export function AccountMenu() {
  const { state, signIn, signOut } = useAuth();
  const [signingIn, setSigningIn] = useState(false);

  if (state.status === 'unavailable') {
    return null;
  }

  if (state.status === 'signed-in') {
    return <UserMenu user={state.user} onSignOut={signOut} />;
  }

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
    <Button variant="outline" size="sm" onClick={handleSignIn} disabled={busy} aria-busy={busy}>
      {busy ? <Spinner data-icon="inline-start" /> : <LogIn data-icon="inline-start" />}
      Sign in with Google
    </Button>
  );
}

function UserMenu({ user, onSignOut }: { user: AuthUser; onSignOut: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="sm" aria-label={`Account: ${user.name}`} />}
      >
        <Avatar user={user} />
        <span className="max-w-32 truncate max-sm:hidden">{user.name}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            <span className="block text-sm text-foreground">{user.name}</span>
            {user.email && <span className="block font-normal">{user.email}</span>}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onSignOut}>
          <LogOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Avatar({ user }: { user: AuthUser }) {
  const [broken, setBroken] = useState(false);

  if (user.photoUrl && !broken) {
    return (
      <img
        src={user.photoUrl}
        alt=""
        className="size-6 rounded-full"
        // Google's avatar host refuses requests that carry another site as the referrer.
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
      />
    );
  }

  return (
    <span
      aria-hidden
      className="flex size-6 items-center justify-center rounded-full bg-muted text-[0.625rem] font-medium"
    >
      {initialsOf(user.name)}
    </span>
  );
}

import { useNavigate } from '@tanstack/react-router';
import { LogOut, Settings, Trash2, Trophy } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useStoredLocale } from '@/hooks/useStoredLocale';
import { API_CONFIG } from '@/lib/apiConfig';
import { LOCALE_NAMES, parseLocale, SUPPORTED_LOCALES } from '@/lib/locale';
import { useUpdateLanguage } from '@/modules/settings/hooks/useUpdateLanguage';
import { type AuthUser, initialsOf } from '../lib/user';
import { useAuth } from './AuthProvider';
import { DeleteAccountDialog } from './DeleteAccountDialog';
import { SignInButton } from './SignInButton';

/** The header's account control: "Sign in with Google", or the player's menu once signed in. */
export function AccountMenu() {
  const { state, signOut } = useAuth();

  if (state.status === 'unavailable') {
    return null;
  }

  if (state.status === 'signed-in') {
    return <UserMenu user={state.user} onSignOut={signOut} />;
  }

  return <SignInButton variant="outline" size="sm" />;
}

interface UserMenuProps {
  user: AuthUser;
  onSignOut: () => void;
}

function UserMenu({ user, onSignOut }: UserMenuProps) {
  const { t } = useTranslation();
  const locale = useStoredLocale();
  const language = useUpdateLanguage();
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);

  // Picked as on the settings page: kept on the player's account too.
  const pickLocale = (value: unknown) => {
    const picked = parseLocale(value);

    if (picked) {
      language.set(picked);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="ghost" size="sm" aria-label={t('menu.account', { name: user.name })} />
          }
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
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t('menu.language')}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={locale} onValueChange={pickLocale}>
              {SUPPORTED_LOCALES.map((each) => (
                // Each in its own language, and said so, for a screen reader to read it right.
                <DropdownMenuRadioItem key={each} value={each} lang={each}>
                  {LOCALE_NAMES[each]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          {/* The API keeps the board: a build with none has no board to open. */}
          {API_CONFIG.ok && (
            <DropdownMenuItem onClick={() => void navigate({ to: '/leaderboard' })}>
              <Trophy />
              {t('menu.leaderboard')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => void navigate({ to: '/settings/preferences' })}>
            <Settings />
            {t('menu.settings')}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onSignOut}>
            <LogOut />
            {t('menu.sign_out')}
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onClick={() => setDeleting(true)}>
            <Trash2 />
            {t('menu.delete_account')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {/* Outside the menu, which closes (and unmounts what it holds) when an item is picked. */}
      <DeleteAccountDialog open={deleting} onOpenChange={setDeleting} />
    </>
  );
}

interface AvatarProps {
  user: AuthUser;
}

function Avatar({ user }: AvatarProps) {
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

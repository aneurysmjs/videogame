import { Link } from '@tanstack/react-router';
import type { FC } from 'react';
import { useTranslation } from 'react-i18next';
import { ToggleTheme } from '@/components/core/ToggleTheme';
import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
} from '@/components/ui/navigation-menu';
import { API_CONFIG } from '@/lib/apiConfig';
import type { MessageKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { AccountMenu } from '@/modules/auth/components/AccountMenu';
import { useAdminStatus } from '@/modules/auth/hooks/useAdminStatus';

interface NavLink {
  to: '/' | '/play' | '/workbench';
  label: MessageKey;
}

/** Online play needs the API, which gives the tickets: signed in or out, it is there with one. */
const navLinks: readonly NavLink[] = [
  { to: '/', label: 'app.nav.home' },
  ...(API_CONFIG.ok ? [{ to: '/play' as const, label: 'app.nav.play_online' as const }] : []),
];
/** Only for the admin: anyone else is told there it is not for them. */
const adminLinks: readonly NavLink[] = [{ to: '/workbench', label: 'app.nav.workbench' }];

interface HeaderProps {
  className?: string;
}

export const Header: FC<HeaderProps> = ({ className }) => {
  const { t } = useTranslation();
  const { isAdmin } = useAdminStatus();
  const links = isAdmin ? [...navLinks, ...adminLinks] : navLinks;

  return (
    <header
      className={cn('flex items-center justify-between border-b border-b-foreground/10', className)}
    >
      <NavigationMenu>
        <NavigationMenuList>
          {links.map((link) => (
            <NavigationMenuItem key={link.to} className="mr-2">
              <NavigationMenuLink render={<Link to={link.to}>{t(link.label)}</Link>} />
            </NavigationMenuItem>
          ))}
        </NavigationMenuList>
      </NavigationMenu>

      <div className="flex items-center gap-3">
        <ToggleTheme />
        <AccountMenu />
      </div>
    </header>
  );
};

import { Link } from '@tanstack/react-router';
import type { FC } from 'react';
import { ToggleTheme } from '@/components/core/ToggleTheme';
import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
} from '@/components/ui/navigation-menu';
import { cn } from '@/lib/utils';
import { AccountMenu } from '@/modules/auth/components/AccountMenu';

const navLinks = [{ to: '/', label: 'Home' }] as const;

interface HeaderProps {
  className?: string;
}

export const Header: FC<HeaderProps> = ({ className }) => {
  return (
    <header
      className={cn('flex items-center justify-between border-b border-b-foreground/10', className)}
    >
      <NavigationMenu>
        <NavigationMenuList>
          {navLinks.map((link) => (
            <NavigationMenuItem key={link.to} className="mr-2">
              <NavigationMenuLink render={<Link to={link.to}>{link.label}</Link>} />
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

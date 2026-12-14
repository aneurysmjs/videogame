import { Link } from '@tanstack/react-router';
import { type LucideIcon, SlidersHorizontal, UserRound } from 'lucide-react';
import type { FC } from 'react';
import { useTranslation } from 'react-i18next';
import type { MessageKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';

interface SettingsSectionLink {
  to: '/settings/preferences' | '/settings/account';
  label: MessageKey;
  icon: LucideIcon;
}

/** The settings sections, in the order they are listed. A new one is a route under `/settings` and an entry here. */
const SETTINGS_SECTIONS: readonly SettingsSectionLink[] = [
  { to: '/settings/preferences', label: 'settings.preferences.title', icon: SlidersHorizontal },
  { to: '/settings/account', label: 'settings.account.title', icon: UserRound },
];

/** The open section is filled; the others only on hover. */
const LINK_CLASS =
  'flex min-h-10 items-center gap-2.5 rounded-md px-3 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-[current=page]:bg-muted aria-[current=page]:text-foreground';

export interface SettingsNavProps {
  className?: string;
}

/**
 * The list of settings sections: down the side from medium screens up, across the top on phones.
 * The open one is marked for assistive tech (`aria-current`, which the router's `Link` sets).
 */
export const SettingsNav: FC<SettingsNavProps> = ({ className }) => {
  const { t } = useTranslation();

  return (
    <nav aria-label={t('settings.nav')} className={className}>
      <ul className={cn('flex flex-wrap gap-1 md:flex-col')}>
        {SETTINGS_SECTIONS.map(({ to, label, icon: Icon }) => (
          <li key={to}>
            <Link to={to} className={LINK_CLASS}>
              <Icon aria-hidden className="size-4 shrink-0" />
              {t(label)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
};

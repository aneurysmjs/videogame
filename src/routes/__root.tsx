/// <reference types="vite/client" />
import type { QueryClient } from '@tanstack/react-query';
import { Outlet, createRootRouteWithContext, HeadContent, Scripts } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { NotFound } from '@/components/core/NotFound';
import { Shell } from '@/components/core/Shell';
import { ThemeProvider, useStoredTheme } from '@/components/providers/ThemeProvider';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useStoredLocale } from '@/hooks/useStoredLocale';
import { getI18n } from '@/lib/i18n';
import { THEME_BOOT_SCRIPT } from '@/lib/theme';
import { AccountSync } from '@/modules/auth/components/AccountSync';
import { AuthProvider } from '@/modules/auth/components/AuthProvider';
import { PreferencesSync } from '@/modules/settings/components/PreferencesSync';
import appCss from '../styles.css?url';

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'videogame' },
    ],
    links: [{ rel: 'stylesheet', href: appCss }],
    // Before the first paint: the static shell is built with the default theme.
    scripts: [{ children: THEME_BOOT_SCRIPT }],
  }),
  component: RootComponent,
  notFoundComponent: NotFound,
});

function RootComponent() {
  return (
    <RootDocument>
      <Shell>
        <Outlet />
      </Shell>
    </RootDocument>
  );
}

interface RootDocumentProps {
  readonly children: ReactNode;
}

function RootDocument({ children }: RootDocumentProps) {
  const theme = useStoredTheme();
  const locale = useStoredLocale();

  return (
    // The boot script may already have changed the class the shell was built with.
    <html lang={locale} className={theme} suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <I18nextProvider i18n={getI18n(locale)}>
          <ThemeProvider theme={theme}>
            <AuthProvider>
              <AccountSync />
              <PreferencesSync />
              <TooltipProvider>{children}</TooltipProvider>
            </AuthProvider>
            {/* Mounted once, at the root: a toast outlives the component that raised it. */}
            <Toaster />
          </ThemeProvider>
        </I18nextProvider>
        <Scripts />
      </body>
    </html>
  );
}

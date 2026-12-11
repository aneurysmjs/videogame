/// <reference types="vite/client" />
import type { QueryClient } from '@tanstack/react-query';
import { Outlet, createRootRouteWithContext, HeadContent, Scripts } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { NotFound } from '@/components/core/NotFound';
import { Shell } from '@/components/core/Shell';
import { ThemeProvider, useStoredTheme } from '@/components/providers/ThemeProvider';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { THEME_BOOT_SCRIPT } from '@/lib/theme';
import { AuthProvider } from '@/modules/auth/components/AuthProvider';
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

  return (
    // The boot script may already have changed the class the shell was built with.
    <html lang="en" className={theme} suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <ThemeProvider theme={theme}>
          <AuthProvider>
            <TooltipProvider>{children}</TooltipProvider>
          </AuthProvider>
          {/* Mounted once, at the root: a toast outlives the component that raised it. */}
          <Toaster />
        </ThemeProvider>
        <Scripts />
      </body>
    </html>
  );
}

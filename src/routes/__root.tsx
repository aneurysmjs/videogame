/// <reference types="vite/client" />
import type { QueryClient } from '@tanstack/react-query';
import { Outlet, createRootRouteWithContext, HeadContent, Scripts } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Shell } from '@/components/core/Shell';
import { ThemeProvider } from '@/components/providers/ThemeProvider';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getThemeServerFn } from '@/lib/theme';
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
  }),
  // Cookie-backed preferences are read on the server so SSR renders the right markup up front.
  loader: async () => {
    const theme = await getThemeServerFn();

    return { theme };
  },
  component: RootComponent,
  notFoundComponent: NotFound,
});

function NotFound() {
  return (
    <div className="flex h-full items-center justify-center">
      <div className="text-center">
        <h1 className="mb-4 text-6xl font-bold">404</h1>
        <p className="mb-6 text-muted-foreground">Page not found</p>
      </div>
    </div>
  );
}

function RootComponent() {
  return (
    <RootDocument>
      <Shell>
        <Outlet />
      </Shell>
    </RootDocument>
  );
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  const { theme } = Route.useLoaderData();

  return (
    <html lang="en" className={theme}>
      <head>
        <HeadContent />
      </head>
      <body>
        <ThemeProvider theme={theme}>
          <TooltipProvider>{children}</TooltipProvider>
          {/* Mounted once, at the root: a toast outlives the component that raised it. */}
          <Toaster />
        </ThemeProvider>
        <Scripts />
      </body>
    </html>
  );
}

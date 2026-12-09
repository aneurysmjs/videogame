import { createFileRoute } from '@tanstack/react-router';
import { NotFound } from '@/components/core/NotFound';

/**
 * Every unknown path. The site is one static shell, built for `/` with an empty outlet; a route
 * here (client-only, like `/`) keeps the page the same shape as that shell, so it hydrates. The
 * root's `notFoundComponent` alone would replace the whole document and fail to hydrate.
 */
export const Route = createFileRoute('/$')({
  ssr: false,
  component: NotFound,
});

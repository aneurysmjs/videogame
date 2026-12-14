import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/settings/')({
  ssr: false,
  // Settings open on their first section.
  beforeLoad: () => {
    throw redirect({ to: '/settings/preferences', replace: true });
  },
});

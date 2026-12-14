import { createFileRoute } from '@tanstack/react-router';
import { AccountPage } from '@/modules/settings/components/AccountPage';

export const Route = createFileRoute('/settings/account')({
  ssr: false,
  component: AccountPage,
});

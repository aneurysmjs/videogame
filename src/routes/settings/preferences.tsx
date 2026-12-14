import { createFileRoute } from '@tanstack/react-router';
import { PreferencesPage } from '@/modules/settings/components/PreferencesPage';

export const Route = createFileRoute('/settings/preferences')({
  ssr: false,
  component: PreferencesPage,
});

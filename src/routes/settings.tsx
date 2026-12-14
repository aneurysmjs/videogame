import { createFileRoute, Outlet } from '@tanstack/react-router';
import { SettingsLayout } from '@/modules/settings/components/SettingsLayout';
import { SignedInOnly } from '@/modules/settings/components/SignedInOnly';

export const Route = createFileRoute('/settings')({
  // A player's settings are theirs: who is signed in, and what is kept, live in the browser.
  ssr: false,
  component: SettingsRoute,
});

function SettingsRoute() {
  return (
    <SignedInOnly>
      <SettingsLayout>
        <Outlet />
      </SettingsLayout>
    </SignedInOnly>
  );
}

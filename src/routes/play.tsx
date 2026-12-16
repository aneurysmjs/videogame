import { createFileRoute, redirect } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { API_CONFIG } from '@/lib/apiConfig';
import { OnlinePage } from '@/modules/game/components/OnlinePage';
import { SignedInOnly } from '@/modules/settings/components/SignedInOnly';

/** What the page's address may carry: the code of a room to join. */
export interface PlaySearch {
  room?: string;
}

export const Route = createFileRoute('/play')({
  // Who is signed in lives in the browser, and the match is played from it.
  ssr: false,
  validateSearch: (search: Record<string, unknown>): PlaySearch =>
    typeof search.room === 'string' ? { room: search.room } : {},
  // The API gives the tickets: a build with none has no online play.
  beforeLoad: () => {
    if (!API_CONFIG.ok) {
      throw redirect({ to: '/', replace: true });
    }
  },
  component: PlayRoute,
});

function PlayRoute() {
  const { t } = useTranslation();
  const { room } = Route.useSearch();

  return (
    <SignedInOnly title={t('online.signed_out')} hint={t('online.signed_out_hint')}>
      <OnlinePage room={room} />
    </SignedInOnly>
  );
}

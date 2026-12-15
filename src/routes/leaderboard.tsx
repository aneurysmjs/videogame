import { createFileRoute, redirect } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { API_CONFIG } from '@/lib/apiConfig';
import { LeaderboardPage } from '@/modules/game/components/LeaderboardPage';
import { SignedInOnly } from '@/modules/settings/components/SignedInOnly';

export const Route = createFileRoute('/leaderboard')({
  // Who is signed in lives in the browser, and the board is read for them.
  ssr: false,
  // The API keeps the board: a build with none has no board to show.
  beforeLoad: () => {
    if (!API_CONFIG.ok) {
      throw redirect({ to: '/', replace: true });
    }
  },
  component: LeaderboardRoute,
});

function LeaderboardRoute() {
  const { t } = useTranslation();

  return (
    <SignedInOnly title={t('board.signed_out')} hint={t('board.signed_out_hint')}>
      <LeaderboardPage />
    </SignedInOnly>
  );
}

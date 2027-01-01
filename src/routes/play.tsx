import { createFileRoute, redirect } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { API_CONFIG } from '@/lib/apiConfig';
import { OnlinePage } from '@/modules/game/components/OnlinePage';
import { CONTENT, DEFAULT_TUNING } from '@/modules/game/infra/content';
import { PORTRAITS } from '@/modules/game/infra/portraits';
import type { CharacterDefinition, Loadout } from '@/modules/game/lib/content';
import { LoadoutScreen } from '@/modules/loadout/components/LoadoutScreen';
import { readLastCharacter, readPick } from '@/modules/loadout/infra/loadout.storage';
import { startingCharacter, startingLoadout } from '@/modules/loadout/lib/startingLoadout';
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

/** The character picked last in this browser, and what of her last pick still passes. */
const lastCharacter = (): CharacterDefinition =>
  startingCharacter({ content: CONTENT, saved: readLastCharacter() });

function lastPick(): Loadout {
  const character = lastCharacter();

  return startingLoadout({ content: CONTENT, character, saved: readPick(character.id) });
}

function PlayRoute() {
  const { t } = useTranslation();
  const { room } = Route.useSearch();
  const [loadout] = useState(lastPick);

  return (
    <SignedInOnly title={t('online.signed_out')} hint={t('online.signed_out_hint')}>
      <OnlinePage
        room={room}
        loadout={loadout}
        picker={(done) => (
          <LoadoutScreen
            content={CONTENT}
            character={lastCharacter()}
            portraits={PORTRAITS}
            tuning={DEFAULT_TUNING}
            startLabel={t('online.loadout_done')}
            onStart={done}
          />
        )}
      />
    </SignedInOnly>
  );
}

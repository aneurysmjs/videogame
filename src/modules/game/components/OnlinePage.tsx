import { useNavigate } from '@tanstack/react-router';
import { type FC, type ReactNode, useState } from 'react';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { useAdminStatus } from '@/modules/auth/hooks/useAdminStatus';
import { Lobby } from '@/modules/game/components/Lobby';
import { OnlineMatch } from '@/modules/game/components/OnlineMatch';
import { GAME_LEVEL } from '@/modules/game/infra/content';
import type { PlayDestination } from '@/modules/game/infra/playTickets';
import type { Loadout } from '@/modules/game/lib/content';
import { typedRoomCode } from '@/modules/game/lib/onlineClient/roomLink';

/** A match the page is in: each start is a new one, with a connection of its own. */
interface Match {
  id: number;
  destination: PlayDestination;
  /** What she plays with in it: her pick as it started. */
  loadout: Loadout;
}

interface OnlinePageProps {
  /** The room the page's link named (`?room=`), read once: the match owns the page after. */
  room?: string;
  /** What she plays with, until she picks another: her last pick. */
  loadout: Loadout;
  /**
   * The screen she picks another on, which calls `done` with it: the page that holds both gives it,
   * since the game never imports it.
   */
  picker: (done: (picked: Loadout) => void) => ReactNode;
}

/**
 * Online play, for a signed-in player: the lobby, or the match it started. A link with a room's
 * code joins it at once. Once seated, the page's address names the room, so it can be copied from
 * there too; going back to the lobby takes the code off it. What she plays with is her last pick,
 * also for a link's room, and the lobby is where she changes it.
 */
export const OnlinePage: FC<OnlinePageProps> = ({ room, loadout: lastPick, picker }) => {
  const { state } = useAuth();
  const { isAdmin } = useAdminStatus();
  const navigate = useNavigate();
  const [loadout, setLoadout] = useState(lastPick);
  const [picking, setPicking] = useState(false);
  const [match, setMatch] = useState<Match | null>(() => {
    const code = room === undefined ? null : typedRoomCode(room);
    return code === null ? null : { id: 1, destination: { room: code }, loadout: lastPick };
  });

  if (state.status !== 'signed-in') {
    return null;
  }

  const start = (destination: PlayDestination) =>
    setMatch((was) => ({ id: (was?.id ?? 0) + 1, destination, loadout }));

  if (match === null && picking) {
    return picker((picked) => {
      setLoadout(picked);
      setPicking(false);
    });
  }

  if (match === null) {
    return (
      <Lobby
        initialCode={room}
        loadout={loadout}
        onChangeLoadout={() => setPicking(true)}
        onCreate={() => start({ room: null, level: GAME_LEVEL })}
        onJoin={(code) => start({ room: code })}
      />
    );
  }

  return (
    <OnlineMatch
      key={match.id}
      uid={state.user.uid}
      destination={match.destination}
      loadout={match.loadout}
      detailed={isAdmin}
      onRoom={(code) => void navigate({ to: '/play', search: { room: code }, replace: true })}
      onStart={start}
      onLobby={() => {
        setMatch(null);
        void navigate({ to: '/play', search: {}, replace: true });
      }}
    />
  );
};

import type { components } from '@/modules/game/infra/play.generated';

/**
 * A ticket, and where to take it: the game server at `url`, in the first message on the socket,
 * before `expires_at`. What the ticket says is the game server's to read, never the page's.
 */
export type PlayTicket = components['schemas']['PlayTicketResponse'];

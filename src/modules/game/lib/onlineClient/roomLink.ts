import { ROOM_CODE_SHAPE } from '@/modules/game/lib/online/roomCodes';

/**
 * A room's code as a player types it, and the link that joins it. The API takes a code only in
 * capitals (6 letters or digits), so a typed one is put in capitals, its spaces dropped, before it
 * is sent. A code of the right shape that no room has is the server's to refuse
 * (`room_not_found`): only one of the wrong shape is refused here.
 */

/** The code `text` was typed as, or `null` when it cannot be one. */
export function typedRoomCode(text: string): string | null {
  const code = text.replace(/\s+/g, '').toUpperCase();

  return ROOM_CODE_SHAPE.test(code) ? code : null;
}

/** The link that joins room `code`, on the site at `origin` (`https://videogame.jero.dev`). */
export function roomLink(origin: string, code: string): string {
  return `${origin}/play?room=${encodeURIComponent(code)}`;
}

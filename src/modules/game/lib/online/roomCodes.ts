/**
 * A room's code (`K7QF3M`): what two players meet by, in a link or typed. Six characters, made by
 * the game server: the server's character first, then five random ones.
 *
 * - **The first character names the server that holds the room**, so the API can answer a code's
 *   server without a list of rooms. Each server is told its character beside its id (a setting of
 *   its own: an id like `nyc1` is not a character), and with many servers no two share one.
 * - **The characters are hard to confuse**: no 0 or O, no 1 or I. There are 32, so a random byte
 *   picks one with no bias (256 is 8 × 32), and a server has 32⁵, about 33 million, codes.
 * - **Every code is one the API takes**: 6 capital ASCII letters or digits (`ROOM_CODE_SHAPE`).
 *
 * Pure: the randomness is passed in. The server passes a secure source (`crypto.getRandomValues`),
 * since a code that can be guessed is a seat a stranger can take.
 */

/** The characters a code is made from: digits and capitals, less 0, O, 1 and I. */
export const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export const ROOM_CODE_LENGTH = 6;

/**
 * A room's code as the API takes it, and as a `hello` must carry it: 6 capital ASCII letters or
 * digits, exactly. Only the shape: a code with a character no code is made from is a code no room
 * has (`room_not_found`), not a broken message.
 */
export const ROOM_CODE_SHAPE = /^[A-Z0-9]{6}$/;

/** Whether `text` can be a server's character: one character of the alphabet. */
export function isServerCharacter(text: string): boolean {
  return text.length === 1 && CODE_ALPHABET.includes(text);
}

/** The character that names the server holding the room `code`. */
export function serverCharacterOf(code: string): string {
  return code.charAt(0);
}

export interface RoomCodeParams {
  /** The character of the server making it (`isServerCharacter`). */
  server: string;
  /** At least 5 random bytes: one for each character after the first. */
  bytes: ArrayLike<number>;
}

/** The code `bytes` make on `server`. */
export function roomCode({ server, bytes }: RoomCodeParams): string {
  if (!isServerCharacter(server)) {
    throw new Error(`"${server}" is not a server's character: one of ${CODE_ALPHABET}.`);
  }
  if (bytes.length < ROOM_CODE_LENGTH - 1) {
    throw new Error(
      `A room's code needs ${ROOM_CODE_LENGTH - 1} random bytes, not ${bytes.length}.`,
    );
  }
  let code = server;
  for (let at = 0; at < ROOM_CODE_LENGTH - 1; at++) {
    // The byte's low 5 bits: any number picks a character, and a byte picks each alike.
    code += CODE_ALPHABET.charAt(bytes[at] & (CODE_ALPHABET.length - 1));
  }

  return code;
}

export interface FreshRoomCodeParams {
  server: string;
  /** `count` random bytes, from a secure source. */
  random: (count: number) => ArrayLike<number>;
  /** Whether a room on this server has the code already. */
  taken: (code: string) => boolean;
  /** How many codes to try before giving up. */
  tries?: number;
}

/**
 * A code no room on the server has, or `null` when `tries` random ones were all taken: with 33
 * million codes and a few hundred rooms at most, that is a server with a broken random source.
 */
export function freshRoomCode({
  server,
  random,
  taken,
  tries = 8,
}: FreshRoomCodeParams): string | null {
  for (let attempt = 0; attempt < tries; attempt++) {
    const code = roomCode({ server, bytes: random(ROOM_CODE_LENGTH - 1) });
    if (!taken(code)) {
      return code;
    }
  }

  return null;
}

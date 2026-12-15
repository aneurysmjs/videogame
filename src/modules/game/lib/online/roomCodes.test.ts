import { describe, expect, it } from 'vitest';
import {
  CODE_ALPHABET,
  freshRoomCode,
  isServerCharacter,
  ROOM_CODE_LENGTH,
  ROOM_CODE_SHAPE,
  roomCode,
  serverCharacterOf,
} from '@/modules/game/lib/online/roomCodes';

/** A room's code as the API takes it (crates/play/src/domain/destination.rs: `RoomCode::parse`). */
const API_ROOM_CODE = /^[A-Z0-9]{6}$/;

/** The bytes that pick `characters`, one each. */
function bytesFor(characters: string): number[] {
  return [...characters].map((character) => CODE_ALPHABET.indexOf(character));
}

describe('the code alphabet', () => {
  it('is 32 capitals and digits, none of them twice', () => {
    expect(CODE_ALPHABET).toHaveLength(32);
    expect(new Set(CODE_ALPHABET).size).toBe(32);
    expect(CODE_ALPHABET).toMatch(/^[A-Z0-9]+$/);
  });

  it('leaves out the characters hard to tell apart: 0 and O, 1 and I', () => {
    for (const character of '0O1I') {
      expect(CODE_ALPHABET).not.toContain(character);
    }
  });

  it('makes the plan’s example code', () => {
    expect([...'K7QF3M'].every((character) => CODE_ALPHABET.includes(character))).toBe(true);
    expect(roomCode({ server: 'K', bytes: bytesFor('7QF3M') })).toBe('K7QF3M');
  });
});

describe('roomCode', () => {
  it('is the server’s character, then one for each random byte', () => {
    const code = roomCode({ server: 'N', bytes: [0, 1, 2, 3, 31] });

    expect(code).toBe(`N${CODE_ALPHABET.slice(0, 4)}${CODE_ALPHABET[31]}`);
    expect(code).toHaveLength(ROOM_CODE_LENGTH);
    expect(serverCharacterOf(code)).toBe('N');
  });

  it('is always one the API takes', () => {
    for (let byte = 0; byte < 256; byte++) {
      const code = roomCode({
        server: CODE_ALPHABET[byte % 32],
        bytes: [byte, 255 - byte, 7, 128, byte],
      });

      expect(code).toMatch(API_ROOM_CODE);
      expect(code).toMatch(ROOM_CODE_SHAPE);
    }
  });

  it('picks every character alike from random bytes', () => {
    const counts = new Map<string, number>();
    for (let byte = 0; byte < 256; byte++) {
      const last = roomCode({ server: '2', bytes: [0, 0, 0, 0, byte] }).charAt(5);
      counts.set(last, (counts.get(last) ?? 0) + 1);
    }

    expect(counts.size).toBe(32);
    expect([...counts.values()].every((count) => count === 8)).toBe(true);
  });

  it('is the same for the same bytes, and takes only the first five', () => {
    const bytes = [9, 200, 33, 47, 120, 99, 1];

    expect(roomCode({ server: 'K', bytes })).toBe(
      roomCode({ server: 'K', bytes: bytes.slice(0, 5) }),
    );
    expect(roomCode({ server: 'K', bytes: new Uint8Array(bytes) })).toBe(
      roomCode({ server: 'K', bytes }),
    );
  });

  it('refuses a server’s character that is not one, and too few bytes', () => {
    for (const server of ['', 'O', '1', 'k', 'KK', 'Ж']) {
      expect(() => roomCode({ server, bytes: [1, 2, 3, 4, 5] }), server).toThrow(
        /not a server's character/,
      );
    }
    expect(() => roomCode({ server: 'K', bytes: [1, 2, 3, 4] })).toThrow(/5 random bytes/);
  });
});

describe('isServerCharacter', () => {
  it('is one character of the alphabet', () => {
    expect([...CODE_ALPHABET].every(isServerCharacter)).toBe(true);
    for (const text of ['', 'O', 'I', '0', '1', 'n', 'NY', 'nyc1', 'local']) {
      expect(isServerCharacter(text), text).toBe(false);
    }
  });
});

describe('freshRoomCode', () => {
  /** A random source that gives these bytes, five at a time. */
  function source(...codes: string[]): (count: number) => number[] {
    let next = 0;

    return (count) => {
      expect(count).toBe(5);
      return bytesFor(codes[next++ % codes.length]);
    };
  }

  it('makes a code no room on the server has', () => {
    const taken = new Set(['K7QF3M', 'K22222']);

    expect(
      freshRoomCode({
        server: 'K',
        random: source('7QF3M', '22222', 'ABCDE'),
        taken: (code) => taken.has(code),
      }),
    ).toBe('KABCDE');
  });

  it('gives up after its tries, rather than loop on a broken random source', () => {
    let calls = 0;
    const code = freshRoomCode({
      server: 'K',
      random: (count) => {
        calls += 1;
        return new Array<number>(count).fill(0);
      },
      taken: () => true,
      tries: 3,
    });

    expect(code).toBeNull();
    expect(calls).toBe(3);
  });
});

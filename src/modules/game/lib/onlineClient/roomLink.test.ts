import { describe, expect, it } from 'vitest';
import { roomLink, typedRoomCode } from '@/modules/game/lib/onlineClient/roomLink';

describe('a typed room code', () => {
  it('is put in capitals, its spaces dropped', () => {
    expect(typedRoomCode('ab2c3d')).toBe('AB2C3D');
    expect(typedRoomCode('  AB2 C3D ')).toBe('AB2C3D');
  });

  it('is none when it is not 6 letters or digits', () => {
    for (const text of ['', 'AB2C3', 'AB2C3DE', 'AB-C3D', 'ÄB2C3D']) {
      expect(typedRoomCode(text)).toBeNull();
    }
  });

  it('keeps letters no code is made of: the server says no room has it', () => {
    expect(typedRoomCode('oo1i00')).toBe('OO1I00');
  });
});

describe('a room link', () => {
  it('opens the online page at the room', () => {
    expect(roomLink('https://videogame.jero.dev', 'AB2C3D')).toBe(
      'https://videogame.jero.dev/play?room=AB2C3D',
    );
  });
});

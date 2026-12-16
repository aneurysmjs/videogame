// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { DEFAULT_PORT, readConfig, ROOM_LIMIT } from './config';

const SECRET = 'a-secret-of-thirty-two-bytes-for-tests';

const REQUIRED = {
  PLAY_TICKET_SECRET: SECRET,
  PLAY_SERVER_ID: 'nyc1',
  PLAY_SERVER_CHARACTER: 'K',
};

function problemsOf(env: Record<string, string | undefined>): string[] {
  const read = readConfig(env);
  return read.ok ? [] : read.problems;
}

describe('readConfig', () => {
  it('takes the three required settings, with every other one at its default', () => {
    const read = readConfig(REQUIRED);

    expect(read).toEqual({
      ok: true,
      config: {
        secret: SECRET,
        serverId: 'nyc1',
        character: 'K',
        origins: new Set(),
        port: DEFAULT_PORT,
        maxRooms: ROOM_LIMIT,
        clientIpHeader: null,
      },
    });
    expect(DEFAULT_PORT).toBe(4002);
  });

  it('reads every optional one, trimmed', () => {
    const read = readConfig({
      ...REQUIRED,
      PLAY_ALLOWED_ORIGINS: ' https://videogame.jero.dev , http://localhost:3000 ',
      PORT: '4777',
      PLAY_MAX_ROOMS: '75',
      CLIENT_IP_HEADER: ' X-Real-IP ',
    });

    expect(read.ok && read.config).toMatchObject({
      origins: new Set(['https://videogame.jero.dev', 'http://localhost:3000']),
      port: 4777,
      maxRooms: 75,
      clientIpHeader: 'x-real-ip',
    });
  });

  it('takes a blank value as unset, as compose passes one nobody set', () => {
    const read = readConfig({
      ...REQUIRED,
      PLAY_ALLOWED_ORIGINS: '',
      PORT: ' ',
      PLAY_MAX_ROOMS: '',
      CLIENT_IP_HEADER: '',
    });

    expect(read.ok && read.config).toMatchObject({
      origins: new Set(),
      port: DEFAULT_PORT,
      maxRooms: ROOM_LIMIT,
      clientIpHeader: null,
    });
    expect(problemsOf({ ...REQUIRED, PLAY_SERVER_ID: '  ' })).toEqual([
      'PLAY_SERVER_ID is unset: this server’s id, as the API names it',
    ]);
  });

  it('names every required setting that is unset', () => {
    expect(problemsOf({})).toEqual([
      'PLAY_TICKET_SECRET is unset: the secret tickets are signed with, the API’s own',
      'PLAY_SERVER_ID is unset: this server’s id, as the API names it',
      'PLAY_SERVER_CHARACTER is unset: the character its room codes start with',
    ]);
  });

  it('refuses a secret under 32 bytes, counting bytes, without showing it', () => {
    const short = 'x'.repeat(31);
    const problems = problemsOf({ ...REQUIRED, PLAY_TICKET_SECRET: short });

    expect(problems).toEqual([
      "PLAY_TICKET_SECRET is 31 bytes: a ticket's secret must be at least 32",
    ]);
    expect(problems.join()).not.toContain(short);
    // 16 two-byte letters are 32 bytes, as the API counts them.
    expect(problemsOf({ ...REQUIRED, PLAY_TICKET_SECRET: 'ñ'.repeat(16) })).toEqual([]);
  });

  it('holds the id to the API’s shape, and the character to the codes’ alphabet', () => {
    for (const id of ['Local 1', 'NYC1', '-nyc', 'x'.repeat(33)]) {
      expect(problemsOf({ ...REQUIRED, PLAY_SERVER_ID: id })[0]).toMatch(/^PLAY_SERVER_ID `/);
    }
    expect(problemsOf({ ...REQUIRED, PLAY_SERVER_ID: 'x'.repeat(32) })).toEqual([]);
    for (const character of ['O', '0', '1', 'I', 'k', 'KK']) {
      expect(problemsOf({ ...REQUIRED, PLAY_SERVER_CHARACTER: character })).toEqual([
        `PLAY_SERVER_CHARACTER \`${character}\` is not one of 23456789ABCDEFGHJKLMNPQRSTUVWXYZ`,
      ]);
    }
  });

  it('refuses an origin a browser would never send', () => {
    for (const origin of ['videogame.jero.dev', 'https://videogame.jero.dev/', 'ftp://x.dev']) {
      expect(problemsOf({ ...REQUIRED, PLAY_ALLOWED_ORIGINS: origin })[0]).toContain(
        `PLAY_ALLOWED_ORIGINS holds \`${origin}\``,
      );
    }
  });

  it('refuses a port or a room limit that is not a whole number in range', () => {
    expect(problemsOf({ ...REQUIRED, PORT: '0' })).toEqual([
      'PORT `0` is not a whole number from 1 to 65535',
    ]);
    expect(problemsOf({ ...REQUIRED, PORT: '4002.5' })).toHaveLength(1);
    expect(problemsOf({ ...REQUIRED, PLAY_MAX_ROOMS: 'many' })).toEqual([
      'PLAY_MAX_ROOMS `many` is not a whole number from 1 to 100000',
    ]);
  });

  it('refuses a client address header whose first entries the caller writes, as the API does', () => {
    expect(problemsOf({ ...REQUIRED, CLIENT_IP_HEADER: 'X-Forwarded-For' })[0]).toMatch(
      /^CLIENT_IP_HEADER `x-forwarded-for` holds a list/,
    );
    expect(problemsOf({ ...REQUIRED, CLIENT_IP_HEADER: 'Forwarded' })).toHaveLength(1);
    expect(problemsOf({ ...REQUIRED, CLIENT_IP_HEADER: 'X Real IP' })).toEqual([
      "CLIENT_IP_HEADER `x real ip` is not a header's name",
    ]);
  });
});

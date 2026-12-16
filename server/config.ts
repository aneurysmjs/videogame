import { isServerCharacter } from '@/modules/game/lib/online/roomCodes';

/**
 * The game server's settings, read once as it starts, from its environment. Each is trimmed, and a
 * blank one is an unset one, as in the API: compose passes a variable nobody set as an empty
 * string. A setting that cannot work stops the server at startup, naming it and never showing the
 * secret.
 *
 * | Variable | Holds |
 * | --- | --- |
 * | `PLAY_TICKET_SECRET` | The secret tickets are signed with, the API's own: its text is the key. At least 32 bytes. Required. |
 * | `PLAY_SERVER_ID` | This server's id, as the API's `PLAY_SERVER_ID` names it: a ticket's `aud`. Required. |
 * | `PLAY_SERVER_CHARACTER` | The character every room code it makes starts with: one of the 32 codes are made from. Required. |
 * | `PLAY_ALLOWED_ORIGINS` | The pages that may open a socket, comma-separated, each as a browser sends it (`https://videogame.jero.dev`). Unset: none. A socket with no `Origin` (not a browser) is let in. |
 * | `PORT` | Where it listens: 4002 unless set. |
 * | `PLAY_MAX_ROOMS` | The most rooms at once (`ROOM_LIMIT` unless set): half the ceiling the load test found. |
 * | `CLIENT_IP_HEADER` | Behind a proxy, the header it sets to the address it was connected from (`X-Real-IP`): the limits per address count by it. Unset: the socket's own address. |
 */

/** The fewest bytes a ticket's secret may have: the API's own floor. */
export const MIN_SECRET_BYTES = 32;

/** Where the server listens unless `PORT` says otherwise. */
export const DEFAULT_PORT = 4002;

/**
 * The most rooms at once unless `PLAY_MAX_ROOMS` says otherwise: half the ceiling the load test
 * measured in a container the droplet's size (the multiplayer plan's decision 13). That was 150
 * rooms of two, on arm64, in December 2026: filled fast, the server took 150 and held them with
 * its ticks on time, and memory, not the core, stopped it there. Measure again before raising it.
 */
export const ROOM_LIMIT = 75;

/** A server's id, as the API takes it: 1 to 32 lowercase letters, digits and dashes. */
const SERVER_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;

/** A header's name: a token, as HTTP spells one. */
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

export interface PlayConfig {
  /** The key tickets are checked with: the secret's text. Never logged. */
  secret: string;
  serverId: string;
  /** The first character of every room code this server makes. */
  character: string;
  /** The `Origin`s a socket may come from. */
  origins: ReadonlySet<string>;
  port: number;
  maxRooms: number;
  /** The header that carries a client's own address, in lower case, or `null` for the socket's. */
  clientIpHeader: string | null;
}

/** What the environment holds, by name: `process.env`. */
export type Environment = Readonly<Record<string, string | undefined>>;

export type ConfigRead = ConfigReadOk | ConfigReadFailed;

export interface ConfigReadOk {
  ok: true;
  config: PlayConfig;
}

export interface ConfigReadFailed {
  ok: false;
  /** One line for each setting that cannot work, naming it. */
  problems: string[];
}

/** The variable `name`, trimmed; `null` when unset or blank. */
function setting(env: Environment, name: string): string | null {
  const value = env[name]?.trim();

  return value ? value : null;
}

/** Whether `text` is an origin as a browser sends one: a scheme, a host and a port, no more. */
function isOrigin(text: string): boolean {
  try {
    const url = new URL(text);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === text;
  } catch {
    return false;
  }
}

interface WholeNumberParams {
  name: string;
  least: number;
  most: number;
}

/** A whole number from `least` to `most`, or why it is not one. */
function wholeNumber(text: string, { name, least, most }: WholeNumberParams): number | string {
  const value = /^\d+$/.test(text) ? Number(text) : Number.NaN;

  return Number.isSafeInteger(value) && value >= least && value <= most
    ? value
    : `${name} \`${text}\` is not a whole number from ${least} to ${most}`;
}

/** The game server's settings from `env`, or every setting that cannot work. */
export function readConfig(env: Environment): ConfigRead {
  const problems: string[] = [];

  const secret = setting(env, 'PLAY_TICKET_SECRET');
  if (secret === null) {
    problems.push('PLAY_TICKET_SECRET is unset: the secret tickets are signed with, the API’s own');
  } else if (Buffer.byteLength(secret, 'utf8') < MIN_SECRET_BYTES) {
    // Its length, never the secret.
    problems.push(
      `PLAY_TICKET_SECRET is ${Buffer.byteLength(secret, 'utf8')} bytes: a ticket's secret must be at least ${MIN_SECRET_BYTES}`,
    );
  }

  const serverId = setting(env, 'PLAY_SERVER_ID');
  if (serverId === null) {
    problems.push('PLAY_SERVER_ID is unset: this server’s id, as the API names it');
  } else if (!SERVER_ID.test(serverId)) {
    problems.push(
      `PLAY_SERVER_ID \`${serverId}\` is not a server's id: 1 to 32 lowercase letters, digits and dashes, starting with a letter or a digit`,
    );
  }

  const character = setting(env, 'PLAY_SERVER_CHARACTER');
  if (character === null) {
    problems.push('PLAY_SERVER_CHARACTER is unset: the character its room codes start with');
  } else if (!isServerCharacter(character)) {
    problems.push(
      `PLAY_SERVER_CHARACTER \`${character}\` is not one of 23456789ABCDEFGHJKLMNPQRSTUVWXYZ`,
    );
  }

  const origins = (setting(env, 'PLAY_ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  for (const origin of origins.filter((each) => !isOrigin(each))) {
    problems.push(
      `PLAY_ALLOWED_ORIGINS holds \`${origin}\`, which is not an origin as a browser sends it (https://videogame.jero.dev)`,
    );
  }

  const portText = setting(env, 'PORT');
  const port =
    portText === null
      ? DEFAULT_PORT
      : wholeNumber(portText, { name: 'PORT', least: 1, most: 65535 });
  const roomsText = setting(env, 'PLAY_MAX_ROOMS');
  const maxRooms =
    roomsText === null
      ? ROOM_LIMIT
      : wholeNumber(roomsText, { name: 'PLAY_MAX_ROOMS', least: 1, most: 100_000 });
  for (const value of [port, maxRooms]) {
    if (typeof value === 'string') {
      problems.push(value);
    }
  }

  const header = setting(env, 'CLIENT_IP_HEADER')?.toLowerCase() ?? null;
  if (header !== null && !HEADER_NAME.test(header)) {
    problems.push(`CLIENT_IP_HEADER \`${header}\` is not a header's name`);
  } else if (header === 'forwarded' || header === 'x-forwarded-for') {
    problems.push(
      `CLIENT_IP_HEADER \`${header}\` holds a list whose first entries the caller writes; name the header the proxy sets to the one address it was connected from, such as X-Real-IP`,
    );
  }

  if (problems.length > 0 || typeof port === 'string' || typeof maxRooms === 'string') {
    return { ok: false, problems };
  }

  return {
    ok: true,
    config: {
      secret: secret as string,
      serverId: serverId as string,
      character: character as string,
      origins: new Set(origins),
      port,
      maxRooms,
      clientIpHeader: header,
    },
  };
}

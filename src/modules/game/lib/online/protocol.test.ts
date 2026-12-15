import { describe, expect, it } from 'vitest';
import {
  ANGLE_LIMIT,
  CLOSE_CODES,
  type ClientMessage,
  encodeMessage,
  MAX_CLIENT_FRAME,
  PROTOCOL_VERSION,
  readClientMessage,
  readServerMessage,
  sameVersions,
  type ServerMessage,
} from '@/modules/game/lib/online/protocol';

const VERSIONS = { rules: '0123456789abcdef', content: 'fedcba9876543210' };
const MAKE = { t: 'hello', v: 1, ...VERSIONS, ticket: 'a.b.c', room: null, level: 'yard' };
const JOIN = { t: 'hello', v: 1, ...VERSIONS, ticket: 'a.b.c', room: 'K7QF3M' };
const RESUME = { t: 'hello', v: 1, ...VERSIONS, resume: 'r3sume-token', room: 'K7QF3M' };
const INPUT = {
  t: 'input',
  seq: 1042,
  forward: 1,
  strafe: 0,
  turn: 0,
  jump: false,
  yaw: 1.5708,
  pointing: 0.42,
};

const PLAYER = {
  position: { x: 1, y: 0, z: -2.5 },
  velocity: { x: 0, y: 0, z: 0 },
  grounded: true,
  facing: Math.PI,
  jumpBuffer: 0,
  airTime: 0,
  airJumps: 0,
};
const WELCOME = {
  t: 'welcome',
  v: 1,
  room: 'K7QF3M',
  level: 'yard',
  seats: [{ name: 'Ana_G', connected: true }, null],
  you: 0,
  tick: 120,
  tickRate: 60,
  sendRate: 60,
  returning: false,
  resume: 'r3sume-token',
};
const STATE = {
  t: 'state',
  tick: 121,
  seats: [{ connected: true, ack: 1042, player: PLAYER }, null],
};

/** What the client reader makes of `value`, sent as JSON. */
function readClient(value: unknown) {
  return readClientMessage(JSON.stringify(value));
}

/** What the server reader makes of `value`, sent as JSON. */
function readServer(value: unknown) {
  return readServerMessage(JSON.stringify(value));
}

const BAD = { ok: false, reason: 'bad_message' };
const MISMATCH = { ok: false, reason: 'version_mismatch' };

describe('readClientMessage', () => {
  it('reads the plan’s own examples of each message', () => {
    const examples = [
      '{"t":"hello","v":1,"ticket":"…","rules":"3fa9c2d1","content":"5b0e19a4c2f7d6e8","room":"K7QF3M"}',
      '{"t":"hello","v":1,"ticket":"…","rules":"3fa9c2d1","content":"5b0e19a4c2f7d6e8","room":null,"level":"yard"}',
      '{"t":"input","seq":1042,"forward":1,"strafe":0,"turn":0,"jump":false,"yaw":1.5708,"pointing":0.42}',
      '{"t":"ping","at":88213.5}',
      '{"t":"leave"}',
    ];

    for (const text of examples) {
      expect(readClientMessage(text), text).toEqual({ ok: true, message: JSON.parse(text) });
    }
  });

  it('makes a room, joins one or returns to a seat, and nothing in between', () => {
    for (const hello of [MAKE, JOIN, RESUME]) {
      expect(readClient(hello)).toEqual({ ok: true, message: hello });
    }

    const nonsense = [
      { ...JOIN, resume: 'r3sume-token' },
      { ...MAKE, ticket: undefined },
      { ...RESUME, room: null },
      { ...MAKE, level: undefined },
      { ...JOIN, level: 'yard' },
      { ...JOIN, ticket: '' },
      { ...RESUME, resume: '' },
      { ...RESUME, resume: 'r'.repeat(129) },
      { ...JOIN, rules: undefined },
      { ...JOIN, content: 'NOT-A-HASH' },
    ];
    for (const hello of nonsense) {
      expect(readClient(hello), JSON.stringify(hello)).toEqual(BAD);
    }
  });

  it('refuses a hello of another protocol version as a mismatch, whatever else it holds', () => {
    expect(readClient({ ...JOIN, v: 2 })).toEqual(MISMATCH);
    expect(readClient({ t: 'hello', v: 2, anything: ['else'] })).toEqual(MISMATCH);
    expect(readClient({ t: 'hello', v: 0 })).toEqual(MISMATCH);
    // Not a version at all: a broken message.
    expect(readClient({ ...JOIN, v: '1' })).toEqual(BAD);
    expect(readClient({ ...JOIN, v: undefined })).toEqual(BAD);
    // Only a hello is read for its version.
    expect(readClient({ ...INPUT, v: 2 })).toEqual(BAD);
  });

  it('takes a room’s code and a level by the API’s shape alone', () => {
    // A code with characters no code is made from is a room nobody has, not a broken message.
    for (const room of ['ZZZZZZ', '000000', 'I0O1L2']) {
      expect(readClient({ ...JOIN, room }).ok, room).toBe(true);
    }
    for (const room of ['', 'K7QF3', 'K7QF3MX', 'k7qf3m', 'K7QF3m', ' K7QF3', 'K7-F3M', 'K7QF3Ж']) {
      expect(readClient({ ...JOIN, room }), room).toEqual(BAD);
    }
    for (const level of ['yard', 'level-2', '0', 'a'.repeat(64)]) {
      expect(readClient({ ...MAKE, level }).ok, level).toBe(true);
    }
    for (const level of ['', 'Yard', '-yard', 'yard_2', 'yard.json', 'a'.repeat(65)]) {
      expect(readClient({ ...MAKE, level }), level).toEqual(BAD);
    }
  });

  it('refuses nonsense of every kind', () => {
    const texts = [
      '',
      'hello',
      '{',
      'null',
      '[]',
      '42',
      '"input"',
      '{}',
      '{"t":"shout"}',
      '{"t":"leave","extra":1}',
      '{"t":"ping"}',
      '{"t":"ping","at":"88213.5"}',
      '{"t":"ping","at":-1}',
      '{"t":"ping","at":1e13}',
    ];
    for (const text of texts) {
      expect(readClientMessage(text), text).toEqual(BAD);
    }

    const inputs = [
      { ...INPUT, forward: 0.5 },
      { ...INPUT, forward: 2 },
      { ...INPUT, strafe: '1' },
      { ...INPUT, turn: true },
      { ...INPUT, seq: -1 },
      { ...INPUT, seq: 1.5 },
      { ...INPUT, seq: '1' },
      { ...INPUT, seq: 2 ** 53 },
      { ...INPUT, jump: 'yes' },
      { ...INPUT, jump: 1 },
      { ...INPUT, yaw: '1.5' },
      { ...INPUT, yaw: null },
      { ...INPUT, yaw: ANGLE_LIMIT + 0.001 },
      { ...INPUT, pointing: -ANGLE_LIMIT - 0.001 },
      { ...INPUT, pointing: undefined },
      { ...INPUT, position: { x: 0, y: 0, z: 0 } },
    ];
    for (const input of inputs) {
      expect(readClient(input), JSON.stringify(input)).toEqual(BAD);
    }
  });

  it('refuses numbers that are not finite, written as JSON can write them', () => {
    const texts = [
      '{"t":"input","seq":1,"forward":1,"strafe":0,"turn":0,"jump":false,"yaw":1e999,"pointing":null}',
      '{"t":"input","seq":1,"forward":1,"strafe":0,"turn":0,"jump":false,"yaw":0,"pointing":-1e999}',
      '{"t":"input","seq":1e999,"forward":1,"strafe":0,"turn":0,"jump":false,"yaw":0,"pointing":null}',
      '{"t":"ping","at":1e999}',
    ];
    for (const text of texts) {
      expect(JSON.parse(text)).toBeTruthy();
      expect(readClientMessage(text), text).toEqual(BAD);
    }
  });

  it('takes angles up to a turn either way, and any seq a number holds exactly', () => {
    expect(readClient({ ...INPUT, yaw: ANGLE_LIMIT, pointing: -ANGLE_LIMIT }).ok).toBe(true);
    expect(readClient({ ...INPUT, yaw: -0, pointing: null }).ok).toBe(true);
    expect(readClient({ ...INPUT, seq: 0 }).ok).toBe(true);
    expect(readClient({ ...INPUT, seq: Number.MAX_SAFE_INTEGER }).ok).toBe(true);
  });

  it('refuses a frame longer than the most a client may send', () => {
    const long = readClient({ ...JOIN, ticket: 'x'.repeat(MAX_CLIENT_FRAME) });

    expect(long).toEqual(BAD);
  });

  it('gives back only the message’s own fields, even from a "__proto__" key', () => {
    // JSON.parse makes "__proto__" an own key, which a strict shape does not see; what comes out
    // is a new object of the message's fields alone.
    const read = readClientMessage('{"t":"leave","__proto__":{"polluted":true}}');

    expect(read).toEqual({ ok: true, message: { t: 'leave' } });
    expect(read.ok && Object.getOwnPropertyNames(read.message)).toEqual(['t']);
    expect(read.ok && Object.getPrototypeOf(read.message)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('reads what the protocol’s own encoder writes', () => {
    const messages: ClientMessage[] = [
      MAKE as ClientMessage,
      JOIN as ClientMessage,
      RESUME as ClientMessage,
      INPUT as ClientMessage,
      { t: 'ping', at: 5 },
      { t: 'leave' },
    ];
    for (const message of messages) {
      expect(readClientMessage(encodeMessage(message))).toEqual({ ok: true, message });
    }
  });
});

describe('readServerMessage', () => {
  it('reads each of the five messages', () => {
    const messages = [
      WELCOME,
      STATE,
      {
        t: 'roster',
        seats: [
          { name: null, connected: false },
          { name: 'Ben', connected: true },
        ],
      },
      { t: 'pong', at: 88213.5 },
      { t: 'error', code: 'room_full' },
    ];
    for (const message of messages) {
      expect(readServer(message)).toEqual({ ok: true, message });
    }
  });

  it('drops what it does not know, so a later server can add to a message', () => {
    const later = {
      ...STATE,
      scores: [3, 1],
      seats: [{ ...STATE.seats[0], team: 'red' }, null],
    };

    expect(readServer(later)).toEqual({ ok: true, message: STATE });
  });

  it('refuses a welcome of another protocol version as a mismatch', () => {
    expect(readServer({ ...WELCOME, v: 2 })).toEqual(MISMATCH);
    expect(readServer({ t: 'welcome', v: 2 })).toEqual(MISMATCH);
  });

  it('refuses what is not one of its messages', () => {
    const nonsense = [
      { ...WELCOME, seats: [] },
      { ...WELCOME, you: -1 },
      { ...WELCOME, sendRate: 0 },
      { ...WELCOME, room: 'k7qf3m' },
      { ...STATE, tick: 1.5 },
      { ...STATE, seats: [{ connected: true, ack: 1, player: { ...PLAYER, airJumps: -1 } }] },
      { ...STATE, seats: [{ connected: true, ack: null, player: { ...PLAYER, grounded: 1 } }] },
      { t: 'error', code: 'teapot' },
      { t: 'pong' },
      { t: 'hello' },
    ];
    for (const message of nonsense) {
      expect(readServer(message), JSON.stringify(message)).toEqual(BAD);
    }
    expect(readServerMessage('{"t":"pong","at":1e999}')).toEqual(BAD);
    expect(readServerMessage('not json')).toEqual(BAD);
  });

  it('reads what the protocol’s own encoder writes', () => {
    const message = STATE as ServerMessage;

    expect(readServerMessage(encodeMessage(message))).toEqual({ ok: true, message });
  });
});

describe('the protocol', () => {
  it('is version 1', () => {
    expect(PROTOCOL_VERSION).toBe(1);
  });

  it('closes with the plan’s codes, one each, from 4000', () => {
    expect(Object.entries(CLOSE_CODES)).toEqual([
      ['bad_message', 4000],
      ['unauthorized', 4001],
      ['version_mismatch', 4002],
      ['room_not_found', 4003],
      ['room_full', 4004],
      ['replaced', 4005],
      ['idle', 4006],
      ['flooding', 4007],
      ['too_slow', 4008],
      ['auth_timeout', 4009],
      ['server_full', 4010],
      ['room_closed', 4011],
      ['room_failed', 4012],
    ]);
  });

  it('plays together only with the same rules and the same content', () => {
    expect(sameVersions(VERSIONS, { ...VERSIONS })).toBe(true);
    expect(sameVersions(VERSIONS, { ...VERSIONS, rules: 'f'.repeat(16) })).toBe(false);
    expect(sameVersions(VERSIONS, { ...VERSIONS, content: '0'.repeat(16) })).toBe(false);
  });
});

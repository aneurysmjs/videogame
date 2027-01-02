import { describe, expect, it } from 'vitest';
import { TEST_INPUT } from '@/modules/game/lib/fixtures';
import {
  ANGLE_LIMIT,
  CLOSE_CODES,
  type ClientMessage,
  encodeMessage,
  INPUT_BOUNDS,
  MAX_CLIENT_FRAME,
  MAX_SEEN,
  PROTOCOL_VERSION,
  readClientMessage,
  readServerMessage,
  REPORT_BOUNDS,
  type ReportMessage,
  sameVersions,
  type ServerMessage,
} from '@/modules/game/lib/online/protocol';

const VERSIONS = { rules: '0123456789abcdef', content: 'fedcba9876543210' };
const LOADOUT = { character: 'player', weapons: ['compact-gun'], drones: ['medic', 'medic'] };
const MAKE = {
  t: 'hello',
  v: 5,
  ...VERSIONS,
  ticket: 'a.b.c',
  room: null,
  level: 'yard',
  loadout: LOADOUT,
};
const JOIN = { t: 'hello', v: 5, ...VERSIONS, ticket: 'a.b.c', room: 'K7QF3M', loadout: LOADOUT };
const RESUME = { t: 'hello', v: 5, ...VERSIONS, resume: 'r3sume-token', room: 'K7QF3M' };
const INPUT = {
  ...TEST_INPUT,
  t: 'input',
  seq: 1042,
  forward: 1,
  yaw: 1.5708,
  aim: { origin: { x: 1, y: 2.5, z: -3 }, direction: { x: 0.6, y: 0, z: -0.8 }, near: 3.2 },
  at: 88213,
};

/** A report as a page in a match sends one: five seconds of play. */
const REPORT: ReportMessage = {
  t: 'report',
  seq: 1042,
  ms: 5003,
  frames: 300,
  frameMostMs: 34,
  stepsLost: 0,
  hiddenMs: 0,
  hides: 0,
  inputs: 300,
  moving: 241,
  menu: 0,
  rules: [0, 0],
  network: [4, 12.34],
  match: [1, 40.5],
  networkAt: { ms: 2310, x: -13.3, y: 0, z: -13.4, pending: 21 },
  snaps: 0,
  aheadMs: 183,
  aheadMostMs: 250,
  rttMs: 121,
  rttMostMs: 188,
  stateGapMostMs: 67,
  marks: 1,
  markMs: 2600,
};

const ORIGIN = { x: 1, y: 2.5, z: -3 };
const AHEAD = { x: 0.6, y: 0, z: -0.8 };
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
  v: 5,
  room: 'K7QF3M',
  level: 'yard',
  seats: [{ name: 'Ana_G', connected: true, loadout: LOADOUT }, null],
  you: 0,
  tick: 120,
  tickRate: 60,
  sendRate: 60,
  returning: false,
  loadoutRefused: false,
  resume: 'r3sume-token',
};
const SEAT = {
  connected: true,
  ack: 1042,
  player: PLAYER,
  heading: 1,
  vitals: { health: 80 },
  armed: 1,
  weapons: {},
  drones: [],
};
const STATE = {
  t: 'state',
  tick: 121,
  seats: [SEAT, null],
  rockets: [{}, {}],
  grenades: [{}, {}],
  planted: [{}, {}],
  explosions: { going: [], nextId: 1 },
  backblasts: { going: [], nextId: 1 },
  events: [{ kind: 'sound', name: 'jump' }],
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
      '{"t":"hello","v":5,"ticket":"…","rules":"3fa9c2d1","content":"5b0e19a4c2f7d6e8","room":"K7QF3M","loadout":{"character":"rin","weapons":["c4","compact-gun"],"drones":["sentinel"]}}',
      '{"t":"hello","v":5,"ticket":"…","rules":"3fa9c2d1","content":"5b0e19a4c2f7d6e8","room":null,"level":"yard","loadout":{"character":"rin","weapons":["c4","compact-gun"],"drones":["sentinel"]}}',
      '{"t":"input","seq":1042,"forward":1,"strafe":0,"turn":0,"jump":false,"yaw":1.5708,"run":false,"trigger":{"held":false,"pressed":false,"released":false},"aim":{"origin":{"x":1,"y":2.5,"z":-3},"direction":{"x":0.6,"y":0,"z":-0.8},"near":3.2},"pick":null,"swap":false,"reload":false,"detonate":false,"seen":4711.38,"at":88213}',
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
    expect(readClient({ ...JOIN, v: 1 })).toEqual(MISMATCH);
    expect(readClient({ t: 'hello', v: 1, anything: ['else'] })).toEqual(MISMATCH);
    expect(readClient({ t: 'hello', v: 0 })).toEqual(MISMATCH);
    // Not a version at all: a broken message.
    expect(readClient({ ...JOIN, v: '1' })).toEqual(BAD);
    expect(readClient({ ...JOIN, v: undefined })).toEqual(BAD);
    // Only a hello is read for its version.
    expect(readClient({ ...INPUT, v: 1 })).toEqual(BAD);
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
      { ...INPUT, yaw: -ANGLE_LIMIT - 0.001 },
      { ...INPUT, pointing: 0.4 },
      { ...INPUT, run: 1 },
      { ...INPUT, run: undefined },
      { ...INPUT, trigger: true },
      { ...INPUT, trigger: { held: true, pressed: true } },
      { ...INPUT, trigger: { ...INPUT.trigger, held: 'yes' } },
      { ...INPUT, trigger: { ...INPUT.trigger, rate: 9 } },
      { ...INPUT, pick: 0 },
      { ...INPUT, pick: 5 },
      { ...INPUT, pick: '1' },
      { ...INPUT, pick: undefined },
      { ...INPUT, swap: null },
      { ...INPUT, reload: 1 },
      { ...INPUT, detonate: undefined },
      { ...INPUT, seen: undefined },
      { ...INPUT, seen: '12.5' },
      { ...INPUT, seen: -0.01 },
      { ...INPUT, seen: MAX_SEEN + 1 },
      { ...INPUT, aim: null },
      { ...INPUT, aim: { ...INPUT.aim, origin: { x: 0, y: 0 } } },
      { ...INPUT, aim: { ...INPUT.aim, origin: { x: 0, y: 0, z: INPUT_BOUNDS.origin + 1 } } },
      { ...INPUT, aim: { ...INPUT.aim, origin: { x: 0, y: null, z: 0 } } },
      { ...INPUT, aim: { ...INPUT.aim, near: -1 } },
      { ...INPUT, aim: { ...INPUT.aim, near: INPUT_BOUNDS.near + 1 } },
      { ...INPUT, aim: { ...INPUT.aim, hits: [1] } },
      // An aim that points nowhere, and one far longer than a unit vector.
      { ...INPUT, aim: { ...INPUT.aim, direction: { x: 0, y: 0, z: 0 } } },
      { ...INPUT, aim: { ...INPUT.aim, direction: { x: 9, y: 9, z: 9 } } },
      { ...INPUT, aim: { ...INPUT.aim, direction: { x: 1e9, y: 0, z: 0 } } },
      { ...INPUT, position: { x: 0, y: 0, z: 0 } },
      { ...INPUT, at: undefined },
      { ...INPUT, at: -1 },
      { ...INPUT, at: 1e13 },
      { ...INPUT, at: '88213' },
    ];
    for (const input of inputs) {
      expect(readClient(input), JSON.stringify(input)).toEqual(BAD);
    }
  });

  it('refuses numbers that are not finite, written as JSON can write them', () => {
    const texts = [
      ...['seq', 'yaw', 'seen', 'at'].map((key) => JSON.stringify({ ...INPUT, [key]: 'X' })),
      ...['x', 'y', 'z'].flatMap((axis) => [
        JSON.stringify({ ...INPUT, aim: { ...INPUT.aim, origin: { ...ORIGIN, [axis]: 'X' } } }),
        JSON.stringify({ ...INPUT, aim: { ...INPUT.aim, direction: { ...AHEAD, [axis]: 'X' } } }),
      ]),
      JSON.stringify({ ...INPUT, aim: { ...INPUT.aim, near: 'X' } }),
      JSON.stringify({ t: 'ping', at: 'X' }),
    ].flatMap((text) => [text.replace('"X"', '1e999'), text.replace('"X"', '-1e999')]);
    for (const text of texts) {
      expect(JSON.parse(text)).toBeTruthy();
      expect(readClientMessage(text), text).toEqual(BAD);
    }
  });

  it('takes angles up to a turn either way, and any seq a number holds exactly', () => {
    expect(readClient({ ...INPUT, yaw: ANGLE_LIMIT }).ok).toBe(true);
    expect(readClient({ ...INPUT, yaw: -ANGLE_LIMIT }).ok).toBe(true);
    expect(readClient({ ...INPUT, seen: null }).ok).toBe(true);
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
      REPORT,
    ];
    for (const message of messages) {
      expect(readClientMessage(encodeMessage(message))).toEqual({ ok: true, message });
    }
  });
});

describe('a report', () => {
  const REFUSED = (fields: string[]) => ({ ok: false, reason: 'bad_report', fields });

  it('is read as a page sends one, with nothing yet where the page has nothing', () => {
    expect(readClient(REPORT)).toEqual({ ok: true, message: REPORT });
    const early = {
      ...REPORT,
      network: [0, 0],
      networkAt: null,
      aheadMs: null,
      aheadMostMs: null,
      rttMs: null,
      rttMostMs: null,
      marks: 0,
      markMs: null,
    };
    expect(readClient(early)).toEqual({ ok: true, message: early });
  });

  it('takes every figure up to its bound, and none past it', () => {
    const { count, ms, cm, metres } = REPORT_BOUNDS;
    const most = {
      ...REPORT,
      ms,
      frames: count,
      frameMostMs: ms,
      hiddenMs: ms,
      rules: [count, cm],
      network: [count, cm],
      networkAt: { ms, x: -metres, y: metres, z: -metres, pending: count },
      rttMostMs: ms,
      marks: count,
      markMs: ms,
    };
    expect(readClient(most).ok).toBe(true);
    expect(encodeMessage(most as ReportMessage).length).toBeLessThan(MAX_CLIENT_FRAME);

    expect(readClient({ ...REPORT, frames: count + 1 })).toEqual(REFUSED(['frames']));
    expect(readClient({ ...REPORT, hiddenMs: ms + 1 })).toEqual(REFUSED(['hiddenMs']));
    expect(readClient({ ...REPORT, network: [1, cm + 1] })).toEqual(REFUSED(['network']));
    const far = { ...REPORT.networkAt, x: metres + 1 };
    expect(readClient({ ...REPORT, networkAt: far })).toEqual(REFUSED(['networkAt']));
    expect(readClient({ ...REPORT, marks: count + 1 })).toEqual(REFUSED(['marks']));
  });

  it('is refused, closing nothing, for any figure that is not one, naming the fields that broke', () => {
    const broken: [Record<string, unknown>, string[]][] = [
      [{ ...REPORT, inputs: -1 }, ['inputs']],
      [{ ...REPORT, inputs: 1.5 }, ['inputs']],
      [{ ...REPORT, moving: '3' }, ['moving']],
      [{ ...REPORT, frameMostMs: null }, ['frameMostMs']],
      [{ ...REPORT, rules: [1] }, ['rules']],
      [{ ...REPORT, rules: [1, 2, 3] }, ['rules']],
      [{ ...REPORT, seq: undefined, ms: undefined }, ['seq', 'ms']],
      [{ ...REPORT, browser: 'Firefox' }, ['browser']],
      [{ ...REPORT, networkAt: { ...REPORT.networkAt, account: 'a' } }, ['networkAt']],
      [{ ...REPORT, networkAt: undefined }, ['networkAt']],
      [{ ...REPORT, markMs: -1 }, ['markMs']],
      [{ ...REPORT, 'a key with spaces': 1 }, ['?']],
    ];
    for (const [report, fields] of broken) {
      expect(readClient(report), JSON.stringify(report)).toEqual(REFUSED(fields));
    }
    // A number JSON writes past the finite: a broken figure too.
    const text = encodeMessage(REPORT).replace('"frameMostMs":34', '"frameMostMs":1e999');
    expect(readClientMessage(text)).toEqual(REFUSED(['frameMostMs']));
  });

  it('names at most eight of the fields that broke it', () => {
    const many = Object.fromEntries(Array.from({ length: 20 }, (_, n) => [`x${'y'.repeat(n)}`, 1]));
    const read = readClient({ ...REPORT, ...many });

    expect(read.ok === false && read.reason === 'bad_report' && read.fields).toHaveLength(8);
  });

  it('is still bad_message when the frame is not one at all', () => {
    expect(readClientMessage(`{"t":"report","pad":"${'x'.repeat(MAX_CLIENT_FRAME)}"}`)).toEqual(
      BAD,
    );
    expect(readClientMessage('{"t":"report",')).toEqual(BAD);
  });
});

describe('readServerMessage', () => {
  it('reads what one player did to another, and refuses half of it', () => {
    const hit = {
      kind: 'playerHit',
      seat: 1,
      by: 0,
      weapon: 'compact-gun',
      damage: 12.5,
      at: { x: 1, y: 1.2, z: -3 },
    };
    const down = { kind: 'playerDown', seat: 1, by: 1, weapon: 'c4' };
    const told = { ...STATE, events: [hit, down] };

    expect(readServer(told)).toEqual({ ok: true, message: told });
    for (const event of [
      { ...hit, damage: undefined },
      { ...hit, at: { x: 1, y: 2 } },
      { ...hit, by: -1 },
      { ...down, weapon: 4 },
      { ...down, seat: 0.5 },
    ]) {
      expect(readServer({ ...STATE, events: [event] }), JSON.stringify(event)).toEqual(BAD);
    }
  });

  it('reads each of the five messages', () => {
    const messages = [
      WELCOME,
      STATE,
      {
        t: 'roster',
        seats: [
          { name: null, connected: false, loadout: LOADOUT },
          { name: 'Ben', connected: true, loadout: LOADOUT },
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
    };

    expect(readServer(later)).toEqual({ ok: true, message: STATE });
    // A seat's own may be told more, and the page that does not know of it plays on.
    const seats = [{ ...SEAT, team: 'red' }, null];
    expect(readServer({ ...STATE, seats }).ok).toBe(true);
  });

  it('refuses a welcome of another protocol version as a mismatch', () => {
    expect(readServer({ ...WELCOME, v: 1 })).toEqual(MISMATCH);
    expect(readServer({ t: 'welcome', v: 1 })).toEqual(MISMATCH);
  });

  it('refuses what is not one of its messages', () => {
    const nonsense = [
      { ...WELCOME, seats: [] },
      { ...WELCOME, you: -1 },
      { ...WELCOME, sendRate: 0 },
      { ...WELCOME, room: 'k7qf3m' },
      { ...STATE, tick: 1.5 },
      { ...STATE, seats: [{ ...SEAT, player: { ...PLAYER, airJumps: -1 } }] },
      { ...STATE, seats: [{ ...SEAT, player: { ...PLAYER, grounded: 1 } }] },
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
  it('is version 5', () => {
    expect(PROTOCOL_VERSION).toBe(5);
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

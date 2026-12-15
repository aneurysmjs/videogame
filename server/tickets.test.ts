// @vitest-environment node
import { describe, expect, it } from 'vitest';
import EXAMPLE from './ticket-example.json';
import { checkTicket, signTicket, type TicketClaims } from './tickets';

/**
 * The fixed example both repositories hold: the API's test makes these exact tokens
 * (`crates/play/ticket-example.json`, in videogame-api), and the game server must accept them.
 */
const AT = EXAMPLE.now * 1000;
const CHECK = { secret: EXAMPLE.secret, server: EXAMPLE.server_id, now: AT };

describe('the ticket example, as the API makes it', () => {
  it('is accepted, each ticket with its claims', () => {
    for (const ticket of EXAMPLE.tickets) {
      expect(checkTicket(ticket.token, CHECK), ticket.what).toEqual({
        ok: true,
        claims: ticket.claims,
      });
    }
  });

  it('is made byte for byte by the signer the tests and the scripted client use', () => {
    for (const ticket of EXAMPLE.tickets) {
      expect(signTicket(ticket.claims as TicketClaims, EXAMPLE.secret)).toBe(ticket.token);
    }
  });

  it('is taken until the second before exp, and not at exp: no leeway', () => {
    const [ana] = EXAMPLE.tickets;
    const end = ana.claims.exp * 1000;

    expect(checkTicket(ana.token, { ...CHECK, now: end - 1 }).ok).toBe(true);
    expect(checkTicket(ana.token, { ...CHECK, now: end })).toEqual({ ok: false, why: 'expired' });
  });

  it('is refused on another server', () => {
    for (const ticket of EXAMPLE.tickets) {
      expect(checkTicket(ticket.token, { ...CHECK, server: 'nyc2' })).toEqual({
        ok: false,
        why: 'another_server',
      });
    }
  });

  it('is refused under another secret', () => {
    const [ana] = EXAMPLE.tickets;

    expect(checkTicket(ana.token, { ...CHECK, secret: `${EXAMPLE.secret}-not` })).toEqual({
      ok: false,
      why: 'signature',
    });
  });

  it('is refused once a claim is changed after signing', () => {
    const [ana] = EXAMPLE.tickets;
    const [head, , signed] = ana.token.split('.');
    const forged = Buffer.from(JSON.stringify({ ...ana.claims, room: 'ABCDEF' })).toString(
      'base64url',
    );

    expect(checkTicket(`${head}.${forged}.${signed}`, CHECK)).toEqual({
      ok: false,
      why: 'signature',
    });
  });
});

describe('checkTicket', () => {
  const claims: TicketClaims = {
    sub: 'ana',
    handle: null,
    aud: 'nyc1',
    room: null,
    iat: EXAMPLE.now,
    exp: EXAMPLE.now + 60,
    jti: 'one',
  };

  it('refuses what is not a signed token, without reading it', () => {
    for (const token of ['', 'a.b', 'a.b.c.d', 'a.b.c', 'Zm9v.YmFy.!!', 'x'.repeat(2000)]) {
      expect(checkTicket(token, CHECK).ok, token.slice(0, 20)).toBe(false);
    }
  });

  it('refuses a token that is not HS256, even signed: "none" is not a signature', () => {
    const none = Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'none' })).toString('base64url');
    const [, body, signed] = signTicket(claims, EXAMPLE.secret).split('.');

    expect(checkTicket(`${none}.${body}.${signed}`, CHECK)).toEqual({
      ok: false,
      why: 'malformed',
    });
  });

  it('refuses a signed token whose claims are not a ticket’s', () => {
    const { jti: _, ...noId } = claims;

    expect(checkTicket(signTicket(noId as TicketClaims, EXAMPLE.secret), CHECK)).toEqual({
      ok: false,
      why: 'malformed',
    });
    expect(
      checkTicket(signTicket({ ...claims, exp: 1.5 } as TicketClaims, EXAMPLE.secret), CHECK),
    ).toEqual({ ok: false, why: 'malformed' });
  });
});

import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

/**
 * A ticket: what a signed-in player shows the game server in `hello`, made by the API's
 * `POST /v1/play/tickets` (its `play` module). A JWT signed with HMAC-SHA256 (`HS256`), whose key
 * is the shared secret's text, as its UTF-8 bytes. The server checks it by itself, with no call to
 * the API or to Google: its signature, that it has not ended, and that it names this server.
 * Whether it names the room `hello` asks for, and that it is used once, are the server's to check
 * against what it holds (`createPlayServer`).
 *
 * `ticket-example.json`, beside this file, is a copy of the API's `crates/play/ticket-example.json`:
 * the API's test makes its exact tokens, and this one's must accept them.
 */

/** A ticket's claims, in the order the API writes them. */
export interface TicketClaims {
  /** The account's id. */
  sub: string;
  /** The player's handle, or `null`: the name the other player sees. */
  handle: string | null;
  /** The id of the server it is for. */
  aud: string;
  /** The code of the room it joins, or `null` to make one. */
  room: string | null;
  /** When it was made, in whole seconds since 1970. */
  iat: number;
  /** When it ends: a server takes it while its clock is before this, with no leeway. */
  exp: number;
  /** Its own id: what a server remembers, so it is used once. */
  jti: string;
}

/** The one header a ticket has. */
const HEADER = { typ: 'JWT', alg: 'HS256' } as const;

const header = z.object({ alg: z.literal('HS256') });
const claims: z.ZodType<TicketClaims> = z.object({
  sub: z.string().min(1).max(64),
  handle: z.string().min(1).max(64).nullable(),
  aud: z.string().min(1).max(64),
  room: z.string().min(1).max(16).nullable(),
  iat: z.int(),
  exp: z.int(),
  jti: z.string().min(1).max(64),
});

/** Why a ticket was not taken. The client is told `unauthorized` whatever it is. */
export type TicketRefusal = 'malformed' | 'signature' | 'expired' | 'another_server';

export type TicketCheck = TicketTaken | TicketRefused;

export interface TicketTaken {
  ok: true;
  claims: TicketClaims;
}

export interface TicketRefused {
  ok: false;
  why: TicketRefusal;
}

export interface CheckTicketParams {
  secret: string;
  /** This server's id: the ticket's `aud` must be it. */
  server: string;
  /** The time, in milliseconds since 1970. */
  now: number;
}

function base64url(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64url');
}

function signature(signed: string, secret: string): Buffer {
  return createHmac('sha256', Buffer.from(secret, 'utf8')).update(signed).digest();
}

/** `part` (base64url) as JSON, or `undefined` when it is not. */
function decodeJson(part: string): unknown {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
}

const BASE64URL = /^[A-Za-z0-9_-]+$/;

/**
 * `token`'s claims, if its signature is the secret's, its clock has not reached `exp`, and it is
 * for this server; otherwise why not. Nothing in a refusal repeats the token.
 */
export function checkTicket(
  token: string,
  { secret, server, now }: CheckTicketParams,
): TicketCheck {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts.every((part) => BASE64URL.test(part))) {
    return { ok: false, why: 'malformed' };
  }
  const [head, body, sent] = parts;
  if (!header.safeParse(decodeJson(head)).success) {
    return { ok: false, why: 'malformed' };
  }
  const expected = signature(`${head}.${body}`, secret);
  const given = Buffer.from(sent, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { ok: false, why: 'signature' };
  }
  const read = claims.safeParse(decodeJson(body));
  if (!read.success) {
    return { ok: false, why: 'malformed' };
  }
  if (now / 1000 >= read.data.exp) {
    return { ok: false, why: 'expired' };
  }
  if (read.data.aud !== server) {
    return { ok: false, why: 'another_server' };
  }

  return { ok: true, claims: read.data };
}

/**
 * A ticket for `ticketClaims`, signed with `secret`, as the API makes one: for the tests and the
 * scripted client, which play without the API. The server never signs one.
 */
export function signTicket(ticketClaims: TicketClaims, secret: string): string {
  const signed = `${base64url(JSON.stringify(HEADER))}.${base64url(JSON.stringify(ticketClaims))}`;

  return `${signed}.${signature(signed, secret).toString('base64url')}`;
}

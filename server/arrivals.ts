/**
 * How a connection's inputs came, pure: when its page sent each one, on the page's own clock (the
 * input's `at`), against when the server read it, on the server's. The two clocks never meet, and
 * their difference means nothing by itself: only differences within one clock are read, so neither
 * has to be right, only to run at the same rate (two machines' clocks drift by about 6 ms a minute).
 *
 * - **The send gap**: the page's time between two inputs. Long when the page stopped sending: a
 *   frame that froze, a hidden tab.
 * - **The arrival gap**: the server's time between the same two. Long when either did.
 * - **Held**: how much longer an input took to arrive than the quickest of the last minute. Long
 *   when the way between held it back: the network, a lost packet TCP sent again.
 *
 * The plan's decision 52 (the API repo's `docs/engineering/two-player-online-multiplayer.md`).
 */

export const ARRIVALS = {
  /** How long one span of the baseline lasts, in ms… */
  span: 10_000,
  /** …and how many spans it keeps: the quickest of the last minute. */
  spans: 6,
} as const;

/** One span of the baseline: when it began, and the least (read − sent) in it. */
interface Span {
  from: number;
  least: number;
}

/** The last input's two times. */
interface Stamp {
  sent: number;
  read: number;
}

export interface Arrivals {
  /** The previous input's times, or `null` before the first. */
  last: Stamp | null;
  /** The baseline's spans, oldest first. */
  spans: readonly Span[];
}

/** A connection with no input yet: each connection starts again, its page's clock may be new. */
export const NO_ARRIVALS: Arrivals = { last: null, spans: [] };

/** One input: when the page sent it (its `at`) and when the server read it, each on its own clock. */
export interface InputTimes {
  sent: number;
  read: number;
}

/** What one input's times say. */
export interface Arrival {
  arrivals: Arrivals;
  /** Ms longer than the quickest of the last minute it took to arrive. */
  held: number;
  /** Ms between the page sending the last input and this one, or `null` for the first. */
  sendGap: number | null;
  /** Ms between the server reading the last input and this one, or `null` for the first. */
  arrivalGap: number | null;
}

interface SpanDelay {
  delay: number;
  read: number;
}

/** The spans with `delay` counted in, at `read`, and those older than a minute let go. */
function withDelay(spans: readonly Span[], { delay, read }: SpanDelay): readonly Span[] {
  const newest = spans.at(-1);
  const counted =
    newest && read < newest.from + ARRIVALS.span
      ? [...spans.slice(0, -1), { from: newest.from, least: Math.min(newest.least, delay) }]
      : [...spans, { from: read, least: delay }];

  return counted.filter(({ from }) => from > read - ARRIVALS.span * ARRIVALS.spans);
}

/** An input arrived: what its times say, and the arrivals with it counted. */
export function inputArrived(arrivals: Arrivals, { sent, read }: InputTimes): Arrival {
  const delay = read - sent;
  const spans = withDelay(arrivals.spans, { delay, read });
  const least = Math.min(...spans.map((span) => span.least));
  const { last } = arrivals;

  return {
    arrivals: { last: { sent, read }, spans },
    held: Math.max(0, delay - least),
    sendGap: last === null ? null : Math.max(0, sent - last.sent),
    arrivalGap: last === null ? null : Math.max(0, read - last.read),
  };
}

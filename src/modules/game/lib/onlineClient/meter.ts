/**
 * How much came in over the last second: messages and bytes, for the readout that shows what a
 * match costs. Pure: each message is added with when it came.
 */

/** One message: when it came, in ms, and its size. */
export interface Sample {
  at: number;
  bytes: number;
}

/** The messages of the last second, oldest first. */
export interface Meter {
  samples: readonly Sample[];
}

export const EMPTY_METER: Meter = { samples: [] };

/** How long a meter looks back, in ms. */
export const METER_SPAN = 1_000;

/** The samples of `meter` no older than `METER_SPAN` before `at`. */
function recent(meter: Meter, at: number): readonly Sample[] {
  const from = meter.samples.findIndex((sample) => sample.at > at - METER_SPAN);

  return from < 0 ? [] : from === 0 ? meter.samples : meter.samples.slice(from);
}

/** `meter` with `sample` in it, and without what is older than a second before it. */
export function metered(meter: Meter, sample: Sample): Meter {
  return { samples: [...recent(meter, sample.at), sample] };
}

/** Messages and bytes in the second before `at`. */
export interface Rate {
  count: number;
  bytes: number;
}

export function rateAt(meter: Meter, at: number): Rate {
  const samples = recent(meter, at);

  return { count: samples.length, bytes: samples.reduce((sum, { bytes }) => sum + bytes, 0) };
}

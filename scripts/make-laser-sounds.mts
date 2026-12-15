// Makes the laser's sounds (src/modules/game/assets/sounds/laser-*.wav), the clank of the
// pieces it cuts landing (piece-clank.wav), and a weapon's reload and dry click (weapon-*.wav,
// stand-ins until there are recordings), out of nothing but arithmetic: sine waves and seeded
// noise. No recording and no sample of anyone else's work goes into them, so there is nothing to
// license. Run it again after changing a number:
//
//   node scripts/make-laser-sounds.mts
//
// The same numbers always give the same files, byte for byte.
//
// The idea is the classic recipe for the hum of an energy blade: a motor's drone (a low, steady
// tone rich in harmonics), a second one a shade sharp so the two drift in and out of step, and a
// thin electric buzz on top. The rise in pitch when the beam is swung is not in the files: the
// game plays the hum faster as the beam swings (`hum` in src/modules/game/lib/sound.ts). Where
// the beam lands it sizzles, a second loop (`sizzle` there): hiss with pops through it, like
// metal spitting. A piece landing clanks: a knock, then a few tones of a plate ringing that are
// no multiples of one another, which is what makes metal sound like metal. A weapon's mechanism
// is the same metal, small: clicks of filtered noise, a short slide, and a few high tones ringing
// for a moment.

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RATE = 44100;
const OUT = fileURLToPath(new URL('../src/modules/game/assets/sounds/', import.meta.url));
/** Every file peaks here, like the other recordings, so the volumes in `content/sounds.json` mean the same. */
const PEAK_DB = -1;
const TAU = Math.PI * 2;

/** Something that changes over a sound: its value `t` seconds in. */
type Curve = (t: number) => number;
/** A number in [0, 1), the next each time. */
type Random = () => number;
/** One of the cookbook's filters. */
type FilterKind = 'bandpass' | 'highpass' | 'lowpass';

/** The pitch of the hum, in Hz, and of the buzz an octave under it. */
const HUM_PITCH = 92;
const BUZZ_PITCH = HUM_PITCH / 2;
/**
 * Above this (Hz) the drone's harmonics fall away. High enough that most of the sound is where
 * small speakers can still play it: a laptop gives almost nothing under 200 Hz.
 */
const DULL = 1100;
/** How loud each harmonic of the buzz is, against the drone's second harmonic at about 0.6. */
const BUZZ = 0.09;

/**
 * How loud the drone's `k`th harmonic is, at `frequency` Hz. A sawtooth, more or less, with its
 * lowest tone held back: left alone that one tone is most of the sound, and all of it bass. The
 * ear still hears the pitch from the harmonics above it.
 */
function droneLevel(k: number, frequency: number): number {
  return (k === 1 ? 0.6 : 1 / k ** 0.8) * below(frequency, DULL);
}

/** A random number generator that gives the same numbers every run (mulberry32). */
function seeded(seed: number): Random {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;

    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** How much of a tone at `frequency` a gentle low-pass at `cutoff` lets through. */
function below(frequency: number, cutoff: number): number {
  return 1 / Math.sqrt(1 + (frequency / cutoff) ** 4);
}

/** The same for a high-pass. */
function above(frequency: number, cutoff: number): number {
  return 1 - below(frequency, cutoff);
}

/**
 * A two-pole filter (the "cookbook" biquad). `kind` is 'bandpass', 'highpass' or 'lowpass'. Its
 * frequency can change from sample to sample, which is how the bursts of noise sweep.
 */
function createFilter(kind: FilterKind, q: number): (input: number, frequency: number) => number {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;

  return (input, frequency) => {
    const w = (TAU * Math.min(frequency, RATE * 0.45)) / RATE;
    const alpha = Math.sin(w) / (2 * q);
    const cos = Math.cos(w);
    const a0 = 1 + alpha;
    const coefficients: Record<FilterKind, [number, number, number]> = {
      bandpass: [alpha, 0, -alpha],
      highpass: [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2],
      lowpass: [(1 - cos) / 2, 1 - cos, (1 - cos) / 2],
    };
    const [b0, b1, b2] = coefficients[kind];
    const output = (b0 * input + b1 * x1 + b2 * x2 - -2 * cos * y1 - (1 - alpha) * y2) / a0;
    x2 = x1;
    x1 = input;
    y2 = y1;
    y1 = output;

    return output;
  };
}

/** The partials of the steady hum: each a frequency (Hz), a level and a starting phase. */
/** One sine in a sound: Hz, how loud, and where in its cycle it starts. */
interface Sine {
  frequency: number;
  level: number;
  phase: number;
}

function humPartials(): Sine[] {
  const partials: Sine[] = [];

  // The drone: a sawtooth, dulled. And a second one a shade sharp, without its lowest tone: its
  // harmonics beat against the first's, faster the higher they are, which is the churning on top
  // of a bottom that stays put.
  for (const [pitch, level, lowest] of [
    [HUM_PITCH, 1, 1],
    [HUM_PITCH + 1.5, 0.5, 2],
  ] as const) {
    for (let k = lowest; pitch * k < 5000; k++) {
      partials.push({ frequency: pitch * k, level: level * droneLevel(k, pitch * k), phase: 0 });
    }
  }

  // Weight underneath.
  partials.push({ frequency: BUZZ_PITCH, level: 0.45, phase: 0 });

  // The electric edge: a train of thin pulses an octave down (every harmonic in step, which is
  // what makes it rasp), with its low end taken out so it sits on top of the drone.
  for (let k = 1; BUZZ_PITCH * k < 6000; k++) {
    const frequency = BUZZ_PITCH * k;
    partials.push({
      frequency,
      level: BUZZ * above(frequency, 500) * below(frequency, 2600),
      phase: Math.PI / 2,
    });
  }

  return partials;
}

/**
 * The hum, as a loop. Every frequency in it fits a whole number of times into its length, so
 * the end runs into the start with no seam.
 */
function hum(): Float64Array {
  const seconds = 2;
  const samples = new Float64Array(seconds * RATE);
  const partials = humPartials();

  for (let i = 0; i < samples.length; i++) {
    const t = i / RATE;
    let value = 0;

    for (const { frequency, level, phase } of partials) {
      value += level * Math.sin(TAU * frequency * t + phase);
    }

    // It throbs a little, fast and slow.
    samples[i] = value * (1 + 0.1 * Math.sin(TAU * 7 * t) + 0.05 * Math.sin(TAU * t + 1));
  }

  // A breath of hiss. The noise goes through its filter twice round, and the second lap is
  // kept: by then the filter has forgotten where it started, so the loop still closes.
  const random = seeded(92);
  const noise = Float64Array.from(samples, () => random() * 2 - 1);
  const hiss = createFilter('bandpass', 0.8);
  for (let lap = 0; lap < 2; lap++) {
    for (let i = 0; i < samples.length; i++) {
      const air = hiss(noise[i], 3200) * 0.05;

      if (lap === 1) {
        samples[i] += air;
      }
    }
  }

  return samples;
}

/**
 * The hum while its pitch moves: the drone and the buzz, with `pitch(t)` as a multiple of their
 * usual pitch. Used for switching on (it climbs) and off (it falls).
 */
function glide(samples: Float64Array, pitch: Curve, level: Curve): void {
  let phase = 0;

  for (let i = 0; i < samples.length; i++) {
    const t = i / RATE;
    const bend = pitch(t);
    phase += (TAU * HUM_PITCH * bend) / RATE;
    let value = 0;

    for (let k = 1; k <= 36; k++) {
      value += Math.sin(k * phase) * droneLevel(k, HUM_PITCH * k * bend);
    }
    for (let k = 8; k <= 60; k++) {
      const frequency = BUZZ_PITCH * k * bend;
      value += BUZZ * Math.cos((k * phase) / 2) * above(frequency, 500) * below(frequency, 2600);
    }

    samples[i] += value * level(t);
  }
}

interface WhooshParams {
  from: number;
  to: number;
  slide: number;
  level: Curve;
}

/** A burst of noise through a band that slides from `from` Hz to `to` Hz. */
function whoosh(
  samples: Float64Array,
  random: Random,
  { from, to, slide, level }: WhooshParams,
): void {
  const band = createFilter('bandpass', 1.3);

  for (let i = 0; i < samples.length; i++) {
    const t = i / RATE;
    const frequency = to + (from - to) * Math.exp(-t / slide);
    samples[i] += band(random() * 2 - 1, frequency) * level(t);
  }
}

/** 1 until `from` seconds, then smoothly down to 0 at `to`: no click at the end of a sound. */
function fadeOut(t: number, from: number, to: number): number {
  if (t <= from) {
    return 1;
  }

  return t >= to ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * (t - from)) / (to - from));
}

/** Switching on: a hiss that drops as the tone climbs, overshoots and settles into the hum. */
function ignition(): Float64Array {
  const seconds = 0.7;
  const samples = new Float64Array(Math.round(seconds * RATE));

  glide(
    samples,
    (t) => 1 + 0.25 * Math.exp(-t / 0.12) - 0.95 * Math.exp(-t / 0.04),
    // Up at once, loud, then down to the level of the hum, which takes over as this fades.
    (t) =>
      (1 - Math.exp(-t / 0.008)) * (0.55 + 0.45 * Math.exp(-t / 0.18)) * fadeOut(t, 0.4, seconds),
  );
  whoosh(samples, seeded(1), {
    from: 5200,
    to: 900,
    slide: 0.11,
    level: (t) => 4.5 * (1 - Math.exp(-t / 0.003)) * Math.exp(-t / 0.13),
  });

  return samples;
}

/** Switching off: the tone falls away, with a last breath of noise. */
function powerDown(): Float64Array {
  const seconds = 0.5;
  const samples = new Float64Array(Math.round(seconds * RATE));

  glide(
    samples,
    (t) => 0.45 + 0.55 * Math.exp(-t / 0.2),
    (t) => (1 - Math.exp(-t / 0.004)) * Math.exp(-t / 0.2) * fadeOut(t, 0.3, seconds),
  );
  whoosh(samples, seeded(2), {
    from: 2600,
    to: 300,
    slide: 0.12,
    level: (t) => 1.6 * (1 - Math.exp(-t / 0.004)) * Math.exp(-t / 0.12),
  });

  return samples;
}

/** Cutting through: a snap of the arc, then sparks. */
function cut(): Float64Array {
  const seconds = 0.42;
  const samples = new Float64Array(Math.round(seconds * RATE));
  const random = seeded(3);
  const sharp = createFilter('highpass', 0.7);
  const soft = createFilter('lowpass', 0.7);
  let spark = 0;
  let thump = 0;
  let arc = 0;

  for (let i = 0; i < samples.length; i++) {
    const t = i / RATE;

    // Sparks: sudden crackles, many at first and fewer as it dies away, each gone in an instant.
    if (random() < (40 + 260 * Math.exp(-t / 0.09)) / RATE) {
      spark = Math.max(spark, 0.4 + 0.6 * random());
    }
    spark *= Math.exp(-1 / (0.003 * RATE));
    const crackle =
      soft(sharp(random() * 2 - 1, 1800), 6500) * (spark + 0.12) * Math.exp(-t / 0.13);

    // The arc: the hum well above its usual pitch, chopped harshly, for the first instant only.
    arc += (TAU * HUM_PITCH * 3) / RATE;
    let buzz = 0;
    for (let k = 1; k <= 24; k += 2) {
      buzz += Math.sin(k * arc) / k;
    }
    const chopped = buzz * (Math.sin(TAU * 61 * t) > 0 ? 1 : 0.25) * Math.exp(-t / 0.055);

    // And something giving way underneath.
    thump += (TAU * (60 + 100 * Math.exp(-t / 0.03))) / RATE;
    const knock = Math.sin(thump) * Math.exp(-t / 0.045);

    samples[i] =
      (crackle * 1.6 + chopped * 0.8 + knock * 0.45) *
      (1 - Math.exp(-t / 0.001)) *
      fadeOut(t, 0.3, seconds);
  }

  return samples;
}

/**
 * The beam where it lands, as a loop: a fizz high up, and pops through it like metal spitting.
 * The noise and the pops are the same on both laps round, and only the second is kept: by then
 * the filters and the last pops' tails are as they will be at the loop's end, so it closes.
 */
function sizzle(): Float64Array {
  const seconds = 1.6;
  const length = Math.round(seconds * RATE);
  const samples = new Float64Array(length);
  const random = seeded(4);
  const noise = Float64Array.from(samples, () => random() * 2 - 1);
  const grit = Float64Array.from(samples, () => random() * 2 - 1);
  /** Where each pop starts (a sample), and how hard it is. */
  const pops: [number, number][] = [];
  for (let i = 0; i < length; i++) {
    if (random() < 70 / RATE) {
      pops.push([i, 0.3 + 0.7 * random()]);
    }
  }
  const fizz = createFilter('bandpass', 0.6);
  const sharp = createFilter('highpass', 0.7);
  const dies = Math.exp(-1 / (0.004 * RATE));
  let pop = 0;

  for (let lap = 0; lap < 2; lap++) {
    let next = 0;

    for (let i = 0; i < length; i++) {
      const t = i / RATE;
      for (; next < pops.length && pops[next][0] === i; next++) {
        pop = Math.max(pop, pops[next][1]);
      }
      pop *= dies;
      // It seethes a little: slow swells that fit the loop a whole number of times.
      const seethe =
        1 + 0.25 * Math.sin((TAU * 3 * t) / seconds) * Math.sin((TAU * 7 * t) / seconds);
      const bed = fizz(noise[i], 4300) * 0.5 * seethe;
      const crackle = sharp(grit[i], 2200) * pop * 1.5;

      if (lap === 1) {
        samples[i] = bed + crackle;
      }
    }
  }

  return samples;
}

/**
 * A piece landing: a hard knock, then a heavy plate ringing (tones that are no multiples of one
 * another, two of them a shade apart so they beat, the higher dying first), over a thud.
 */
function clank(): Float64Array {
  const seconds = 0.7;
  const samples = new Float64Array(Math.round(seconds * RATE));
  const random = seeded(5);
  const knock = createFilter('lowpass', 0.7);
  /** Each tone of the plate: Hz, how loud, and the seconds it takes to die to a third. */
  const modes: [number, number, number][] = [
    [212, 0.5, 0.22],
    [531, 0.8, 0.2],
    [538, 0.4, 0.2],
    [873, 0.55, 0.14],
    [1347, 0.4, 0.1],
    [1912, 0.3, 0.07],
    [2683, 0.2, 0.05],
  ];

  for (let i = 0; i < samples.length; i++) {
    const t = i / RATE;
    let ring = 0;
    for (const [frequency, level, decay] of modes) {
      ring += level * Math.sin(TAU * frequency * t) * Math.exp(-t / decay);
    }
    const hit = knock(random() * 2 - 1, 3000) * Math.exp(-t / 0.008);
    const thud = Math.sin(TAU * 70 * t) * Math.exp(-t / 0.05);

    samples[i] =
      (ring * 0.6 + hit * 2.2 + thud * 0.7) *
      (1 - Math.exp(-t / 0.0005)) *
      fadeOut(t, 0.5, seconds);
  }

  return samples;
}

/** A click of metal at `at` seconds, `level` loud: a snap of noise, ringing a moment at `tones` Hz. */
interface Click {
  at: number;
  level: number;
  tones: number[];
}

/** Clicks of a mechanism, one after another, each a snap of high noise and a brief ring. */
function clicks(seconds: number, made: Click[], seed: number): Float64Array {
  const samples = new Float64Array(Math.round(seconds * RATE));
  const random = seeded(seed);

  for (const { at, level, tones } of made) {
    const snap = createFilter('highpass', 0.8);
    const start = Math.round(at * RATE);
    for (let i = start; i < samples.length; i++) {
      const t = (i - start) / RATE;
      let ring = 0;
      for (const [index, frequency] of tones.entries()) {
        ring += Math.sin(TAU * frequency * t) * Math.exp(-t / (0.03 / (index + 1)));
      }
      samples[i] +=
        level * (snap(random() * 2 - 1, 2500) * Math.exp(-t / 0.002) * 1.6 + ring * 0.35);
    }
  }

  return samples.map((value, i) => value * fadeOut(i / RATE, seconds - 0.05, seconds));
}

/**
 * A reload beginning: a catch let go, the breech swinging open with a short slide of metal, and
 * the empty cases knocking out.
 */
function reloadOpen(): Float64Array {
  const seconds = 0.5;
  const samples = clicks(
    seconds,
    [
      { at: 0, level: 1, tones: [2210, 3470] },
      { at: 0.2, level: 0.55, tones: [1630, 2890] },
      { at: 0.27, level: 0.45, tones: [1770] },
    ],
    11,
  );
  const slide = createFilter('bandpass', 4);
  const random = seeded(12);
  for (let i = 0; i < samples.length; i++) {
    const t = i / RATE;
    const on = t > 0.03 && t < 0.18 ? Math.sin((Math.PI * (t - 0.03)) / 0.15) : 0;
    samples[i] += slide(random() * 2 - 1, 1800 + 9000 * t) * on * 0.9;
  }

  return samples;
}

/** A reload done: the breech swung shut and latched, a heavy clack and a click on it. */
function reloadShut(): Float64Array {
  const seconds = 0.35;
  const samples = clicks(
    seconds,
    [
      { at: 0, level: 1, tones: [1450, 2380, 3920] },
      { at: 0.07, level: 0.8, tones: [2610, 4150] },
    ],
    13,
  );
  for (let i = 0; i < samples.length; i++) {
    const t = i / RATE;
    samples[i] += Math.sin(TAU * 110 * t) * Math.exp(-t / 0.04) * 0.5;
  }

  return samples;
}

/** The trigger on an empty weapon: one small, dry click and nothing after it. */
function dryFire(): Float64Array {
  return clicks(0.15, [{ at: 0, level: 1, tones: [3150, 5200] }], 14);
}

/** Bring the loudest moment to `PEAK_DB`. */
function levelled(samples: Float64Array): Float64Array {
  let peak = 0;

  for (const value of samples) {
    peak = Math.max(peak, Math.abs(value));
  }

  const gain = 10 ** (PEAK_DB / 20) / peak;

  return samples.map((value) => value * gain);
}

/** Mono, 16-bit, like the other recordings: every browser decodes it, with no encoder delay. */
function wav(samples: Float64Array): Buffer {
  const data = Buffer.alloc(44 + samples.length * 2);
  data.write('RIFF', 0);
  data.writeUInt32LE(36 + samples.length * 2, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(RATE, 24);
  data.writeUInt32LE(RATE * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((value, index) => {
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value)) * 32767), 44 + index * 2);
  });

  return data;
}

mkdirSync(OUT, { recursive: true });

const SOUNDS: [string, () => Float64Array][] = [
  ['laser-hum', hum],
  ['laser-on', ignition],
  ['laser-off', powerDown],
  ['laser-cut', cut],
  ['laser-sizzle', sizzle],
  ['piece-clank', clank],
  ['weapon-reload', reloadOpen],
  ['weapon-reloaded', reloadShut],
  ['weapon-dry-fire', dryFire],
];

for (const [name, make] of SOUNDS) {
  const samples = levelled(make());
  writeFileSync(`${OUT}${name}.wav`, wav(samples));
  console.log(`${name}.wav  ${(samples.length / RATE).toFixed(2)} s`);
}

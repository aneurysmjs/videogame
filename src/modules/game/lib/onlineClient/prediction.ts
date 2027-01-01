import { STEP } from '@/modules/game/lib/clock';
import type { Vec3 } from '@/modules/game/lib/level';
import { INTERPOLATION } from '@/modules/game/lib/online/interpolation';
import type { PlayerInput, SentExplosion, StateMessage } from '@/modules/game/lib/online/protocol';
import { type PredictionSetup, sentHers, stepHers } from '@/modules/game/lib/onlineClient/herPart';
import {
  shotsLeft,
  shotsSetRight,
  type StepShots,
} from '@/modules/game/lib/onlineClient/shotsLeft';
import type { PlayerState } from '@/modules/game/lib/physics';
import type { MatchEvent } from '@/modules/game/lib/step/matchEvents';
import type { HerThings } from '@/modules/game/lib/step/parts/her';
import type { FiredBackblast } from '@/modules/game/lib/step/parts/scene';
import { isAlive } from '@/modules/game/lib/vitals';

/**
 * Her own character in an online match, predicted: stepped at once by each input the page
 * sends, her movement and her weapon, with the very step the server will take, and set right by each
 * state the server sends back. Pure,
 * and the site's alone (decision 24): the server never imports it, so no version covers it.
 *
 * - **Each input steps her at once** (`predictInput`): her whole part of the match's step
 *   (`stepHers`, `herPart.ts`), her controls, her movement, her weapon and her beam, on the input as
 *   the server reads it, so both sides start from the same digits. What only the server knows is as
 *   the newest state has it: whether she is up, her drones, and where her rockets and grenades are.
 * - **Each state is the server's answer** (`takeState`). It used every input up to its `ack`:
 *   those are dropped, and the rest are stepped again on top of the state. What that moves her by
 *   is a correction.
 * - **A correction is drawn away, not jumped** (`fadeGap`): the drawn position keeps a gap that
 *   fades, 95% of it in a tenth of a second. A small one, up to `small` (three steps), goes into
 *   a gap of its own that fades over 0.3 s, so a late input's step of 10 cm shows less; that gap
 *   holds `small` at most, and the rest goes into the first. Under `tolerance` it is the last
 *   digits, and taken silently; past `snapDistance` she is moved at once.
 * - **Three kinds are counted apart.** What the match did to her and she does not predict (a blast
 *   of her own threw her, she went down, she came back) is the match's. Of the rest, if `ack` went on exactly as the tick did, the server used
 *   each input once, in order, and a correction means the rules disagree: the client's step is
 *   not the server's, or its walls are not. Otherwise an input came late (the network held it, or
 *   the page's frame came late). The server waits for a late input, so her path stays the one
 *   predicted; only a wait past two seconds, after which she stands still, or an input dropped
 *   from a full queue, moves her, and prediction cannot foresee those. An answer more than
 *   `PREDICTION.ahead` inputs late is the network's too, however the server used them: she was
 *   predicted without the newest, and each state lets one more in, moving her by its step.
 *
 * - **Her shots set right are counted the same way** (`weapon`), by the same three kinds: those the
 *   page had leave and the server did not fire, or the other way round, and those that left more
 *   than 0.1° from where they were shown to. One that left an input sooner or later is not counted.
 *   Her blasts only move her, so they are the match's for a shot that left another way, and not for
 *   one that never left.
 *
 * The plan's decisions 37 to 42 and 49 (the API repo's
 * `docs/engineering/two-player-online-multiplayer.md`) set these rules and numbers.
 */
export const PREDICTION = {
  /** A disagreement this small, in metres, is the last digits: taken silently. 0.1 mm. */
  tolerance: 1e-4,
  /** A correction longer than this, in metres, is drawn at once: as the other player's is. */
  snapDistance: INTERPOLATION.snapDistance,
  /** Seconds for the gap to fall to a third (1/e): 95% of it is gone in 0.1 s. */
  fadeTime: 0.1 / 3,
  /** A correction this long or shorter, in metres, is drawn away slowly: three steps at a run. */
  small: 0.3,
  /** Seconds for a small correction's gap to fall to a third: 95% of it is gone in 0.3 s. */
  smallFadeTime: 0.3 / 3,
  /** The most inputs predicted past the server's answer: 1 s at 60. Past it she and her weapon stand. */
  ahead: 60,
} as const;

/**
 * Why a correction came: the rules disagreed, or an input was late, or dropped, or the match did to
 * her what her page does not predict.
 */
export type CorrectionKind = 'rules' | 'network' | 'match';

/** The corrections of one kind: how many, and the largest, in metres. */
export interface CorrectionCount {
  count: number;
  largest: number;
}

export interface Corrections {
  rules: CorrectionCount;
  network: CorrectionCount;
  match: CorrectionCount;
}

/** Her shots that states set right, by why: how many. */
export type ShotsCorrected = Record<CorrectionKind, number>;

/** One correction, as a state made it. */
export interface Correction {
  kind: CorrectionKind;
  /** How far it moved her, in metres. */
  size: number;
  /** Whether it was too far to draw away: she is moved at once, and the camera cut. */
  snapped: boolean;
  /** Where she was predicted before it: for the page's report, to find what she ran into. */
  position: Vec3;
  /** The inputs sent that the state had not used yet, stepped again on top of it. */
  pending: number;
}

/** What the newest state said of her seat: where its answer is in the server's count. */
interface Answer {
  tick: number;
  /** The `seq` of the last input the server had used, or `null` before the first. */
  ack: number | null;
}

export interface Prediction {
  /** The newest state taken, or `null` before the first. */
  answer: Answer | null;
  /** All of hers as that state had it, or `null` before the first. */
  answered: HerThings | null;
  /** Inputs sent that the newest state had not used yet, oldest first. */
  pending: readonly PlayerInput[];
  /** The shots each of `pending` made leave, for those stepped: the first `PREDICTION.ahead`. */
  shots: readonly StepShots[];
  /** Her after the newest input: the server's answer, with `pending` stepped on top. */
  hers: HerThings | null;
  /** Her a step before `hers`: she is drawn between the two, as single-player draws. */
  before: HerThings | null;
  /** How far the drawn position is from where she is predicted: what a correction left, fading. */
  gap: Vec3;
  /** What small corrections left, fading more slowly; drawn on top of `gap`. */
  smallGap: Vec3;
  corrections: Corrections;
  weapon: ShotsCorrected;
}

const ZERO: Vec3 = { x: 0, y: 0, z: 0 };

const NONE: CorrectionCount = { count: 0, largest: 0 };

export const START_PREDICTION: Prediction = {
  answer: null,
  answered: null,
  pending: [],
  shots: [],
  hers: null,
  before: null,
  gap: ZERO,
  smallGap: ZERO,
  corrections: { rules: NONE, network: NONE, match: NONE },
  weapon: { rules: 0, network: 0, match: 0 },
};

/**
 * Prediction again from nothing, as each `welcome` needs (a new socket counts its inputs from 1
 * again), keeping the corrections counted so far in the match.
 */
export function restartPrediction({ corrections, weapon }: Prediction): Prediction {
  return { ...START_PREDICTION, corrections, weapon };
}

export interface PredictInputParams {
  /** The input as sent: as the server reads it. */
  input: PlayerInput;
  setup: PredictionSetup;
}

export interface InputPredicted {
  prediction: Prediction;
  /** Whether she was stepped by it. */
  stepped: boolean;
  /** What the input caused, in order, as the server will tell it a round trip later. */
  events: readonly MatchEvent[];
  /** The backblasts of the rockets she fired with it. */
  backblasts: readonly FiredBackblast[];
}

const NOT_STEPPED = { stepped: false, events: [], backblasts: [] } as const;

/**
 * `prediction` with `input` sent: she takes its step at once. Before the first state she has no
 * place yet, and past `PREDICTION.ahead` inputs unanswered she stands where she is; either way
 * the input is kept, for when a state comes.
 */
export function predictInput(
  prediction: Prediction,
  { input, setup }: PredictInputParams,
): InputPredicted {
  const pending = [...prediction.pending, input];
  const { hers } = prediction;
  if (hers === null || prediction.pending.length >= PREDICTION.ahead) {
    return { prediction: { ...prediction, pending, before: hers }, ...NOT_STEPPED };
  }
  const stepped = stepHers(hers, input, setup);
  const shots = { seq: input.seq, shots: shotsLeft(hers, stepped.hers) };

  return {
    prediction: {
      ...prediction,
      pending,
      shots: [...prediction.shots, shots],
      before: hers,
      hers: stepped.hers,
    },
    stepped: true,
    events: stepped.events,
    backblasts: stepped.backblasts,
  };
}

type Replayed = Record<'hers' | 'before', HerThings> & Pick<Prediction, 'shots'>;

interface ReplayParams {
  inputs: readonly PlayerInput[];
  setup: PredictionSetup;
}

/** `answered` stepped by each of `inputs` in turn, and her a step before the end. */
function replay(answered: HerThings, { inputs, setup }: ReplayParams): Replayed {
  const shots: StepShots[] = [];
  let before = answered;
  let hers = answered;
  for (const input of inputs) {
    before = hers;
    ({ hers } = stepHers(hers, input, setup));
    shots.push({ seq: input.seq, shots: shotsLeft(before, hers) });
  }

  return { hers, before, shots };
}

function length(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

/** Metres past a blast's edge that still count as in it: her body, and the step she moved in it. */
const BLAST_MARGIN = 2;

interface ThrownParams {
  blasts: readonly Pick<SentExplosion, 'at' | 'radius' | 'age'>[];
  /** Where the state has her. */
  position: Vec3;
  /** Ticks since the state before it that was taken. */
  ticks: number;
}

/** Whether a blast that went off in the last `ticks` may have thrown her. */
function wasThrown({ blasts, position, ticks }: ThrownParams): boolean {
  return blasts.some(
    ({ at, radius, age }) =>
      age < (ticks - 0.5) * STEP &&
      Math.hypot(at.x - position.x, at.y - position.y, at.z - position.z) <= radius + BLAST_MARGIN,
  );
}

/** Why the server's answer moved on from `from` to `to`: the kind of any correction it makes. */
function kindOf(from: Answer | null, to: Answer): CorrectionKind {
  const inStep =
    from !== null &&
    from.ack !== null &&
    to.ack !== null &&
    to.ack - from.ack === to.tick - from.tick;

  return inStep ? 'rules' : 'network';
}

function plus(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function scaled(v: Vec3, by: number): Vec3 {
  return { x: v.x * by, y: v.y * by, z: v.z * by };
}

interface Gaps {
  gap: Vec3;
  smallGap: Vec3;
}

/**
 * `gaps` with a correction's `shift` added: into the small gap when it is small, past which that
 * gap holds `PREDICTION.small` and passes the rest on; into the other when it is not.
 */
function withShift({ gap, smallGap }: Gaps, shift: Vec3): Gaps {
  if (length(shift) > PREDICTION.small) {
    return { gap: plus(gap, shift), smallGap };
  }
  const small = plus(smallGap, shift);
  const size = length(small);
  if (size <= PREDICTION.small) {
    return { gap, smallGap: small };
  }
  const kept = scaled(small, PREDICTION.small / size);

  return { gap: plus(gap, plus(small, scaled(kept, -1))), smallGap: kept };
}

function counted(corrections: Corrections, { kind, size }: Correction): Corrections {
  const was = corrections[kind];

  return { ...corrections, [kind]: { count: was.count + 1, largest: Math.max(was.largest, size) } };
}

/** Whether the server started her again (a number of hers broke): her shots are counted from 1. */
function isRestarted(was: HerThings, now: HerThings): boolean {
  return (
    now.rockets.nextId < was.rockets.nextId ||
    now.grenades.nextId < was.grenades.nextId ||
    now.planted.nextId < was.planted.nextId ||
    Object.entries(now.her.shots).some(
      ([weapon, { nextId }]) => nextId < (was.her.shots[weapon]?.nextId ?? 1),
    )
  );
}

/** What of a state her prediction reads: her seat, what is hers in the world, and the blasts. */
export type AnsweringState = Pick<
  StateMessage,
  'tick' | 'seats' | 'rockets' | 'grenades' | 'planted' | 'explosions'
>;

export interface TakeStateParams {
  state: AnsweringState;
  setup: PredictionSetup;
}

export interface StateTaken {
  prediction: Prediction;
  /** What the state set right, or `null`: the first state, nothing predicted, or the last digits. */
  correction: Correction | null;
}

/**
 * `prediction` with a state taken: the inputs it used dropped, and the rest stepped again on top
 * of what it says of her. A state no newer than the last one taken, or without her, changes nothing.
 * Only a change to what was predicted is a correction: before the first state, and while no input
 * waits for an answer, she is whatever the server says.
 */
export function takeState(prediction: Prediction, { state, setup }: TakeStateParams): StateTaken {
  const { answer } = prediction;
  const { tick, explosions } = state;
  const seat = state.seats[setup.seat];
  if (!seat || (answer !== null && tick <= answer.tick)) {
    return { prediction, correction: null };
  }
  const { ack } = seat;
  const answered = sentHers(seat, state, setup);
  const pending =
    ack === null ? prediction.pending : prediction.pending.filter((input) => input.seq > ack);
  const replayed = replay(answered, { inputs: pending.slice(0, PREDICTION.ahead), setup });
  const next: Prediction = {
    ...prediction,
    ...replayed,
    answer: { tick, ack },
    answered,
    pending,
  };
  if (
    answer === null ||
    prediction.hers === null ||
    prediction.answered === null ||
    prediction.pending.length === 0
  ) {
    return { prediction: next, correction: null };
  }

  const { position } = prediction.hers.her.player;
  const now = replayed.hers.her.player.position;
  const shift = { x: position.x - now.x, y: position.y - now.y, z: position.z - now.z };
  // Past `PREDICTION.ahead`, the inputs she was predicted by stopped short of the newest: the
  // step this state lets in is one the answer came too late for, not one the rules disagree on.
  const late = prediction.pending.length > PREDICTION.ahead;
  const why = late ? 'network' : kindOf(answer, { tick, ack });
  const roseOrFell = isAlive(seat.vitals) !== isAlive(prediction.answered.her.vitals);
  const moved =
    roseOrFell ||
    wasThrown({
      blasts: explosions.going,
      position: seat.player.position,
      ticks: tick - answer.tick,
    });

  const { missed, astray } = shotsSetRight({
    shown: prediction.shots,
    ack,
    answered: shotsLeft(prediction.answered, answered),
    again: replayed.shots,
  });
  const { weapon } = prediction;
  const again = roseOrFell || isRestarted(prediction.answered, answered);
  const shotsSet =
    missed + astray === 0
      ? weapon
      : withShots(withShots(weapon, again ? 'match' : why, missed), moved ? 'match' : why, astray);

  const size = length(shift);
  if (size <= PREDICTION.tolerance) {
    return { prediction: { ...next, weapon: shotsSet }, correction: null };
  }
  const snapped = size > PREDICTION.snapDistance;
  const correction: Correction = {
    kind: moved ? 'match' : why,
    size,
    snapped,
    position,
    pending: pending.length,
  };
  const gaps = snapped ? { gap: ZERO, smallGap: ZERO } : withShift(prediction, shift);

  return {
    prediction: {
      ...next,
      ...gaps,
      corrections: counted(prediction.corrections, correction),
      weapon: shotsSet,
    },
    correction,
  };
}

function withShots(weapon: ShotsCorrected, kind: CorrectionKind, count: number): ShotsCorrected {
  return { ...weapon, [kind]: weapon[kind] + count };
}

interface FadeParams {
  seconds: number;
  /** Seconds for it to fall to a third. */
  fadeTime: number;
}

/** `gap` `seconds` later, and none once it is under the tolerance. */
function faded(gap: Vec3, { seconds, fadeTime }: FadeParams): Vec3 {
  if (gap === ZERO) {
    return gap;
  }
  const left = scaled(gap, Math.exp(-seconds / fadeTime));

  return length(left) <= PREDICTION.tolerance ? ZERO : left;
}

/** `prediction` `seconds` later: the gaps corrections left, faded. */
export function fadeGap(prediction: Prediction, seconds: number): Prediction {
  const { gap, smallGap } = prediction;
  if (gap === ZERO && smallGap === ZERO) {
    return prediction;
  }

  return {
    ...prediction,
    gap: faded(gap, { seconds, fadeTime: PREDICTION.fadeTime }),
    smallGap: faded(smallGap, { seconds, fadeTime: PREDICTION.smallFadeTime }),
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Her state as drawn, `alpha` of the way from her last step to her newest (as single-player
 * draws, so a screen faster than 60 Hz shows her move smoothly), the gaps added; `null` before
 * the first state.
 */
export function drawnPlayer(prediction: Prediction, alpha: number): PlayerState | null {
  const player = prediction.hers?.her.player;
  if (!player) {
    return null;
  }
  const gap = plus(prediction.gap, prediction.smallGap);
  const from = (prediction.before?.her.player ?? player).position;
  const to = player.position;

  return {
    ...player,
    position: {
      x: lerp(from.x, to.x, alpha) + gap.x,
      y: lerp(from.y, to.y, alpha) + gap.y,
      z: lerp(from.z, to.z, alpha) + gap.z,
    },
  };
}

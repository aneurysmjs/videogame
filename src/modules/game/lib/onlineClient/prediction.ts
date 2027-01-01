import { characterTuningOf } from '@/modules/game/lib/character';
import { STEP } from '@/modules/game/lib/clock';
import { applyControls, headingToward } from '@/modules/game/lib/controls';
import type { Vec3 } from '@/modules/game/lib/level';
import { INTERPOLATION } from '@/modules/game/lib/online/interpolation';
import { gameInputOf } from '@/modules/game/lib/online/playerInput';
import type { PlayerInput, SentExplosion, SentSeat } from '@/modules/game/lib/online/protocol';
import { isSound } from '@/modules/game/lib/online/soundness';
import { createPlayerState, type PlayerState, stepPlayer } from '@/modules/game/lib/physics';
import { type MatchSetup, seatSetupOf } from '@/modules/game/lib/step/matchSetup';
import { crosshairPoint } from '@/modules/game/lib/step/readouts';
import type { GameSetup } from '@/modules/game/lib/step/setup';
import { isAlive } from '@/modules/game/lib/vitals';

/**
 * Her own character in an online match, predicted: moved at once by each input the page sends,
 * with the very step the server will take, and set right by each state the server sends back. Pure,
 * and the site's alone (decision 24): the server never imports it, so no version covers it.
 *
 * - **Each input steps her at once** (`predictInput`), as the match's step will (`steer` and
 *   `stepHer`, `lib/step/parts/her.ts`) when the input reaches the server: her heading, to what
 *   the crosshair is on, then her move against the level's blocks, running or walking, then back
 *   to her spawn if a number broke. The input is the one the server reads, so both sides start
 *   from the same digits. Her weapon is not predicted, nor what it does to her: whether she is up,
 *   and the circle of a salvo she turns to, are as the newest state has them (`Footing`).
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
  /** The most inputs predicted past the server's answer: 1 s at 60. Past it she stands. */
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

/** What her step reads of the match, as the newest state has it: nothing here is predicted. */
export interface Footing {
  /** Whether she is up: down, she neither moves nor turns. */
  alive: boolean;
  /** The circle of a salvo she charges or sends, which she turns to; `null` for none. */
  salvoAt: Vec3 | null;
}

const ON_HER_FEET: Footing = { alive: true, salvoAt: null };

export interface Prediction {
  footing: Footing;
  /** The newest state taken, or `null` before the first. */
  answer: Answer | null;
  /** Inputs sent that the newest state had not used yet, oldest first. */
  pending: readonly PlayerInput[];
  /** Her state after the newest input: the server's answer, with `pending` stepped on top. */
  player: PlayerState | null;
  /** Her state a step before `player`: she is drawn between the two, as single-player draws. */
  before: PlayerState | null;
  /** How far the drawn position is from where she is predicted: what a correction left, fading. */
  gap: Vec3;
  /** What small corrections left, fading more slowly; drawn on top of `gap`. */
  smallGap: Vec3;
  corrections: Corrections;
}

const ZERO: Vec3 = { x: 0, y: 0, z: 0 };

const NONE: CorrectionCount = { count: 0, largest: 0 };

export const START_PREDICTION: Prediction = {
  footing: ON_HER_FEET,
  answer: null,
  pending: [],
  player: null,
  before: null,
  gap: ZERO,
  smallGap: ZERO,
  corrections: { rules: NONE, network: NONE, match: NONE },
};

/**
 * Prediction again from nothing, as each `welcome` needs (a new socket counts its inputs from 1
 * again), keeping the corrections counted so far in the match.
 */
export function restartPrediction(prediction: Prediction): Prediction {
  return { ...START_PREDICTION, corrections: prediction.corrections };
}

/** What she is predicted on: the level, where she comes back, and how fast she runs and walks. */
export interface PredictionSetup extends Pick<GameSetup, 'level'> {
  spawn: Vec3;
  speed: number;
  walkSpeed: number;
}

/** What the player in `seat` of `match` is predicted on. */
export function predictionSetupOf(match: MatchSetup, seat: number): PredictionSetup {
  const { speed, walkSpeed } = characterTuningOf(seatSetupOf(match, seat));

  return { level: match.shared.level, spawn: match.seats[seat].spawn, speed, walkSpeed };
}

export interface PredictStepParams {
  input: PlayerInput;
  setup: PredictionSetup;
  footing?: Footing;
}

/** No one to aim at: online there are no enemies, and no player's shot meets another. */
const NOBODY = { enemies: [] };

/**
 * One step of her, as the match's step moves her for the same input (`lib/step/parts/her.ts`), with
 * the same calls and the same arguments: a test holds the two to the same digits.
 */
export function predictStep(
  player: PlayerState,
  { input: sent, setup, footing: { alive, salvoAt } = ON_HER_FEET }: PredictStepParams,
): PlayerState {
  const { level } = setup;
  const { intent, cameraYaw, aim, run } = gameInputOf(sent);
  const pointedAt = alive ? (salvoAt ?? crosshairPoint({ level }, NOBODY, aim)) : null;
  const controlled = applyControls(
    alive ? intent : { forward: 0, strafe: 0, turn: intent.turn, jump: false },
    {
      aim: { cameraYaw, heading: player.facing },
      pointing: pointedAt && headingToward(player.position, pointedAt),
      dt: STEP,
    },
  );
  const next = stepPlayer(player, {
    input: controlled.move,
    level,
    dt: STEP,
    speed: run ? setup.speed : setup.walkSpeed,
  });

  return isSound(next, level) ? next : createPlayerState(setup.spawn);
}

export interface PredictInputParams {
  /** The input as sent: as the server reads it. */
  input: PlayerInput;
  setup: PredictionSetup;
}

/**
 * `prediction` with `input` sent: she takes its step at once. Before the first state she has no
 * place yet, and past `PREDICTION.ahead` inputs unanswered she stands where she is; either way
 * the input is kept, for when a state comes.
 */
export function predictInput(
  prediction: Prediction,
  { input, setup }: PredictInputParams,
): Prediction {
  const pending = [...prediction.pending, input];
  const { player } = prediction;
  if (player === null || prediction.pending.length >= PREDICTION.ahead) {
    return { ...prediction, pending, before: player };
  }

  return {
    ...prediction,
    pending,
    before: player,
    player: predictStep(player, { input, setup, footing: prediction.footing }),
  };
}

interface Replayed {
  player: PlayerState;
  before: PlayerState;
}

interface ReplayParams {
  inputs: readonly PlayerInput[];
  setup: PredictionSetup;
  footing: Footing;
}

/** `player` stepped by each of `inputs` in turn, and her state a step before the end. */
function replay(player: PlayerState, { inputs, setup, footing }: ReplayParams): Replayed {
  let before = player;
  let now = player;
  for (const input of inputs) {
    before = now;
    now = predictStep(now, { input, setup, footing });
  }

  return { player: now, before };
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

export interface TakeStateParams {
  /** Her seat as the state carries it. */
  seat: Pick<SentSeat, 'ack' | 'player' | 'vitals' | 'salvo'>;
  /** The state's tick. */
  tick: number;
  /** The blasts going off in the state, everyone's. */
  blasts?: ThrownParams['blasts'];
  setup: PredictionSetup;
}

export interface StateTaken {
  prediction: Prediction;
  /** What the state set right, or `null`: the first state, nothing predicted, or the last digits. */
  correction: Correction | null;
}

/**
 * `prediction` with a state taken: the inputs it used dropped, and the rest stepped again on top
 * of where it put her. A state no newer than the last one taken changes nothing. Only a change to
 * where she was predicted is a correction: before the first state, and while no input waits for
 * an answer, she is wherever the server says.
 */
export function takeState(
  prediction: Prediction,
  { seat, tick, blasts = [], setup }: TakeStateParams,
): StateTaken {
  const { answer } = prediction;
  if (answer !== null && tick <= answer.tick) {
    return { prediction, correction: null };
  }
  const { ack } = seat;
  const pending =
    ack === null ? prediction.pending : prediction.pending.filter((input) => input.seq > ack);
  const footing: Footing = {
    alive: isAlive(seat.vitals),
    salvoAt: seat.salvo.phase === 'idle' ? null : seat.salvo.center,
  };
  const replayed = replay(seat.player, {
    inputs: pending.slice(0, PREDICTION.ahead),
    setup,
    footing,
  });
  const next: Prediction = {
    ...prediction,
    footing,
    answer: { tick, ack },
    pending,
    player: replayed.player,
    before: replayed.before,
  };
  const was = prediction.player;
  if (was === null || prediction.pending.length === 0) {
    return { prediction: next, correction: null };
  }
  const shift = {
    x: was.position.x - replayed.player.position.x,
    y: was.position.y - replayed.player.position.y,
    z: was.position.z - replayed.player.position.z,
  };
  const size = length(shift);
  if (size <= PREDICTION.tolerance) {
    return { prediction: next, correction: null };
  }
  const snapped = size > PREDICTION.snapDistance;
  // Past `PREDICTION.ahead`, the inputs she was predicted by stopped short of the newest: the
  // step this state lets in is one the answer came too late for, not one the rules disagree on.
  const late = prediction.pending.length > PREDICTION.ahead;
  const byMatch =
    footing.alive !== prediction.footing.alive ||
    wasThrown({ blasts, position: seat.player.position, ticks: tick - (answer?.tick ?? tick) });
  const correction: Correction = {
    kind: byMatch ? 'match' : late ? 'network' : kindOf(answer, { tick, ack }),
    size,
    snapped,
    position: was.position,
    pending: pending.length,
  };
  const gaps = snapped ? { gap: ZERO, smallGap: ZERO } : withShift(prediction, shift);

  return {
    prediction: { ...next, ...gaps, corrections: counted(prediction.corrections, correction) },
    correction,
  };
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
  const { player } = prediction;
  if (player === null) {
    return null;
  }
  const gap = plus(prediction.gap, prediction.smallGap);
  const from = (prediction.before ?? player).position;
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

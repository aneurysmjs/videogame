import type { components } from '@/modules/game/infra/runs.generated';

/** A run as the API keeps it: what is played, with what, when, and its result once it has one. */
export type Run = components['schemas']['RunResponse'];

/** A player's best of one level and content version: the most enemies down, then the shortest game. */
export type PersonalBest = components['schemas']['PersonalBestResponse'];

/** What a result sent comes to: the run as kept, and the player's best of its level after it. */
export type FinishedRunAnswer = components['schemas']['FinishedRunResponse'];

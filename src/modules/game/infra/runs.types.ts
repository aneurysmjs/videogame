import type { components } from '@/modules/game/infra/runs.generated';

/** A run as the API keeps it: what is played, with what, when, and its result once it has one. */
export type Run = components['schemas']['RunResponse'];

/** A player's best of one level and content version: the most enemies down, then the shortest game. */
export type PersonalBest = components['schemas']['PersonalBestResponse'];

/**
 * What a result sent comes to: the run as kept, the player's best of its level after it, and that
 * best's place on the board.
 */
export type FinishedRunAnswer = components['schemas']['FinishedRunResponse'];

/** Where a player's best is on its board: its rank, of how many players have a best there. */
export type BoardPlace = components['schemas']['BoardPlaceResponse'];

/**
 * A level's board, with one version of the content: its top players by their bests, and the
 * caller's own row, in the top or below it (`you`).
 */
export type Leaderboard = components['schemas']['LeaderboardResponse'];

/** One row of a board: a rank, the player's handle (`null`: anonymous), and what their best came to. */
export type LeaderboardEntry = components['schemas']['LeaderboardEntryResponse'];

/**
 * Who plays a match, by seat, seat 0 first. A player's id, as a target and as a shooter (a shot's
 * or a blast's `by`, a damage's `to`, a mover's `id`), comes from her seat: -1 for seat 0, -2 for
 * seat 1, and on. Enemies keep their own ids, from 0, so an id's sign says whose it is.
 *
 * A single-player game is a match of one, and its player keeps -1, the id she has always had.
 */

/** The id of the player in `seat`, as a target and as a shooter. */
export function playerId(seat: number): number {
  return -1 - seat;
}

/** Whether `id` is a player's, of any seat, rather than an enemy's. */
export function isPlayer(id: number): boolean {
  return id < 0;
}

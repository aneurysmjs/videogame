/**
 * The game server's log: one JSON object a line on standard output, everywhere (decided
 * 2026-12-15), so the tests and the load test read the lines production writes. Every line
 * carries the time, this server's id and what happened (`event`). No line holds a ticket, a
 * `resume` token, the secret or a player's address.
 */

/** A line's fields besides the time, the server and the event. */
export type LogFields = Readonly<Record<string, unknown>>;

/** Write one line: what happened, and what to know about it. */
export type Log = (event: string, fields?: LogFields) => void;

export interface CreateLogParams {
  server: string;
  /** Where a line goes, without its newline: standard output unless given. */
  write?: (line: string) => void;
  /** The time, as the line says it. */
  clock?: () => Date;
}

/** Write each line to standard output, whole. */
function writeOut(line: string): void {
  process.stdout.write(`${line}\n`);
}

export function createLog({
  server,
  write = writeOut,
  clock = () => new Date(),
}: CreateLogParams): Log {
  return (event, fields = {}) => {
    write(JSON.stringify({ time: clock().toISOString(), server, event, ...fields }));
  };
}

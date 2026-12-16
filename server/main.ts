import { CONTENT } from '@/modules/game/infra/content';
import type { Versions } from '@/modules/game/lib/online/protocol';
import { readConfig } from './config';
import { createLog } from './log';
import { createPlayServer } from './server';
import { roomSetups } from './setups';

/**
 * The game server's entry: the bundle `pnpm server:build` writes (`dist/play/server.mjs`), which
 * the image runs as process 1. It reads its settings (`config.ts`), works out what each level's
 * rooms are played on, listens, and stops cleanly on SIGTERM: Docker's stop, which a deploy sends.
 */

/** The versions this build was made with: `server/vite.config.mts` writes them in. */
declare const __PLAY_VERSIONS__: Versions;

const read = readConfig(process.env);
if (!read.ok) {
  for (const problem of read.problems) {
    process.stdout.write(
      `${JSON.stringify({ time: new Date().toISOString(), event: 'config', problem })}\n`,
    );
  }
  process.exit(1);
}
const { config } = read;
const log = createLog({ server: config.serverId });
const server = createPlayServer({
  config,
  versions: __PLAY_VERSIONS__,
  setups: roomSetups(CONTENT),
  log,
});

/** Stop, then exit: inside Docker's 10 s, every socket told 1012 first. */
function shutDown(signal: string): void {
  log('signal', { signal });
  server.stop().then(
    () => process.exit(0),
    () => process.exit(1),
  );
}

process.once('SIGTERM', () => shutDown('SIGTERM'));
process.once('SIGINT', () => shutDown('SIGINT'));

server.listen().catch((error: unknown) => {
  log('listen-failed', { error: error instanceof Error ? error.message : String(error) });
  process.exit(1);
});

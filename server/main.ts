import { loadPhysics, type RapierModule } from '@/modules/game/engine/physicsWorld';
import { CONTENT } from '@/modules/game/infra/content';
import type { Versions } from '@/modules/game/lib/online/protocol';
import { readConfig } from './config';
import { createLog } from './log';
import { createPlayServer } from './server';
import { roomSetups } from './setups';
import { warmUp } from './warm';

/**
 * The game server's entry: the bundle `pnpm server:build` writes (`dist/play/server.mjs`), which
 * the image runs as process 1. It reads its settings (`config.ts`), works out what each level's
 * rooms are played on, starts the physics engine, warms the rules up (`warm.ts`), listens, and stops
 * cleanly on SIGTERM: Docker's stop, which a deploy sends.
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
const setups = roomSetups(CONTENT);

/** The physics engine, or the end of it: a server without it would play no match. */
async function startPhysics(): Promise<RapierModule> {
  try {
    return await loadPhysics();
  } catch (error) {
    log('physics-failed', { error: error instanceof Error ? error.message : String(error) });
    process.exit(1);
  }
}

const rapier = await startPhysics();
log('warmed', { ...warmUp({ rapier, setups, content: CONTENT }) });
const server = createPlayServer({ config, versions: __PLAY_VERSIONS__, setups, rapier, log });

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

import look from '@/modules/game/content/look.json';
import { readLook } from '@/modules/game/infra/look.schema';
import type { Look, LookDefinition } from '@/modules/game/lib/look';

/**
 * The look of the picture, as shipped: `content/look.json`, parsed. It is read here and nowhere
 * else, never with the rest of the content (`infra/content.ts`): no rule reads it, the levels'
 * content versions do not hash it, and the game server, which draws nothing, is not built from
 * it. So retuning the picture restarts no match and moves no leaderboard.
 */
export const LOOK_DEFINITION: LookDefinition = readLook(look);

/** The look a game is drawn with unless it is given another. */
export const DEFAULT_LOOK: Look = LOOK_DEFINITION.look;

import {
  createPhysicsWorld,
  type PhysicsWorld,
  type RapierModule,
} from '@/modules/game/engine/physicsWorld';
import type { RoomSetup } from '@/modules/game/lib/online/roomSetup';

/**
 * A room's physics worlds, one for each seat (what one player fires meets nobody else): where what
 * her launchers fired flies. They live in WebAssembly's memory, which the garbage collector never
 * frees, so whoever makes a room's frees them with it.
 */
export interface RoomWorlds {
  /** Each seat's, in seat order: what the room's step is given. */
  readonly bodies: readonly PhysicsWorld[];
  /** Seat `index` starts afresh: its world is freed, and made again empty. */
  renew: (index: number) => void;
  /** Free them all. Once: after it, no step may use them. */
  free: () => void;
}

export interface RoomWorldsParams {
  setup: RoomSetup;
  seats: number;
}

export function createRoomWorlds(
  rapier: RapierModule,
  { setup: { content, level: id }, seats }: RoomWorldsParams,
): RoomWorlds {
  const level = content.levels.find((each) => each.id === id);
  if (!level) {
    throw new Error(`There is no level "${id}" to make a room's physics worlds on.`);
  }
  const make = (): PhysicsWorld => createPhysicsWorld(rapier, { level });
  const bodies = Array.from({ length: seats }, make);

  return {
    bodies,
    renew: (index) => {
      bodies[index].dispose();
      bodies[index] = make();
    },
    free: () => bodies.forEach((world) => world.dispose()),
  };
}

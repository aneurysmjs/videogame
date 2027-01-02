import * as THREE from 'three';
import { createBackblastView } from '@/modules/game/engine/backblasts';
import { createExplosionView } from '@/modules/game/engine/explosions';
import type { GameFrame } from '@/modules/game/engine/frame';
import { createGrenadeView } from '@/modules/game/engine/grenades';
import type { LaserBeamView } from '@/modules/game/engine/laserBeam';
import { createPlantedView, createPlantSpotView } from '@/modules/game/engine/planted';
import type { PlayerView } from '@/modules/game/engine/playerView';
import { createRocketView, type RocketView } from '@/modules/game/engine/rockets';
import {
  beamFrom,
  createBodyViews,
  createMuzzleViews,
  createSquadViews,
  type NamedView,
  type SeatViewsParams,
  type SeatViewsShared,
} from '@/modules/game/engine/seatViews';
import { createTargetingView } from '@/modules/game/engine/targeting';
import { createTracerView } from '@/modules/game/engine/tracers';
import type { ViewMeter } from '@/modules/game/engine/viewMeter';
import type { CharacterModel } from '@/modules/game/infra/characterModels';
import type { Content } from '@/modules/game/lib/content';
import type { Level } from '@/modules/game/lib/level';
import type { MatchFrame, SeatFrame } from '@/modules/game/lib/matchFrame';
import type { ShotStyle } from '@/modules/game/lib/shooting';
import { shrapnelTracers } from '@/modules/game/lib/shrapnel';
import type { GameSetup } from '@/modules/game/lib/step/setup';

export interface MatchViewsParams extends SeatViewsShared {
  /** What the match is made of, and the level it is played on. */
  content: Content;
  level: Level;
  /**
   * The match as it starts: who plays, and where each stands. Who comes in later is drawn from
   * the first frame she is in.
   */
  frame: MatchFrame;
  /** The model of who plays `setup` in a seat: `null` draws the capsule. */
  playerModel(setup: GameSetup): CharacterModel | null;
  /**
   * What is drawn of a game that has more than players in it (`engine/gameViews.ts`: the enemies,
   * their bolts, the pieces of what a laser cut), round the player whose page it is, who plays
   * from the start. Nothing unless given, and then none of it is loaded.
   */
  more?: (player: PlayerView) => MoreViews;
  /**
   * What times each view on its own, by its name (`engine/viewMeter.ts`): a benchmark's, told
   * to. Not timed unless given.
   */
  meter?: ViewMeter | null;
}

/** What a game draws besides its players, each where it comes in the order things are drawn. */
export interface MoreViews {
  /** After the players, before their drones. */
  foes: readonly NamedView[];
  /** After the players' shots, before their drones'. */
  bolts: readonly NamedView[];
  /** After the blasts, before what leaves a muzzle. */
  pieces: readonly NamedView[];
}

const NO_MORE: MoreViews = { foes: [], bolts: [], pieces: [] };

/** What the engine asks of a seat's views by name. */
export interface SeatViews {
  /** Whether somebody is in the seat as the last frame has it: nothing of hers is drawn if not. */
  seated(): boolean;
  /** Her: her muzzle flashes and kicks as she fires. */
  player: PlayerView;
  /** Her laser's beam. */
  beam: LaserBeamView;
}

/**
 * Everything drawn of a match, synced in the order it is drawn (`sync`) and released together
 * (`dispose`).
 */
export interface MatchViews {
  /** Each seat's, seat 0 first: none for one nobody has been in yet. */
  seats: readonly (SeatViews | undefined)[];
  /** Everyone's rockets in flight. */
  rockets: RocketView;
  /**
   * Draw `frame`, seen from `camera`. The players are first: the one whose page it is places the
   * camera that follows her. While she is not in the match, it looks at the level's spawn.
   */
  sync(frame: MatchFrame, camera: THREE.Camera): void;
  dispose(): void;
}

/** What a frame is drawn from: the match's, and each seat's with the camera it is seen from. */
interface Drawing {
  frame: MatchFrame;
  /** `null` for a seat nobody is in: nothing of hers is drawn. */
  seats: readonly (GameFrame | null)[];
  /** The seat whose page it is. */
  hers: GameFrame | null;
  camera: THREE.Camera;
}

/** A seat somebody is in, or has been: her character and her shots, and what they are made with. */
interface SeatBody extends ReturnType<typeof createBodyViews> {
  seat: number;
  params: SeatViewsParams;
  /** All of hers that is in the scene, at its origin: shown while she is in the match. */
  holder: THREE.Group;
}

/** What everything of a seat's is called in the scene, for whoever looks for it there. */
export const SEAT = 'seat';

/** Whether what `made` was drawn with still draws who plays `now`: the same character and weapons. */
function sameLoadout(made: GameSetup, now: GameSetup): boolean {
  return (
    made === now ||
    (made.character.id === now.character.id &&
      made.carried.length === now.carried.length &&
      made.carried.every(({ weapon }, key) => weapon.id === now.carried[key]?.weapon.id))
  );
}

/** One thing drawn in its turn, by the name it is timed under. */
interface Turn {
  name: string;
  draw(drawing: Drawing): void;
  dispose(): void;
}

/** How a piece of shrapnel is drawn, whatever its weapon's shot: a thin streak, metres across and long. */
const SHRAPNEL_STREAK: Pick<ShotStyle, 'width' | 'length'> = { width: 0.03, length: 0.6 };

/**
 * Make every view of a match in `scene`: each seat's own (`engine/seatViews.ts`), drawn from her
 * game, and once, however many seats there are, what they share: the rockets, the grenades, the
 * charges planted and the blasts, told apart by whose they are. What she aims is drawn for the
 * player whose page it is alone. A new thing to draw is a turn in the list here.
 *
 * The players come first (one of them places the camera the rest is seen from); a laser's beam, a
 * weapon's heat and its warning laser come last, since they leave a muzzle where it is drawn.
 */
export function createMatchViews(
  scene: THREE.Scene,
  { content, level, frame: first, playerModel, more, meter = null, ...shared }: MatchViewsParams,
): MatchViews {
  const { follow, crowd, lights, glows = false } = shared;
  const bodyOf = (seat: number, { setup, state, yours }: SeatFrame): SeatBody => {
    const params = { ...shared, setup, state, yours, playerModel: playerModel(setup) };
    const holder = new THREE.Group();
    holder.name = SEAT;
    scene.add(holder);

    return { seat, params, holder, ...createBodyViews(holder, params) };
  };
  const squadOf = ({ params, player, holder }: SeatBody) =>
    createSquadViews(holder, params, player);
  const muzzleOf = ({ params, player, holder }: SeatBody) =>
    createMuzzleViews(holder, params, player);
  // In the order they have always been made: what is see-through and as far off as another is
  // drawn in the order it was made. Each list has a seat's at the same place, in the order they
  // came in.
  const bodies = first.seats.flatMap((frame, seat) => (frame ? [bodyOf(seat, frame)] : []));
  const her = bodies.find(({ seat }) => seat === first.you);
  const { foes, bolts, pieces } = (her && more?.(her.player)) ?? NO_MORE;
  const squads = bodies.map(squadOf);
  // Rockets in flight, drawn as the launcher that fired each says.
  const rockets = createRocketView(scene, { weapons: content.weapons, lights });
  // Grenades, where the physics engine's world has them.
  const grenades = createGrenadeView(scene, { weapons: content.weapons });
  const muzzles = bodies.map(muzzleOf);
  // The salvo she charges or sends: its circle on the ground, and the arc to it. Or the arc of the
  // grenade she is about to throw.
  const targeting = createTargetingView(scene, { weapons: content.weapons, ground: level });
  // The charges planted, and the spot of the one she is about to plant.
  const planted = createPlantedView(crowd, { weapons: content.weapons, glows });
  const plantSpot = createPlantSpotView(scene);
  // The explosions going off, a rocket's or a grenade's, in the colours of its weapon.
  const explosions = createExplosionView(scene, {
    weapons: content.weapons,
    blocks: level.blocks,
    lights,
  });
  /** The shrapnel each burst throws out, a streak a piece, in its weapon's shot's colour. */
  const shrapnelViews = content.weapons.flatMap(({ id, shrapnel, shot }) =>
    shrapnel ? [{ id, view: createTracerView(crowd, { ...shot, ...SHRAPNEL_STREAK }) }] : [],
  );
  // The backblasts behind the tubes that fire rockets: a flash, then fire, smoke and dust.
  const backblasts = createBackblastView(scene, { blocks: level.blocks });

  /** What the camera looks at while she is not in the match. */
  const standIn = new THREE.Object3D();
  standIn.position.set(level.spawn.x, level.spawn.y, level.spawn.z);

  /** A view of `seat`'s, drawn from her game. */
  const hersIn =
    ({ seat }: SeatBody) =>
    (view: NamedView) =>
      turnOf(view, ({ seats }) => seats[seat]);
  /** A view of a game of one, drawn from the game of the player whose page it is. */
  const ofGame = (view: NamedView) => turnOf(view, ({ hers }) => hers);

  /**
   * Everything drawn, in the order it is drawn: the players first. Each by the name it is timed
   * under where the views are timed apart (`ViewMeter`).
   */
  const inOrder = (): Turn[] => [
    ...bodies.map((body) => hersIn(body)(['player', body.player])),
    ...foes.map(ofGame),
    ...bodies.map((body, index) => hersIn(body)(squads[index].drones)),
    ...bodies.flatMap((body) => body.shots.map(hersIn(body))),
    // The enemies' bolts and the drones' shots are shots as hers are: timed with them.
    ...bolts.map(ofGame),
    ...bodies.flatMap((body, index) => squads[index].shots.map(hersIn(body))),
    {
      name: 'rockets',
      draw: ({ frame: { shared: now, owed, elapsed }, camera }) =>
        rockets.sync({ rockets: now.rockets, ahead: owed, elapsed, camera }),
      dispose: () => rockets.dispose(),
    },
    {
      name: 'grenades',
      draw: ({ frame: { shared: now, alpha, elapsed }, camera }) =>
        grenades.sync({
          grenades: now.grenades,
          before: now.before.grenades,
          alpha,
          elapsed,
          camera,
        }),
      dispose: () => grenades.dispose(),
    },
    {
      name: 'targeting',
      draw: ({ hers, camera }) => {
        if (hers) {
          const { state: now, alpha, elapsed } = hers;
          targeting.sync({
            targeting: now.targeting,
            before: now.before.targeting,
            alpha,
            elapsed,
            camera,
          });
        }
      },
      dispose: () => targeting.dispose(),
    },
    {
      name: 'planted',
      draw: ({ frame, seats }) => {
        const { shared: now } = frame;
        now.planted.forEach((charges, seat) => {
          // At the moment whoever planted them is drawn at: online, her own page has her ahead.
          const { alpha, owed } = seats[seat] ?? frame;
          planted.sync({
            planted: charges,
            before: now.before.planted[seat],
            enemies: now.enemies,
            alpha,
            ahead: owed,
          });
        });
      },
      dispose: () => planted.dispose(),
    },
    {
      name: 'plantSpot',
      draw: ({ hers }) => {
        if (hers) {
          const { state: now, alpha } = hers;
          plantSpot.sync({ targeting: now.targeting, before: now.before.targeting, alpha });
        }
      },
      dispose: () => plantSpot.dispose(),
    },
    {
      name: 'explosions',
      draw: ({ frame: { shared: now, owed }, camera }) =>
        explosions.sync({ explosions: now.explosions, ahead: owed, camera }),
      dispose: () => explosions.dispose(),
    },
    ...shrapnelViews.map(({ id, view }) => ({
      name: 'shrapnel',
      draw: ({ frame: { shared: now, owed } }: Drawing) => {
        for (const explosion of now.explosions.going) {
          if (explosion.weapon === id) {
            view.sync(shrapnelTracers(explosion), owed);
          }
        }
      },
      dispose: () => view.dispose(),
    })),
    {
      name: 'backblasts',
      draw: ({ frame: { shared: now, owed }, camera }) =>
        backblasts.sync({ backblasts: now.backblasts, ahead: owed, camera }),
      dispose: () => backblasts.dispose(),
    },
    ...pieces.map(ofGame),
    ...bodies.map((body, index) => hersIn(body)(beamFrom(body.player, squads[index].beam))),
    ...bodies.flatMap((body, index) => muzzles[index].map(hersIn(body))),
  ];
  let turns = inOrder();

  const seats: (SeatViews | undefined)[] = [];
  const named = ({ seat, player, holder }: SeatBody, index: number) => {
    seats[seat] = { seated: () => holder.visible, player, beam: squads[index].beam };
  };
  bodies.forEach(named);

  /** Let go of the views of the body at `index`, each releasing what it made. */
  function release(index: number) {
    const [{ seat, player, shots, holder }] = bodies.splice(index, 1);
    const [{ drones, shots: droneShots, beam }] = squads.splice(index, 1);
    const [leaving] = muzzles.splice(index, 1);
    for (const [, view] of [...shots, drones, ...droneShots, ...leaving]) {
      view.dispose();
    }
    beam.dispose();
    player.dispose();
    holder.removeFromParent();
    seats[seat] = undefined;
  }

  /**
   * Make the views of who has come in since the last frame, and hide all of who has left. They are
   * kept for her return. Another player in her seat is drawn with them too, unless she is another
   * character or carries other weapons: then they are let go of, and hers are made.
   */
  function seat(frame: MatchFrame) {
    let changed = false;
    for (let index = bodies.length - 1; index >= 0; index--) {
      const { seat: at, params, holder } = bodies[index];
      const one = frame.seats[at];
      holder.visible = Boolean(one);
      if (one && !sameLoadout(params.setup, one.setup)) {
        release(index);
        changed = true;
      }
    }
    const came = frame.seats.flatMap((one, index) =>
      one && !seats[index] ? [bodyOf(index, one)] : [],
    );
    for (const body of came) {
      squads.push(squadOf(body));
      muzzles.push(muzzleOf(body));
      named(body, bodies.push(body) - 1);
    }
    if (changed || came.length > 0) {
      turns = inOrder();
    }
  }

  return {
    seats,
    rockets,

    sync(frame, camera) {
      seat(frame);
      const drawn = frame.seats.map((one) => one && { ...one, camera });
      const hers = drawn[frame.you] ?? null;
      if (!hers) {
        follow.place({ character: standIn, frameTime: frame.real, snap: true });
      }
      const drawing: Drawing = { frame, seats: drawn, hers, camera };
      for (const turn of turns) {
        meter?.begin();
        turn.draw(drawing);
        meter?.end(turn.name);
      }
    },

    dispose() {
      for (const turn of turns) {
        turn.dispose();
      }
    },
  };
}

/** `view`'s turn, drawn from the game `from` picks of the frame: not in a frame it is not in. */
function turnOf(
  [name, view]: NamedView,
  from: (drawing: Drawing) => GameFrame | null | undefined,
): Turn {
  return {
    name,
    draw(drawing) {
      const frame = from(drawing);
      if (frame) {
        view.sync(frame);
      }
    },
    dispose: () => view.dispose(),
  };
}

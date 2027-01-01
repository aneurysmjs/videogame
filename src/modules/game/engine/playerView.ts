import type * as THREE from 'three';
import {
  createCharacterView,
  setCharacterCondition,
  setCharacterOpacity,
  turnCharacter,
  type WeaponLook,
} from '@/modules/game/engine/character';
import type { FollowCamera } from '@/modules/game/engine/followCamera';
import type { FrameView } from '@/modules/game/engine/frame';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import type { CharacterModel } from '@/modules/game/infra/characterModels';
import type { WeaponModels } from '@/modules/game/infra/propModels';
import { characterOpacity } from '@/modules/game/lib/cameraCollision';
import { characterTuningOf } from '@/modules/game/lib/character';
import { type Drawn, drawnSwitch, inHand, type WeaponKey } from '@/modules/game/lib/inventory';
import { keptFor } from '@/modules/game/lib/kept';
import type { Vec3 } from '@/modules/game/lib/level';
import type { RecoilTuning } from '@/modules/game/lib/recoil';
import { reloadingInHand, thrownAway } from '@/modules/game/lib/step/readouts';
import type { GameSetup } from '@/modules/game/lib/step/setup';
import type { GameState } from '@/modules/game/lib/step/state';
import { switchesOf } from '@/modules/game/lib/step/tables';
import { isAlive, VITALS } from '@/modules/game/lib/vitals';
import type { CarriedWeapon } from '@/modules/game/lib/weaponRegistry';

/** Seconds the character takes to collapse when going down. */
const PLAYER_COLLAPSE = 0.6;

export interface PlayerViewParams {
  /** What the game is played on as it starts: who plays, and the weapons she carries. */
  setup: GameSetup;
  /** The game as it starts: where she stands, and which way she faces. */
  state: GameState;
  /** Her model: `null` draws the capsule. */
  model: CharacterModel | null;
  /** Each weapon's model, by its id: a weapon with none is drawn from its look. */
  weaponModels: WeaponModels;
  /** Where her files come from, counted by the loading bar. */
  store: AssetStore;
  /** The camera behind the player whose page this is: placed each frame, once she is. */
  follow: FollowCamera;
  /** Whether that is her, as the game starts: the camera is cut to her. */
  yours: boolean;
  /**
   * Whether her suit's lights are drawn for a bloom to spread (`Drawer.glows`). Not unless told.
   */
  glows?: boolean;
}

/** Where she is drawn between two steps. */
interface PlacePlayerParams {
  state: GameState;
  /** How far from `state.before` (0) to `state` (1). */
  alpha: number;
  /** Game time since the last frame: she turns toward her heading over it. */
  frameTime: number;
}

/**
 * A player as a frame draws her: her character placed between the last two steps and drawn, then,
 * if this is her page, the camera placed behind her (the views after the players' read it), then
 * how she fares (a hit's flash, going down).
 */
export interface PlayerView extends FrameView {
  /** Her model's root, where the frame has her: what the camera follows, and her drones circle. */
  root: THREE.Object3D;
  /** Where her weapon's muzzle is drawn, in the scene: what a beam or a heat's glow leaves from. */
  muzzle(): Vec3;
  /** A shot has just left her weapon: its muzzle flashes, and it kicks as `recoil` says. */
  fire(recoil?: RecoilTuning | null): void;
  /** The key of the weapon in her hands as drawn: the one going away, while a switch has it there. */
  wielding(): WeaponKey;
}

/**
 * Draw a player in `scene`, and put the camera behind her if this is her page: at once, where the game starts her,
 * then once a frame (`sync`). Every weapon she carries is fetched now, so none is drawn without
 * its model as she first takes it up; those she does not carry never are.
 */
export function createPlayerView(
  scene: THREE.Object3D,
  { setup, state, model, weaponModels, store, follow, yours, glows = false }: PlayerViewParams,
): PlayerView {
  /** How she holds `carried`, and with which model: what her view draws it with. */
  const lookOf = ({ hold, design, weapon }: CarriedWeapon): WeaponLook => ({
    hold,
    design,
    weaponModel: weaponModels[weapon.id] ?? null,
  });
  /** The weapon in her hands as a game starts: the first she carries. */
  const [first] = setup.carried;
  const characterView = createCharacterView(
    model,
    {
      ...lookOf(first),
      carriedModels: setup.carried.map(({ weapon }) => weaponModels[weapon.id] ?? null),
      clips: setup.character.clips,
      glows,
    },
    store,
  );
  const character = characterView.root;
  scene.add(character);
  /**
   * The weapon in her hands as drawn, and how far up (`drawnSwitch`: the rules' switch, run on as
   * far as the frame is ahead of them), and the key of the one her view holds now.
   */
  let drawn: Drawn = { key: state.armed, up: 1 };
  let wielded: WeaponKey = 1;
  /** Every weapon's switch as tuned now: worked out again only when the setup is another. */
  const switchesAt = keptFor(switchesOf);

  function place({ state: { before, player }, alpha, frameTime }: PlacePlayerParams) {
    const previous = before.player;
    character.position.set(
      previous.x + (player.position.x - previous.x) * alpha,
      previous.y + (player.position.y - previous.y) * alpha,
      previous.z + (player.position.z - previous.z) * alpha,
    );

    turnCharacter(character, player.facing, frameTime);
  }

  // Where the game starts her, the camera cut to her if it follows her.
  character.rotation.y = state.player.facing;
  place({ state, alpha: 1, frameTime: 0 });
  if (yours) {
    follow.place({ character, frameTime: 0, snap: true });
  }

  return {
    root: character,
    muzzle: () => characterView.muzzle(),
    fire: (recoil) => characterView.fire(recoil),
    wielding: () => drawn.key,

    sync({
      state: now,
      setup: on,
      alpha,
      elapsed,
      real,
      owed,
      yours: followed,
      respawned: cut,
      arrived,
    }) {
      const { player, vitals } = now;
      if (arrived) {
        character.rotation.y = player.facing;
      }
      // A switch: the weapon in her hands goes down, and at the bottom the one picked takes its
      // place and comes up. Drawn from the rules' switch, which never reads this.
      drawn = drawnSwitch(now, { carried: on.carried, switches: switchesAt(on), ahead: owed });
      if (drawn.key !== wielded) {
        wielded = drawn.key;
        characterView.wield(lookOf(inHand(on.carried, wielded)));
      }
      place({ state: now, alpha, frameTime: elapsed });
      const throws = Boolean(inHand(on.carried, drawn.key).weapon.throw);
      characterView.sync({
        player,
        alive: isAlive(vitals),
        frameTime: elapsed,
        tuning: characterTuningOf(on),
        aim: now.aim,
        // Two drones under her feet: she stands on them while they push her up.
        lifted: now.drones.some((drone) => drone.lifting),
        reloading: reloadingInHand(on, now),
        up: drawn.up,
        // A grenade she has thrown, or a charge she has planted, is out of her hands until she has
        // taken the next. Only a throw has a clip.
        winding: now.targeting !== null && throws,
        swings: throws,
        gone: thrownAway(on, { key: drawn.key, weapons: now.weapons }),
      });
      if (followed) {
        follow.place({ character, frameTime: real, snap: cut });
      }
      // Down, the model's death clip shows it; without one, the body squashes and fades.
      const collapse =
        vitals.downFor === null || characterView.hasDeath()
          ? 0
          : Math.min(1, vitals.downFor / PLAYER_COLLAPSE);
      setCharacterCondition(character, vitals.hurt / VITALS.hurtFlash, collapse);
      // The camera has faded her as it comes up close: another player it leaves as she is.
      const seen = followed ? characterOpacity(follow.distance()) : 1;
      if (collapse > 0 || !followed) {
        setCharacterOpacity(character, Math.min(seen, 1 - collapse));
      }
    },

    dispose: () => characterView.dispose(),
  };
}

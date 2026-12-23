import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TEST_CONTENT,
  TEST_DRONE,
  TEST_GRENADE_LAUNCHER,
  TEST_GUN,
  TEST_LASER,
  TEST_LAUNCHER,
  TEST_MEDIC,
  TEST_MEDIC_CONTENT,
} from '@/modules/game/lib/fixtures';
import {
  PICKS_STORAGE_KEY,
  readLastCharacter,
  readPick,
  saveLastCharacter,
} from '@/modules/loadout/infra/loadout.storage';
import { TEST_HIM, TEST_TWO_CHARACTERS } from '@/modules/loadout/lib/testCharacters';
import { useLoadoutPick } from './useLoadoutPick';

const [HER] = TEST_CONTENT.characters;
const content = TEST_TWO_CHARACTERS;
/** Her own drones (four) and his (two). */
const HERS = HER.loadout.drones;
const HIS = TEST_HIM.loadout.drones;

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

const opened = () => renderHook(() => useLoadoutPick({ content, character: HER }));
/** The two of them, and both types of drone. */
const withMedics = { ...content, drones: TEST_MEDIC_CONTENT.drones };

describe('the pick on the screen', () => {
  it('opens on the character it is given, whoever was picked last', () => {
    saveLastCharacter(TEST_HIM.id);

    const { result } = opened();

    expect(result.current.loadout).toEqual({
      character: HER.id,
      weapons: HER.loadout.weapons,
      drones: HERS,
    });
  });

  it('becomes his own weapons as he is picked, never hers carried over', () => {
    const { result } = opened();

    act(() => result.current.pickWeapons([TEST_LASER.id]));
    act(() => result.current.pickCharacter(TEST_HIM.id));

    expect(result.current.loadout).toEqual({
      character: TEST_HIM.id,
      weapons: [TEST_GUN.id, TEST_GRENADE_LAUNCHER.id],
      drones: HIS,
    });
    expect(readLastCharacter()).toBe(TEST_HIM.id);
  });

  it('brings each character his own weapons back, switching back and forth, and keeps both', () => {
    const { result } = opened();

    act(() => result.current.pickWeapons([TEST_LASER.id, TEST_GUN.id]));
    act(() => result.current.pickCharacter(TEST_HIM.id));
    act(() => result.current.pickWeapons([TEST_GRENADE_LAUNCHER.id, TEST_LAUNCHER.id]));
    act(() => result.current.pickCharacter(HER.id));

    expect(result.current.loadout).toEqual({
      character: HER.id,
      weapons: [TEST_LASER.id, TEST_GUN.id],
      drones: HERS,
    });

    act(() => result.current.pickCharacter(TEST_HIM.id));

    expect(result.current.loadout).toEqual({
      character: TEST_HIM.id,
      weapons: [TEST_GRENADE_LAUNCHER.id, TEST_LAUNCHER.id],
      drones: HIS,
    });
    expect(readPick(HER.id)).toEqual({ weapons: [TEST_LASER.id, TEST_GUN.id], drones: HERS });
    expect(readPick(TEST_HIM.id)).toEqual({
      weapons: [TEST_GRENADE_LAUNCHER.id, TEST_LAUNCHER.id],
      drones: HIS,
    });
    expect(readLastCharacter()).toBe(TEST_HIM.id);
  });

  it('opens a character on what of his kept pick still passes', () => {
    localStorage.setItem(
      PICKS_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        picks: { [TEST_HIM.id]: { weapons: ['gone', TEST_LASER.id] } },
      }),
    );
    const { result } = opened();

    act(() => result.current.pickCharacter(TEST_HIM.id));

    expect(result.current.loadout).toEqual({
      character: TEST_HIM.id,
      weapons: [TEST_LASER.id],
      drones: HIS,
    });
  });

  it('keeps her drones as her weapons are picked, and keeps them with her weapons', () => {
    const other = { ...TEST_DRONE, id: 'other', label: 'Other', order: 2 };
    const picked = [other.id, other.id, TEST_DRONE.id, other.id];
    const withOther = { ...content, drones: [TEST_DRONE, other] };
    localStorage.setItem(
      PICKS_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        picks: { [HER.id]: { weapons: [TEST_GUN.id], drones: picked } },
      }),
    );
    const { result } = renderHook(() => useLoadoutPick({ content: withOther, character: HER }));

    expect(result.current.loadout.drones).toEqual(picked);

    act(() => result.current.pickWeapons([TEST_LASER.id]));

    expect(result.current.loadout).toEqual({
      character: HER.id,
      weapons: [TEST_LASER.id],
      drones: picked,
    });
    expect(readPick(HER.id)).toEqual({ weapons: [TEST_LASER.id], drones: picked });
  });

  it('shows her drones as they are picked, and keeps them with her weapons as they were', () => {
    const { result } = renderHook(() => useLoadoutPick({ content: withMedics, character: HER }));
    const picked = [TEST_MEDIC.id, TEST_DRONE.id, TEST_MEDIC.id, TEST_MEDIC.id];

    act(() => result.current.pickWeapons([TEST_LASER.id]));
    act(() => result.current.pickDrones(picked));

    expect(result.current.loadout).toEqual({
      character: HER.id,
      weapons: [TEST_LASER.id],
      drones: picked,
    });
    expect(readPick(HER.id)).toEqual({ weapons: [TEST_LASER.id], drones: picked });
  });

  it('keeps each character his own drones, switching back and forth', () => {
    const { result } = renderHook(() => useLoadoutPick({ content: withMedics, character: HER }));
    const hers = [TEST_MEDIC.id, TEST_MEDIC.id, TEST_MEDIC.id, TEST_DRONE.id];
    const his = [TEST_MEDIC.id, TEST_DRONE.id];

    act(() => result.current.pickDrones(hers));
    act(() => result.current.pickCharacter(TEST_HIM.id));
    // His own, never hers carried over.
    expect(result.current.loadout.drones).toEqual(HIS);
    act(() => result.current.pickDrones(his));
    act(() => result.current.pickCharacter(HER.id));

    expect(result.current.loadout).toEqual({
      character: HER.id,
      weapons: HER.loadout.weapons,
      drones: hers,
    });
    act(() => result.current.pickCharacter(TEST_HIM.id));
    expect(result.current.loadout.drones).toEqual(his);
    expect(readPick(HER.id)?.drones).toEqual(hers);
    expect(readPick(TEST_HIM.id)?.drones).toEqual(his);
  });

  it('opens on her drones kept, read back from this browser', () => {
    const picked = [TEST_DRONE.id, TEST_MEDIC.id, TEST_MEDIC.id, TEST_DRONE.id];
    const first = renderHook(() => useLoadoutPick({ content: withMedics, character: HER }));
    act(() => first.result.current.pickDrones(picked));
    first.unmount();

    const { result } = renderHook(() => useLoadoutPick({ content: withMedics, character: HER }));

    expect(result.current.loadout.drones).toEqual(picked);
  });

  it('changes nothing, and keeps nothing, as the one already picked is picked again', () => {
    const { result } = opened();
    const before = result.current.loadout;
    const save = vi.spyOn(Storage.prototype, 'setItem');

    act(() => result.current.pickCharacter(HER.id));

    expect(result.current.loadout).toBe(before);
    expect(save).not.toHaveBeenCalled();
    expect(readLastCharacter()).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { TEST_HANDLING, TEST_HEAT, TEST_MAGAZINE, TEST_RESERVE } from '@/modules/game/lib/fixtures';
import {
  ask,
  canFire,
  canReload,
  countDown,
  fire,
  holdCharge,
  loaded,
  outOfRounds,
  READY_WEAPON,
  READY_WEAPONS,
  recoil,
  refill,
  recharge,
  reload,
  setWeapon,
  unequip,
  unequipAll,
  update,
  type WeaponContext,
  weaponPhase,
  type WeaponState,
  weaponStateOf,
  type WeaponStates,
} from '@/modules/game/lib/weaponState';

const STEP = 1 / 60;
const FULL = TEST_MAGAZINE.rounds;

/** Frozen all the way down: a function that changed it in place would throw. */
function frozen<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const inner of Object.values(value)) {
      frozen(inner);
    }
    Object.freeze(value);
  }

  return value;
}

/** A weapon with a magazine, up in her hand, no salvo of it on its way: as `changes` say. */
function inHand(changes: Partial<WeaponContext> = {}): WeaponContext {
  return {
    magazine: TEST_MAGAZINE,
    interval: 0.5,
    held: true,
    sending: false,
    switching: null,
    ...changes,
  };
}

/** One of her weapons as `changes` say: ready and full unless told. */
function weapon(changes: Partial<WeaponState> = {}): WeaponState {
  return frozen({ ...READY_WEAPON, ...changes });
}

/** Two weapons part-way through a fight: one cooling down and reloading, one with a click kept. */
const MID_FIGHT: WeaponStates = frozen({
  a: {
    cooldown: 0.5,
    pending: 0,
    magazine: { rounds: 1, loading: 0.7 },
    heat: null,
    handling: null,
    charge: null,
  },
  b: { cooldown: 0, pending: 1, magazine: null, heat: null, handling: null, charge: null },
});

/** Every state a weapon can be in, as a record and what it is read with. */
const ALL_KINDS: Record<string, [WeaponState, WeaponContext]> = {
  ready: [weapon(), inHand()],
  // Its trigger held a fifth of a second on a weapon fired on a charge.
  charging: [weapon({ charge: 0.2 }), inHand()],
  coolingDown: [weapon({ cooldown: 0.2 }), inHand()],
  reloading: [weapon({ magazine: { rounds: 1, loading: 0.1 } }), inHand()],
  empty: [weapon({ magazine: { rounds: 0, loading: null } }), inHand()],
  sending: [weapon({ cooldown: 0.4 }), inHand({ sending: true })],
  // A beam on, hot but not too hot; then the step it overheats, its beam still on as it was left.
  hot: [
    weapon({ heat: { level: 0.6, overheated: false } }),
    inHand({ magazine: null, sending: true }),
  ],
  overheated: [
    weapon({ heat: { level: 1, overheated: true } }),
    inHand({ magazine: null, sending: true }),
  ],
  putAway: [weapon(), inHand({ held: false })],
  // Picked and coming up, half reloaded when it was put away before (its rounds kept): or going
  // away, another picked.
  equipping: [
    weapon({ magazine: { rounds: 1, loading: null } }),
    inHand({ switching: 'equipping' }),
  ],
  unequipping: [weapon({ cooldown: 0.2 }), inHand({ switching: 'unequipping' })],
};

describe('weaponStateOf', () => {
  it('is ready and full for a weapon that has never fired', () => {
    expect(weaponStateOf(READY_WEAPONS, 'a')).toEqual({
      cooldown: 0,
      pending: 0,
      magazine: null,
      heat: null,
      handling: null,
      charge: null,
    });
    expect(weaponStateOf(MID_FIGHT, 'c')).toBe(READY_WEAPON);
  });

  it("is the weapon's own record", () => {
    expect(weaponStateOf(MID_FIGHT, 'a')).toBe(MID_FIGHT.a);
  });
});

describe('setWeapon', () => {
  it("changes one weapon's record, the others' as they were", () => {
    const next = weapon({ cooldown: 2 });
    const changed = setWeapon(MID_FIGHT, 'a', next);

    expect(changed.a).toBe(next);
    expect(changed.b).toBe(MID_FIGHT.b);
    expect(MID_FIGHT.a.cooldown).toBe(0.5);
  });

  it('is the very same weapons for the record each already has, or a never-fired one left so', () => {
    expect(setWeapon(MID_FIGHT, 'a', MID_FIGHT.a)).toBe(MID_FIGHT);
    expect(setWeapon(READY_WEAPONS, 'c', weaponStateOf(READY_WEAPONS, 'c'))).toBe(READY_WEAPONS);
  });
});

describe('weaponPhase', () => {
  it('reads each phase off the record and what holds it', () => {
    expect(
      Object.fromEntries(
        Object.entries(ALL_KINDS).map(([kind, [record, context]]) => [
          kind,
          weaponPhase(record, context),
        ]),
      ),
    ).toEqual({
      ready: 'ready',
      charging: 'charging',
      coolingDown: 'coolingDown',
      reloading: 'reloading',
      // Empty and not yet reloading it is ready: the step begins its reload at once.
      empty: 'ready',
      sending: 'firing',
      hot: 'firing',
      overheated: 'overheated',
      putAway: 'unequipped',
      equipping: 'equipping',
      unequipping: 'unequipping',
    });
  });

  it('is in its switch whatever else its record says, and unequipped with her down', () => {
    const busy = weapon({
      cooldown: 0.3,
      magazine: { rounds: 0, loading: 0.2 },
      heat: { level: 1, overheated: true },
    });

    expect(weaponPhase(busy, inHand({ switching: 'equipping', sending: true }))).toBe('equipping');
    expect(weaponPhase(busy, inHand({ switching: 'unequipping' }))).toBe('unequipping');
    expect(weaponPhase(busy, inHand({ switching: 'equipping', held: false }))).toBe('unequipped');
  });

  it('is overheated until it is cold, its beam off or not, and once cold is ready again', () => {
    const cooling = weapon({ heat: { level: 0.1, overheated: true } });
    const beam = inHand({ magazine: null });

    expect(weaponPhase(cooling, beam)).toBe('overheated');
    expect(weaponPhase(weapon({ heat: null }), beam)).toBe('ready');
    expect(weaponPhase(cooling, inHand({ magazine: null, held: false }))).toBe('unequipped');
  });

  it('is unequipped put away or with her down, whatever else its record says', () => {
    const busy = weapon({ cooldown: 0.3, magazine: { rounds: 1, loading: 0.2 } });

    expect(weaponPhase(busy, inHand({ held: false, sending: true }))).toBe('unequipped');
  });

  it('is cooling down only once a salvo has gone: its grenades keep their own pace', () => {
    expect(weaponPhase(weapon({ cooldown: 0.3 }), inHand({ sending: true }))).toBe('firing');
  });
});

describe('loaded and outOfRounds', () => {
  it('is loaded in her hand with a round in it, cooling down or not, never reloading', () => {
    expect(
      Object.entries(ALL_KINDS).flatMap(([kind, [record, context]]) =>
        loaded(record, context) ? [kind] : [],
      ),
    ).toEqual(['ready', 'charging', 'coolingDown', 'sending', 'hot']);
  });

  it('is loaded without a magazine, while it is in her hand', () => {
    expect(loaded(READY_WEAPON, inHand({ magazine: null }))).toBe(true);
    expect(loaded(READY_WEAPON, inHand({ magazine: null, held: false }))).toBe(false);
  });

  it('is out of rounds in her hand with an empty magazine, reloading or not', () => {
    const emptied = weapon({ magazine: { rounds: 0, loading: null } });
    const refilling = weapon({ magazine: { rounds: 0, loading: 0.4 } });

    expect(outOfRounds(emptied, inHand())).toBe(true);
    expect(outOfRounds(refilling, inHand())).toBe(true);
    expect(outOfRounds(emptied, inHand({ held: false }))).toBe(false);
    expect(outOfRounds(READY_WEAPON, inHand())).toBe(false);
    expect(outOfRounds(READY_WEAPON, inHand({ magazine: null }))).toBe(false);
  });
});

describe('fire', () => {
  it('may fire ready, charging, or sending a salvo whatever its cooldown, and in no other state', () => {
    expect(
      Object.entries(ALL_KINDS).flatMap(([kind, [record, context]]) =>
        canFire(record, context) ? [kind] : [],
      ),
    ).toEqual(['ready', 'charging', 'sending', 'hot']);
  });

  it('waits its interval, spends the press kept for it and a round', () => {
    expect(fire(weapon({ pending: 1 }), inHand())).toEqual({
      cooldown: 0.5,
      pending: 0,
      magazine: { rounds: FULL - 1, loading: null },
      heat: null,
      handling: null,
      charge: null,
    });
  });

  it('spends one shot of a burst at a time, and none when none was asked', () => {
    expect(fire(weapon({ pending: 3 }), inHand()).pending).toBe(2);
    expect(fire(weapon({ pending: 1 }), inHand()).pending).toBe(0);
    expect(fire(weapon(), inHand()).pending).toBe(0);
  });

  it('may fire with its beam on whatever its cooldown, as with a salvo going out', () => {
    const beaming = weapon({ cooldown: 0.03 });

    expect(weaponPhase(beaming, inHand({ magazine: null, sending: true }))).toBe('firing');
    expect(canFire(beaming, inHand({ magazine: null, sending: true }))).toBe(true);
    expect(canFire(beaming, inHand({ magazine: null }))).toBe(false);
  });

  it('spends no round of a weapon without a magazine', () => {
    expect(fire(READY_WEAPON, inHand({ magazine: null }))).toEqual({
      ...READY_WEAPON,
      cooldown: 0.5,
    });
  });

  it('leaves the last round gone, not reloading: a reload is begun apart (`reload`)', () => {
    expect(fire(weapon({ magazine: { rounds: 1, loading: null } }), inHand()).magazine).toEqual({
      rounds: 0,
      loading: null,
    });
  });

  it('is refused, the very same record, in every state it may not fire in', () => {
    for (const kind of [
      'coolingDown',
      'reloading',
      'empty',
      'overheated',
      'putAway',
      'equipping',
      'unequipping',
    ]) {
      const [record, context] = ALL_KINDS[kind];

      expect(canFire(record, context)).toBe(false);
      expect(fire(record, context)).toBe(record);
    }
  });

  it('is never loaded in a switch, so it comes up at nothing, and never clicks dry', () => {
    const empty = weapon({ magazine: { rounds: 0, loading: null } });

    for (const switching of ['equipping', 'unequipping'] as const) {
      expect(loaded(weapon(), inHand({ switching }))).toBe(false);
      expect(outOfRounds(empty, inHand({ switching }))).toBe(false);
    }
    // Up again, it clicks dry, and reloads by itself.
    expect(outOfRounds(empty, inHand())).toBe(true);
  });

  it('empties its charge as it fires: the next is begun by a new press', () => {
    expect(fire(weapon({ charge: 0.49 }), inHand()).charge).toBeNull();
  });

  it('is refused while she is down, with a click kept for it', () => {
    const kept = weapon({ pending: 1 });

    expect(fire(kept, inHand({ held: false }))).toBe(kept);
  });
});

describe('ask', () => {
  it('keeps the shots the trigger asked of it, for when it may fire', () => {
    expect(ask(weapon(), 1, inHand())).toEqual({ ...READY_WEAPON, pending: 1 });
    expect(ask(weapon({ pending: 3 }), 2, inHand({ sending: true }))).toEqual({
      ...READY_WEAPON,
      pending: 2,
    });
    // Reloading or cooling down too: that is what it is kept for.
    for (const kind of ['coolingDown', 'reloading', 'empty']) {
      const [record, context] = ALL_KINDS[kind];

      expect(ask(record, 1, context).pending).toBe(1);
    }
  });

  it('is the very same record when it keeps as many already', () => {
    const kept = weapon({ pending: 1 });

    expect(ask(kept, 1, inHand())).toBe(kept);
  });

  it('is refused, the very same record, for one put away or with her down', () => {
    const [record, context] = ALL_KINDS.putAway;

    expect(ask(record, 1, context)).toBe(record);
  });

  it('is refused, the very same record, in a switch: a press then is lost', () => {
    for (const kind of ['equipping', 'unequipping']) {
      const [record, context] = ALL_KINDS[kind];

      expect(ask(record, 1, context)).toBe(record);
    }
  });
});

describe('holdCharge', () => {
  it('keeps how far it is charged, and lets it go', () => {
    expect(holdCharge(weapon(), 0.1, inHand())).toEqual({ ...READY_WEAPON, charge: 0.1 });
    expect(holdCharge(weapon({ charge: 0.1 }), null, inHand())).toEqual(READY_WEAPON);
  });

  it('is the very same record when it is charged as much already', () => {
    const charging = weapon({ charge: 0.1 });

    expect(holdCharge(charging, 0.1, inHand())).toBe(charging);
    expect(holdCharge(READY_WEAPON, null, inHand())).toBe(READY_WEAPON);
  });

  it('is refused, the very same record, put away or in a switch: nothing charges there', () => {
    for (const kind of ['putAway', 'equipping', 'unequipping']) {
      const [record, context] = ALL_KINDS[kind];

      expect(holdCharge(record, 0.1, context)).toBe(record);
    }
  });
});

describe('reload', () => {
  it('may begin in her hand with its magazine not full, ready or cooling down', () => {
    const half = { rounds: 1, loading: null };

    expect(canReload(weapon({ magazine: half }), inHand())).toBe(true);
    expect(canReload(weapon({ magazine: half, cooldown: 0.3 }), inHand())).toBe(true);
    expect(canReload(weapon({ magazine: { rounds: 0, loading: null } }), inHand())).toBe(true);
  });

  it('begins, its rounds as they are until it is full', () => {
    expect(reload(weapon({ magazine: { rounds: 1, loading: null } }), inHand())).toEqual({
      ...READY_WEAPON,
      magazine: { rounds: 1, loading: 0 },
    });
  });

  it('is refused full, reloading already, sending a salvo, put away, in a switch, or without a magazine', () => {
    const half = { rounds: 1, loading: null };
    const refused: [WeaponState, WeaponContext][] = [
      [weapon(), inHand()],
      [weapon({ magazine: { rounds: 1, loading: 0.3 } }), inHand()],
      [weapon({ magazine: half }), inHand({ sending: true })],
      [weapon({ magazine: half }), inHand({ held: false })],
      [weapon({ magazine: half }), inHand({ magazine: null })],
      [weapon({ magazine: half }), inHand({ switching: 'equipping' })],
      [weapon({ magazine: half }), inHand({ switching: 'unequipping' })],
    ];

    for (const [record, context] of refused) {
      expect(canReload(record, context)).toBe(false);
      expect(reload(record, context)).toBe(record);
    }
  });

  it('reads the magazine as tuned now: never more rounds than it holds', () => {
    const reloaded = reload(weapon({ magazine: { rounds: 3, loading: null } }), {
      ...inHand(),
      magazine: { ...TEST_MAGAZINE, rounds: 5 },
    });

    expect(reloaded.magazine).toEqual({ rounds: 3, loading: 0 });
    // Tuned to hold fewer than are left, it is full: nothing to reload.
    expect(
      canReload(
        weapon({ magazine: { rounds: 3, loading: null } }),
        inHand({ magazine: { ...TEST_MAGAZINE, rounds: 2 } }),
      ),
    ).toBe(false);
  });
});

describe('unequip', () => {
  it('calls its reload off, its rounds as they were, its cooldown running on', () => {
    expect(unequip(MID_FIGHT.a, inHand())).toEqual({
      ...MID_FIGHT.a,
      magazine: { rounds: 1, loading: null },
    });
  });

  it('drops a press kept for it, so it does not fire as it comes back', () => {
    expect(unequip(MID_FIGHT.b, inHand())).toEqual({ ...MID_FIGHT.b, pending: 0 });
  });

  it('drops its charge unfired, so it comes back empty', () => {
    expect(unequip(weapon({ charge: 0.3 }), inHand())).toEqual(READY_WEAPON);
  });

  it('is the very same record with nothing to let go of', () => {
    const idle = weapon({ cooldown: 0.4, magazine: { rounds: 1, loading: null } });

    expect(unequip(idle, inHand())).toBe(idle);
  });

  it('is refused for one not in her hand', () => {
    expect(unequip(MID_FIGHT.a, inHand({ held: false }))).toBe(MID_FIGHT.a);
  });
});

describe('unequipAll', () => {
  it('lets go of every weapon as she goes down: reloads called off, presses dropped', () => {
    const down = unequipAll(MID_FIGHT);

    expect(down.a).toEqual({ ...MID_FIGHT.a, magazine: { rounds: 1, loading: null } });
    expect(down.b).toEqual({ ...MID_FIGHT.b, pending: 0 });
  });

  it('drops a charge as she goes down: nothing fires', () => {
    expect(unequipAll(frozen({ a: weapon({ charge: 0.3 }) })).a).toEqual(READY_WEAPON);
  });
});

describe('refill', () => {
  it('fills every magazine, and leaves the cooldowns running', () => {
    const back = refill(MID_FIGHT);

    expect(Object.values(back).map(({ magazine }) => magazine)).toEqual([null, null]);
    expect(back.a.cooldown).toBe(MID_FIGHT.a.cooldown);
  });

  it('fills the spare rounds too, and leaves every weapon cold', () => {
    const back = refill(
      frozen({
        a: weapon({ magazine: { rounds: 0, loading: null, spare: 0 } }),
        laser: weapon({ cooldown: 0.02, heat: { level: 0.7, overheated: true } }),
      }),
    );

    expect(back.a.magazine).toBeNull();
    expect(back.laser).toEqual({ ...READY_WEAPON, cooldown: 0.02 });
  });
});

describe('a gun that handles (phase 9 of the weapon spec)', () => {
  const handlings = { a: TEST_HANDLING };
  /** Time passes for `weapons`, a step. */
  const later = (weapons: WeaponStates) =>
    update(weapons, { magazines: {}, heats: {}, handlings, beam: null, dt: STEP }).weapons;

  it('kicks as it fires: her aim up, and its spread grown, and a settled one kicked from none', () => {
    const kicked = recoil(frozen(weapon()), { tuning: TEST_HANDLING, roll: [1, 2, 0] });

    expect(kicked.handling?.up).toBe(TEST_HANDLING.vertical);
    expect(kicked.handling?.bloom).toBe(TEST_HANDLING.bloom);
    expect(recoil(kicked, { tuning: TEST_HANDLING, roll: [1, 3, 0] }).handling?.up).toBe(
      2 * TEST_HANDLING.vertical,
    );
  });

  it('gives back the very record when a shot leaves it settled', () => {
    const still = { ...TEST_HANDLING, vertical: 0, horizontal: 0, bloom: 0 };
    const ready = frozen(weapon());

    expect(recoil(ready, { tuning: still, roll: [1] })).toBe(ready);
  });

  it('comes back only once it has stopped firing: never while its cooldown runs', () => {
    const thrown = { up: 1, right: 0, bloom: 1 };
    const firing = frozen({ a: weapon({ cooldown: 2 * STEP, handling: thrown }) });

    // Its cooldown runs out in this step: it may fire in it, so nothing comes back yet.
    const ready = later(later(firing));
    expect(ready.a.cooldown).toBe(0);
    expect(ready.a.handling).toBe(thrown);

    // A step begun with it out, and not fired in: it comes back.
    const back = later(ready).a.handling;
    expect(back?.up).toBeCloseTo(1 - TEST_HANDLING.recovery * STEP);
    expect(back?.bloom).toBeCloseTo(1 - TEST_HANDLING.recovery * STEP);
  });

  it('comes back in her hand or not, and is settled once back: then the very same weapons', () => {
    let weapons: WeaponStates = frozen({
      a: weapon({ handling: { up: 0.5, right: 0, bloom: 0 } }),
    });
    for (let n = 0; n < 4; n++) {
      weapons = later(weapons);
    }

    // 0.5° at 10° a second: 3 steps.
    expect(weapons.a.handling).toBeNull();
    expect(later(weapons)).toBe(weapons);
  });

  it('settles a record whose weapon no longer handles', () => {
    const weapons = frozen({ a: weapon({ handling: { up: 1, right: 1, bloom: 1 } }) });

    expect(
      update(weapons, { magazines: {}, heats: {}, handlings: {}, beam: null, dt: STEP }).weapons.a
        .handling,
    ).toBeNull();
  });

  it('is settled as she comes back', () => {
    const back = refill(frozen({ a: weapon({ handling: { up: 2, right: -1, bloom: 1 } }) }));

    expect(back.a.handling).toBeNull();
  });
});

describe('spare rounds', () => {
  const reserve = inHand({ magazine: TEST_RESERVE });

  it('fires from the magazine, the spare rounds as they were', () => {
    expect(fire(weapon(), reserve).magazine).toEqual({
      rounds: TEST_RESERVE.rounds - 1,
      loading: null,
      spare: TEST_RESERVE.reserve,
    });
  });

  it('may reload while spare rounds are left, and is refused, the very same record, with none', () => {
    const some = weapon({ magazine: { rounds: 1, loading: null, spare: 1 } });
    const none = weapon({ magazine: { rounds: 1, loading: null, spare: 0 } });

    expect(canReload(some, reserve)).toBe(true);
    expect(canReload(none, reserve)).toBe(false);
    expect(reload(none, reserve)).toBe(none);
  });

  it('is still out of rounds with none to reload: a press clicks, and it never reloads by itself', () => {
    const spent = weapon({ magazine: { rounds: 0, loading: null, spare: 0 } });

    expect(outOfRounds(spent, reserve)).toBe(true);
    expect(canFire(spent, reserve)).toBe(false);
    expect(reload(spent, reserve)).toBe(spent);
  });

  it('takes what the magazine lacks from its spare rounds as the reload ends, or what is left', () => {
    const ending = (spare: number) =>
      frozen({
        a: weapon({ magazine: { rounds: 1, loading: TEST_RESERVE.reload - STEP, spare } }),
      });
    const magazines = { a: TEST_RESERVE };

    expect(
      update(ending(4), { magazines, heats: {}, handlings: {}, beam: null, dt: STEP }).weapons.a
        .magazine,
    ).toEqual({ rounds: FULL, loading: null, spare: 2 });
    expect(
      update(ending(1), { magazines, heats: {}, handlings: {}, beam: null, dt: STEP }).weapons.a
        .magazine,
    ).toEqual({ rounds: 2, loading: null, spare: 0 });
  });

  it('runs dry: a full magazine and its reserve fired, reloaded as it empties, and no more', () => {
    const magazines = { a: TEST_RESERVE };
    let weapons: WeaponStates = READY_WEAPONS;
    let fired = 0;

    for (let n = 0; n < 600; n++) {
      weapons = update(weapons, {
        magazines,
        heats: {},
        handlings: {},
        beam: null,
        dt: STEP,
      }).weapons;
      const now = weaponStateOf(weapons, 'a');
      const after = canFire(now, reserve) ? fire(now, reserve) : now;
      fired += after === now ? 0 : 1;
      weapons = setWeapon(
        weapons,
        'a',
        outOfRounds(after, reserve) ? reload(after, reserve) : after,
      );
    }

    expect(fired).toBe(FULL + (TEST_RESERVE.reserve ?? 0));
    expect(weapons.a.magazine).toEqual({ rounds: 0, loading: null, spare: 0 });
  });
});

describe('countDown', () => {
  it('takes a step off, and what is left under a millionth of a second is none', () => {
    expect(countDown(0.5, 0.1)).toBeCloseTo(0.4);
    expect(countDown(0.1 + 1e-7, 0.1)).toBe(0);
    expect(countDown(0, STEP)).toBe(0);
  });

  it('reaches 0 in the whole number of steps an interval is, not a step later', () => {
    // Counted with Math.max(0, …) a tenth of a second at 60 Hz stopped a hair over 0 after six
    // steps, and a weapon firing 600 a minute fired every seventh.
    for (const [interval, steps] of [
      [0.05, 3],
      [0.1, 6],
      [0.2, 12],
      [3, 180],
    ]) {
      let left = interval;
      let counted = 0;
      while (left > 0) {
        left = countDown(left, STEP);
        counted += 1;
      }

      expect(counted).toBe(steps);
    }
  });
});

describe('update', () => {
  const magazines = { a: TEST_MAGAZINE };

  it("counts every weapon's cooldown down, in her hand or not, and carries a reload on", () => {
    const { weapons, reloaded } = update(MID_FIGHT, {
      magazines,
      heats: {},
      handlings: {},
      beam: null,
      dt: 0.2,
    });

    expect(weapons.a.cooldown).toBeCloseTo(0.3);
    expect(weapons.a.magazine?.rounds).toBe(1);
    expect(weapons.a.magazine?.loading).toBeCloseTo(0.9);
    expect(weapons.b).toBe(MID_FIGHT.b);
    expect(reloaded).toBe(false);
  });

  it('fills a magazine once its reload time has run, and says so', () => {
    const almost = frozen({
      a: weapon({ magazine: { rounds: 1, loading: TEST_MAGAZINE.reload - STEP } }),
    });
    const { weapons, reloaded } = update(almost, {
      magazines,
      heats: {},
      handlings: {},
      beam: null,
      dt: STEP,
    });

    expect(weapons.a.magazine).toEqual({ rounds: FULL, loading: null });
    expect(reloaded).toBe(true);
  });

  it('is the same weapons when nothing is cooling down or reloading', () => {
    const ready = frozen({ b: MID_FIGHT.b });

    expect(
      update(ready, { magazines, heats: {}, handlings: {}, beam: null, dt: STEP }).weapons,
    ).toBe(ready);
    expect(
      update(READY_WEAPONS, { magazines, heats: {}, handlings: {}, beam: null, dt: STEP }).weapons,
    ).toBe(READY_WEAPONS);
  });

  it('heats the weapon whose beam was on through the last step, and cools every other', () => {
    const hot = frozen({
      laser: weapon({ heat: { level: 0.5, overheated: false } }),
      other: weapon({ heat: { level: 0.5, overheated: false } }),
    });
    const heats = { laser: TEST_HEAT, other: TEST_HEAT };

    const on = update(hot, {
      magazines: {},
      heats,
      handlings: {},
      beam: 'laser',
      dt: STEP,
    }).weapons;
    expect(on.laser.heat?.level).toBeCloseTo(0.5 + STEP / TEST_HEAT.beam);
    expect(on.other.heat?.level).toBeCloseTo(0.5 - STEP / TEST_HEAT.cool);

    const off = update(hot, { magazines: {}, heats, handlings: {}, beam: null, dt: STEP }).weapons;
    expect(off.laser.heat?.level).toBeCloseTo(0.5 - STEP / TEST_HEAT.cool);
  });

  it('says so in the step a weapon overheats, and only then', () => {
    const almost = frozen({
      laser: weapon({ heat: { level: 1 - STEP / TEST_HEAT.beam, overheated: false } }),
    });
    const params = {
      magazines: {},
      heats: { laser: TEST_HEAT },
      handlings: {},
      beam: 'laser',
      dt: STEP,
    };
    const once = update(almost, params);

    expect(once.overheated).toBe(true);
    expect(once.weapons.laser.heat).toEqual({ level: 1, overheated: true });
    expect(update(once.weapons, { ...params, beam: null }).overheated).toBe(false);
  });

  it('leaves alone a weapon without a heat, and is the same weapons when all are cold', () => {
    const cold = frozen({ laser: weapon(), b: MID_FIGHT.b });

    expect(
      update(cold, {
        magazines: {},
        heats: { laser: TEST_HEAT },
        handlings: {},
        beam: null,
        dt: STEP,
      }).weapons,
    ).toBe(cold);
    expect(
      update(cold, { magazines: {}, heats: {}, handlings: {}, beam: 'laser', dt: STEP }).weapons,
    ).toBe(cold);
  });
});

describe('a beam that heats', () => {
  it('is on for exactly its beam time held, off for exactly its cooling time, then on again while held', () => {
    const heats = { laser: TEST_HEAT };
    let weapons: WeaponStates = READY_WEAPONS;
    let on = false;
    const shown: boolean[] = [];

    for (let n = 0; n < 200; n++) {
      weapons = update(weapons, {
        magazines: {},
        heats,
        handlings: {},
        beam: on ? 'laser' : null,
        dt: STEP,
      }).weapons;
      const record = weaponStateOf(weapons, 'laser');
      const context = inHand({ magazine: null, interval: 0.05, sending: on });
      const was = on;
      on = canFire(record, context);
      if (on && !was) {
        weapons = setWeapon(weapons, 'laser', fire(record, context));
      }
      shown.push(on);
    }

    // Runs of the beam on and off, held all along.
    const runs: number[] = [];
    shown.forEach((each, n) =>
      n > 0 && each === shown[n - 1] ? (runs[runs.length - 1] += 1) : runs.push(1),
    );
    expect(runs.slice(0, 4)).toEqual([
      TEST_HEAT.beam / STEP,
      TEST_HEAT.cool / STEP,
      TEST_HEAT.beam / STEP,
      TEST_HEAT.cool / STEP,
    ]);
    expect(shown[0]).toBe(true);
  });
});

describe('a lifecycle', () => {
  it('fires each time it may, reloads as it runs empty, and fires again once full', () => {
    const context = inHand({ magazine: { rounds: 2, reload: 0.1 }, interval: 0.05 });
    const magazines = { a: context.magazine! };
    let weapons: WeaponStates = READY_WEAPONS;
    const phases: string[] = [];
    const step = (each: (record: WeaponState) => WeaponState) => {
      weapons = update(weapons, {
        magazines,
        heats: {},
        handlings: {},
        beam: null,
        dt: STEP,
      }).weapons;
      weapons = setWeapon(weapons, 'a', each(weaponStateOf(weapons, 'a')));
      phases.push(weaponPhase(weaponStateOf(weapons, 'a'), context));
    };
    const fireAndReloadWhenEmpty = (record: WeaponState) => {
      const fired = fire(record, context);

      return outOfRounds(fired, context) ? reload(fired, context) : fired;
    };

    for (let n = 0; n < 16; n++) {
      step(fireAndReloadWhenEmpty);
    }

    // Two shots three steps apart, then the reload (six steps), then fired again at once.
    expect(phases).toEqual([
      'coolingDown',
      'coolingDown',
      'coolingDown',
      'reloading',
      'reloading',
      'reloading',
      'reloading',
      'reloading',
      'reloading',
      'coolingDown',
      'coolingDown',
      'coolingDown',
      'reloading',
      'reloading',
      'reloading',
      'reloading',
    ]);
  });
});

describe('a record', () => {
  it('is its own: changing one weapon never changes another, nor the record it came from', () => {
    const shared: WeaponState = frozen({ ...READY_WEAPON });
    const two = frozen({ a: shared, b: shared });
    const fired = setWeapon(two, 'a', fire(shared, inHand()));

    expect(fired.b).toBe(shared);
    expect(two.a).toEqual(READY_WEAPON);
  });
});

describe('recharge', () => {
  const tuning = { rounds: 1, reload: 5 };
  const empty = weapon({ magazine: { rounds: 0, loading: null } });

  it('begins to fill an empty weapon, and leaves every other as it was', () => {
    const filling = recharge(empty, tuning);

    expect(filling.magazine).toEqual({ rounds: 0, loading: 0 });
    expect(recharge(filling, tuning)).toBe(filling);
    expect(recharge(READY_WEAPON, tuning)).toBe(READY_WEAPON);
    expect(recharge(empty, null)).toBe(empty);
    const dry = weapon({ magazine: { rounds: 0, loading: null, spare: 0 } });
    expect(recharge(dry, { ...tuning, reserve: 2 })).toBe(dry);
  });

  it('is not called off as the weapon is put away, where a reload is', () => {
    const filling = weapon({ magazine: { rounds: 0, loading: 2 } });
    const context = inHand({ magazine: tuning });

    expect(unequip(filling, { ...context, recharges: true })).toBe(filling);
    expect(unequip(filling, context).magazine).toEqual({ rounds: 0, loading: null });
  });
});

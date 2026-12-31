import { describe, expect, it } from 'vitest';
import { type Damage, damageEnemies, resolveDamage } from '@/modules/game/lib/damage';
import { createEnemies, createEnemyWorld, ENEMY, type Enemy } from '@/modules/game/lib/enemies';
import { everyKind, TEST_GUN, TEST_LEVEL, TEST_TUNING } from '@/modules/game/lib/fixtures';
import type { Vec3 } from '@/modules/game/lib/level';
import { playerId } from '@/modules/game/lib/seats';
import { freshVitals, isAlive, VITALS } from '@/modules/game/lib/vitals';

const SOLDIER = TEST_TUNING.enemies.enemyType1;
/** Her health in the fixtures. */
const FULL = TEST_TUNING.characters['test-player'].health;
/** What one of her shots takes off an enemy: her test gun's damage. */
const SHOT = TEST_GUN.tuning.damage;
const HER = playerId(0);
const at = (x: number, z: number): Vec3 => ({ x, y: 0, z });

/** The test level's enemies, every one a soldier at its full health, patrolling. */
const start = (): Enemy[] =>
  createEnemies(createEnemyWorld(TEST_LEVEL, everyKind(SOLDIER), 1)).slice(0, 2);
/** Her, up and no longer shielded. */
const exposed = { ...freshVitals(FULL), shield: 0 };

interface DamageOfParams {
  to: number;
  amount: number;
  kind?: Damage['kind'];
  from?: Vec3 | null;
}

function damageOf({ to, amount, kind = 'shot', from = at(-15, 5) }: DamageOfParams): Damage {
  return { to, amount, kind, from };
}

describe('damageEnemies', () => {
  it('takes its damage off, flashes the enemy, and sends it looking where it came from', () => {
    const { enemies, downed } = damageEnemies(start(), [damageOf({ to: 0, amount: SHOT })]);

    expect(enemies[0].health).toBe(SOLDIER.health - SHOT);
    expect(enemies[0].hurt).toBe(ENEMY.hurtFlash);
    expect(enemies[0].mood).toBe('search');
    expect(enemies[0].lastSeen).toEqual(at(-15, 5));
    expect(downed).toEqual([]);
  });

  it('takes all of what is on one enemy at once: one flash, one reaction', () => {
    const together = damageEnemies(start(), [
      damageOf({ to: 0, amount: 20, kind: 'blast' }),
      damageOf({ to: 0, amount: 10, kind: 'strike' }),
    ]).enemies[0];
    const alone = damageEnemies(start(), [damageOf({ to: 0, amount: 30 })]).enemies[0];

    expect(together).toEqual(alone);
  });

  it('downs an enemy once what it took adds up to its health, parts of points too', () => {
    const thirds = Array.from({ length: 3 * (SOLDIER.health / SHOT) }, () =>
      damageOf({ to: 0, amount: SHOT / 3, kind: 'blast' }),
    );
    const { enemies, downed } = damageEnemies(start(), thirds);

    expect(enemies[0]).toMatchObject({ health: 0, downFor: 0, windup: null, sliced: false });
    expect(downed).toEqual([enemies[0]]);
  });

  it('takes nothing off an enemy already down, so it is counted down once', () => {
    const { enemies } = damageEnemies(start(), [damageOf({ to: 0, amount: SOLDIER.health })]);
    const again = damageEnemies(enemies, [
      damageOf({ to: 0, amount: SHOT }),
      damageOf({ to: 0, amount: Infinity, kind: 'cut', from: null }),
    ]);

    expect(again.downed, 'a down enemy cannot go down again').toEqual([]);
    expect(again.enemies).toBe(enemies);
  });

  it('downs an enemy cut at once, whatever its health, marked as cut and with no flash', () => {
    const { enemies, downed } = damageEnemies(start(), [
      damageOf({ to: 1, amount: Infinity, kind: 'cut', from: null }),
    ]);

    expect(enemies[1]).toMatchObject({
      health: 0,
      downFor: 0,
      sliced: true,
      windup: null,
      hurt: 0,
    });
    expect(enemies[0]).toMatchObject({ health: SOLDIER.health, hurt: 0, downFor: null });
    expect(downed.map(({ id }) => id)).toEqual([1]);
  });

  it('names those it downs in their order, whatever order the damage came in', () => {
    const { downed } = damageEnemies(start(), [
      damageOf({ to: 1, amount: SOLDIER.health }),
      damageOf({ to: 0, amount: SOLDIER.health }),
    ]);

    expect(downed.map(({ id }) => id)).toEqual([0, 1]);
  });

  it('returns the same list when nothing lands: no damage, none on them, or none worth a point', () => {
    const enemies = start();

    expect(damageEnemies(enemies, []).enemies).toBe(enemies);
    expect(damageEnemies(enemies, [damageOf({ to: HER, amount: SHOT })]).enemies).toBe(enemies);
    expect(damageEnemies(enemies, [damageOf({ to: 7, amount: SHOT })]).enemies).toBe(enemies);
    expect(damageEnemies(enemies, [damageOf({ to: 0, amount: 0 })]).enemies).toBe(enemies);
  });
});

describe('resolveDamage', () => {
  it('takes what is on her off at once, and what is on the enemies off them', () => {
    const resolved = resolveDamage(
      { enemies: start(), vitals: exposed },
      {
        damages: [
          damageOf({ to: HER, amount: 30, kind: 'blast' }),
          damageOf({ to: 0, amount: 30, kind: 'blast' }),
          damageOf({ to: HER, amount: 10, kind: 'strike' }),
        ],
        untouchable: false,
        me: playerId(0),
      },
    );

    expect(resolved.vitals.health).toBe(FULL - 40);
    expect(resolved.vitals.hurt).toBe(VITALS.hurtFlash);
    expect(resolved.enemies[0].health).toBe(SOLDIER.health - 30);
  });

  it('takes nothing off her shielded, down or untouchable, and the enemies take theirs all the same', () => {
    const damages = [damageOf({ to: HER, amount: 30 }), damageOf({ to: 0, amount: SHOT })];
    const down = resolveDamage(
      { enemies: start(), vitals: exposed },
      { damages: [damageOf({ to: HER, amount: FULL })], untouchable: false, me: playerId(0) },
    ).vitals;

    expect(isAlive(down)).toBe(false);
    for (const vitals of [freshVitals(FULL), down]) {
      expect(
        resolveDamage(
          { enemies: start(), vitals },
          { damages, untouchable: false, me: playerId(0) },
        ).vitals,
      ).toBe(vitals);
    }
    const untouched = resolveDamage(
      { enemies: start(), vitals: exposed },
      { damages, untouchable: true, me: playerId(0) },
    );
    expect(untouched.vitals).toBe(exposed);
    expect(untouched.enemies[0].health).toBe(SOLDIER.health - SHOT);
  });

  it('applies each call once: two blasts in a step take both, one after the other', () => {
    const blast = [
      damageOf({ to: HER, amount: 30, kind: 'blast' }),
      damageOf({ to: 0, amount: 30, kind: 'blast' }),
    ];
    const first = resolveDamage(
      { enemies: start(), vitals: exposed },
      { damages: blast, untouchable: false, me: playerId(0) },
    );
    const second = resolveDamage(first, { damages: blast, untouchable: false, me: playerId(0) });

    expect(second.vitals.health).toBe(FULL - 60);
    expect(second.enemies[0].health).toBe(SOLDIER.health - 60);
    expect(second.downed).toEqual([]);
  });

  it("takes off her vitals only what is on her own id, and leaves the enemies another player's", () => {
    const enemies = start();
    const resolved = resolveDamage(
      { enemies, vitals: exposed },
      {
        damages: [
          damageOf({ to: playerId(1), amount: 30, kind: 'blast' }),
          damageOf({ to: HER, amount: 20, kind: 'blast' }),
        ],
        untouchable: false,
        me: playerId(1),
      },
    );

    expect(resolved.vitals.health).toBe(FULL - 30);
    expect(resolved.enemies).toBe(enemies);
  });
});

import type { CharacterTuning } from '@/modules/game/lib/character';
import type { DroneTuning } from '@/modules/game/lib/drones';
import type { EnemyTuning, EnemyTunings } from '@/modules/game/lib/enemies';
import type { EnemySounds } from '@/modules/game/lib/enemySounds';

/**
 * Everything the editor can change while the game runs, and the one table that says how: each
 * setting's label, its range and step, and a line on what it does. The sliders are drawn from
 * this table and the schema that checks a tuning (`infra/tuning.schema.ts`) is built from it, so
 * the two can't disagree about what a valid value is.
 */

/**
 * The character, the drones and the enemies. The enemies' group holds every type's settings
 * (`EnemyTunings`, one `EnemyTuning` per type of enemy, by its id), all with the same rows
 * (`TUNING_FIELDS.enemies`): a new type of enemy needs no new group. Its defaults are the
 * definitions' (`defaultTuning`, `lib/content.ts`; the shipped ones are `DEFAULT_TUNING`,
 * `infra/content.ts`).
 */
export interface Tuning {
  character: CharacterTuning;
  drones: DroneTuning;
  enemies: EnemyTunings;
  /**
   * What each type of enemy sounds like (`lib/enemySounds.ts`): picked in the editor, not
   * sliders, so it has no rows in `TUNING_FIELDS`.
   */
  enemySounds: EnemySounds;
}

/** The groups of sliders, each with its rows in `TUNING_FIELDS`. */
export type TuningGroup = 'character' | 'drones' | 'enemies';

/** One setting, as the editor shows it. */
export interface TuningField<K extends string = string> {
  key: K;
  label: string;
  /** What changing it does, in a few words. */
  hint: string;
  min: number;
  max: number;
  step: number;
  /** Shown after the value: `s` for seconds, `×` for a multiple… Empty for a plain count. */
  unit: string;
}

/** A row for every number of `T`, each keyed by its name: a group's table. */
export type Fields<T> = { [K in keyof T & string]: TuningField<K> }[keyof T & string][];

/** The settings of one type of enemy: every type has the same, each with its own values. */
const ENEMY_FIELDS: Fields<EnemyTuning> = [
  {
    key: 'share',
    label: 'How often',
    hint: 'Each enemy rolls its type as it spawns. At 2 here and 1 for the other type, two in three are this one; at 0, none.',
    min: 0,
    max: 10,
    step: 1,
    unit: '',
  },
  {
    key: 'maxHealth',
    label: 'Hits to take down',
    hint: 'Applies to enemies already up, too.',
    min: 1,
    max: 10,
    step: 1,
    unit: '',
  },
  {
    key: 'respawnDelay',
    label: 'Respawn time',
    hint: 'How long a downed enemy stays down.',
    min: 1,
    max: 30,
    step: 0.5,
    unit: 's',
  },
  {
    key: 'patrolSpeed',
    label: 'Patrol speed',
    hint: 'Walking their rounds.',
    min: 0.5,
    max: 6,
    step: 0.1,
    unit: 'm/s',
  },
  {
    key: 'chaseSpeed',
    label: 'Chase speed',
    hint: 'Running to fight or search. Faster than your run speed, and you can’t get away.',
    min: 0.5,
    max: 8,
    step: 0.1,
    unit: 'm/s',
  },
  {
    key: 'strafeSpeed',
    label: 'Strafe speed',
    hint: 'Side-stepping and backing off while they fight.',
    min: 0,
    max: 6,
    step: 0.1,
    unit: 'm/s',
  },
  {
    key: 'sightRange',
    label: 'Sight range',
    hint: 'How far away they can spot you.',
    min: 4,
    max: 40,
    step: 1,
    unit: 'm',
  },
  {
    key: 'fireInterval',
    label: 'Time between shots',
    hint: 'How long each enemy waits before it fires again.',
    min: 0.3,
    max: 6,
    step: 0.1,
    unit: 's',
  },
  {
    key: 'windup',
    label: 'Warning before a shot',
    hint: 'How long the eye flares white before the bolt leaves.',
    min: 0.1,
    max: 2,
    step: 0.05,
    unit: 's',
  },
  {
    key: 'volleyGap',
    label: 'Gap between turns',
    hint: 'After one of these fires, every other enemy waits this long before winding up.',
    min: 0,
    max: 3,
    step: 0.05,
    unit: 's',
  },
  {
    key: 'boltSpeed',
    label: 'Bolt speed',
    hint: 'Slower bolts are easier to dodge.',
    min: 5,
    max: 60,
    step: 1,
    unit: 'm/s',
  },
  {
    key: 'boltDamage',
    label: 'Bolt damage',
    hint: 'Health one bolt takes off you (out of 100). 0 makes you untouchable.',
    min: 0,
    max: 100,
    step: 5,
    unit: '',
  },
  {
    key: 'aimLead',
    label: 'Aim ahead',
    hint: 'How far ahead of you they aim while you move. 1 meets you if you keep going; 0 shoots where you are.',
    min: 0,
    max: 1,
    step: 0.05,
    unit: '×',
  },
  {
    key: 'height',
    label: 'Model height',
    hint: 'How tall their model is drawn. What your shots hit stays the same.',
    min: 1.2,
    max: 2.6,
    step: 0.05,
    unit: 'm',
  },
  {
    key: 'runFrom',
    label: 'Runs from',
    hint: 'Moving at least this fast they run; slower, they walk. Above the chase speed, they only walk.',
    min: 1,
    max: 8,
    step: 0.1,
    unit: 'm/s',
  },
  {
    key: 'stride',
    label: 'Walk stride',
    hint: 'Ground one loop of their walk covers. Lower it if the feet skate forward, raise it if they shuffle.',
    min: 0.5,
    max: 6,
    step: 0.1,
    unit: 'm',
  },
  {
    key: 'runStride',
    label: 'Run stride',
    hint: 'The same for their run.',
    min: 0.5,
    max: 6,
    step: 0.1,
    unit: 'm',
  },
  {
    key: 'turn',
    label: 'Turn the model',
    hint: 'For a model that faces sideways or backward when they walk.',
    min: 0,
    max: 270,
    step: 90,
    unit: '°',
  },
];

/**
 * The rows of each group. The enemies' are those of one type: each type has them all, so their
 * values are at `enemies.<type>.<key>`.
 */
export const TUNING_FIELDS: {
  character: Fields<CharacterTuning>;
  drones: Fields<DroneTuning>;
  enemies: Fields<EnemyTuning>;
} = {
  character: [
    {
      key: 'speed',
      label: 'Run speed',
      hint: 'How fast you move. Lower it to suit a walking animation.',
      min: 2,
      max: 12,
      step: 0.5,
      unit: 'm/s',
    },
    {
      key: 'runFrom',
      label: 'Runs from',
      hint: 'Moving at least this fast she runs; slower, she walks. Above your run speed, she only walks.',
      min: 1,
      max: 12,
      step: 0.5,
      unit: 'm/s',
    },
    {
      key: 'height',
      label: 'Height',
      hint: 'How tall the model is drawn. What can hit you stays the same.',
      min: 1.2,
      max: 2.6,
      step: 0.05,
      unit: 'm',
    },
    {
      key: 'stride',
      label: 'Walk stride',
      hint: 'Ground one loop of the walk covers. Lower it if the feet skate forward, raise it if they shuffle.',
      min: 0.5,
      max: 6,
      step: 0.1,
      unit: 'm',
    },
    {
      key: 'runStride',
      label: 'Run stride',
      hint: 'The same for the run.',
      min: 0.5,
      max: 6,
      step: 0.1,
      unit: 'm',
    },
    {
      key: 'backStride',
      label: 'Back stride',
      hint: 'The same for walking backward (S).',
      min: 0.5,
      max: 6,
      step: 0.1,
      unit: 'm',
    },
    {
      key: 'turn',
      label: 'Turn the model',
      hint: 'For a model that faces sideways or backward when you walk.',
      min: 0,
      max: 270,
      step: 90,
      unit: '°',
    },
  ],
  drones: [
    {
      key: 'count',
      label: 'Drones',
      hint: 'How many fly with you. Past four, they share the four routes.',
      min: 0,
      max: 12,
      step: 1,
      unit: '',
    },
    {
      key: 'orbitSpeed',
      label: 'Orbit speed',
      hint: 'How fast they circle you. 0 holds them still.',
      min: 0,
      max: 4,
      step: 0.1,
      unit: '×',
    },
    {
      key: 'orbitSize',
      label: 'Orbit size',
      hint: 'How far out they fly.',
      min: 1,
      max: 2,
      step: 0.1,
      unit: '×',
    },
    {
      key: 'range',
      label: 'Range',
      hint: 'How close an enemy must be before they shoot.',
      min: 4,
      max: 25,
      step: 1,
      unit: 'm',
    },
    {
      key: 'fireInterval',
      label: 'Time between shots',
      hint: 'How long each drone waits before it fires again.',
      min: 0.2,
      max: 6,
      step: 0.1,
      unit: 's',
    },
    {
      key: 'volleyGap',
      label: 'Gap between turns',
      hint: 'After any drone fires, the others wait this long. Lower it to let more fire at once.',
      min: 0,
      max: 2,
      step: 0.05,
      unit: 's',
    },
  ],
  enemies: ENEMY_FIELDS,
};

/** A value as the editor shows it: no more decimals than its step has, then the unit. */
export function formatSetting(field: TuningField, value: number): string {
  const decimals = (String(field.step).split('.')[1] ?? '').length;
  const text = value.toFixed(decimals);

  return field.unit === '' ? text : `${text} ${field.unit}`;
}

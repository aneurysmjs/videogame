import { CheckIcon } from 'lucide-react';
import { type FC, useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import type { Content } from '@/modules/game/lib/content';
import type { Tuning } from '@/modules/game/lib/tuning';
import { CHARACTER_STATS, characterCatalog } from '@/modules/loadout/lib/characterCatalog';
import { StatTable } from './StatTable';

interface CharacterPickerProps {
  /** Who may play: every character is offered, in its order. */
  content: Pick<Content, 'characters'>;
  /** What their numbers are read through: the tuning the game will play with. */
  tuning: Pick<Tuning, 'characters'>;
  /** The character picked now, by id. */
  value: string;
  /** Another character picked: it keeps no pick of its own, what holds it does. */
  onPick: (id: string) => void;
  /**
   * The id of the element that names the group (a heading over it), in place of its own legend,
   * so its name is shown once. Its legend, "Character", by default.
   */
  labelledBy?: string;
}

/**
 * The characters as radio cards: one of several is picked, so a radio group, not slots. Each card
 * is a label round its radio, the whole of it the target (a click or a tap on the numbers picks
 * too), with the character's name and numbers (`characterCatalog`, `StatTable`); the arrow keys
 * move between them and pick, as radios do. The picked card has a check, not only a colour. A
 * choice applies as it is made.
 */
export const CharacterPicker: FC<CharacterPickerProps> = ({
  content,
  tuning,
  value,
  onPick,
  labelledBy,
}) => {
  const { t } = useTranslation();
  const name = useId();
  const characters = useMemo(() => characterCatalog({ content, tuning }), [content, tuning]);

  return (
    <fieldset
      role="radiogroup"
      aria-labelledby={labelledBy}
      className="flex touch-manipulation flex-col gap-3"
    >
      {!labelledBy && (
        <legend className="mb-3 text-sm font-medium">{t('loadout.character.title')}</legend>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {characters.map(({ id, label, stats }) => {
          const checked = id === value;
          const labelId = `${name}-${id}`;
          const statsId = `${name}-${id}-stats`;

          return (
            <label
              key={id}
              className="flex min-h-11 cursor-pointer flex-col gap-3 rounded-xl border bg-card p-4 transition-colors select-none hover:border-foreground/30 has-checked:border-primary has-checked:bg-primary/5 has-[input:focus-visible]:ring-3 has-[input:focus-visible]:ring-ring/50"
            >
              <input
                type="radio"
                name={name}
                value={id}
                checked={checked}
                onChange={() => onPick(id)}
                aria-labelledby={labelId}
                aria-describedby={statsId}
                className="sr-only"
              />
              <span className="flex items-center justify-between gap-2">
                <span id={labelId} className="font-medium">
                  {label}
                </span>
                <span
                  aria-hidden
                  className={cn(
                    'grid size-5 shrink-0 place-items-center rounded-full border',
                    checked ? 'border-primary bg-primary text-primary-foreground' : 'border-input',
                  )}
                >
                  {checked && <CheckIcon className="size-3.5" strokeWidth={3} />}
                </span>
              </span>
              <div id={statsId}>
                <StatTable fields={CHARACTER_STATS} values={stats} />
              </div>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
};

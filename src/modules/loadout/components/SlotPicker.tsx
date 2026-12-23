import { ArrowLeftIcon, XIcon } from 'lucide-react';
import { Fragment, type ReactElement, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { MessageKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { removeFromSlot, type SlotRules, swapSlots } from '@/modules/game/lib/slots';
import { type Catalog, groupsOf, itemOf, type StatField } from '@/modules/loadout/lib/catalog';
import {
  chooseSlot,
  type PickProblem,
  pressItem,
  slotsOf,
  targetSlot,
} from '@/modules/loadout/lib/picker';
import { LetterTile } from './LetterTile';
import { StatTable } from './StatTable';

/** A group's name, and a line on what its items are. */
export interface GroupText {
  title: MessageKey;
  description: MessageKey;
}

/** The words a kind gives the picker, as keys of `src/locales/`: its slots' and its groups'. */
export interface PickerText<C extends string> {
  /** The slots' name: "Your weapons". */
  slots: MessageKey;
  /** A slot's name, by its `{{number}}` from 1: "Key {{number}}". */
  slot: MessageKey;
  /** Where the next item pressed goes, by the slot's `{{number}}`. */
  next: MessageKey;
  /** A slot's button that empties it, for its `{{item}}` and `{{number}}`. */
  remove: MessageKey;
  /**
   * A slot's button that moves its `{{item}}` up to the slot before, `{{number}}`: only where
   * places mean something (`ordered`), the one place it is drawn.
   */
  move?: MessageKey;
  groups: Readonly<Record<C, GroupText>>;
}

export interface SlotPickerProps<C extends string> {
  catalog: Catalog<C>;
  /** How the slots may be filled. */
  rules: SlotRules;
  /** What is in the slots now, by id, from the first. */
  picked: readonly string[];
  /** A change of the pick: the picker keeps none of its own. */
  onPick: (picked: readonly string[]) => void;
  /** The kind's stat table: each item's numbers are shown by its rows. */
  stats: readonly StatField[];
  text: PickerText<C>;
  /** What is wrong with the pick, worded for the player: none for one that may be played. */
  problems: readonly PickProblem[];
  /**
   * Each card shows its item's first letter on a tile beside its name, as a character without a
   * portrait has: for a kind with no pictures yet (her drones). None by default (her weapons).
   */
  letterTiles?: boolean;
}

/**
 * Slots filled from a catalog, knowing nothing of what its items are: her weapons on her keys, her
 * drones in their slots, each under its own rules (a character is one of several: `CharacterPicker`).
 *
 * - **The slots** are a radio group: the one checked is where the next item pressed goes
 *   (`targetSlot`: the one chosen, else the first empty, else the last). A click, a tap or the
 *   arrow keys choose one; its × button empties it, its ← button moves its item up a slot, where
 *   places mean something.
 * - **The catalog** is a card per item, in its groups, each with its numbers (and what it does, and
 *   its letter, for a kind that gives them: `lines`, `letterTiles`). A press anywhere on
 *   one (a click, a tap, Enter or Space on its button) puts it in the target slot; where each item
 *   is in one slot, a second press takes it out, unless a slot was chosen (it then moves there).
 * - **A status line** says where the next item goes, or what is wrong with the pick; a screen
 *   reader hears each change.
 */
export function SlotPicker<C extends string>({
  catalog,
  rules,
  picked,
  onPick,
  stats,
  text,
  problems,
  letterTiles = false,
}: SlotPickerProps<C>): ReactElement {
  const { t, i18n } = useTranslation();
  const name = useId();
  const statusId = useId();
  const [chosen, setChosen] = useState<number | null>(null);
  const slotInputs = useRef<(HTMLInputElement | null)[]>([]);
  const groups = useMemo(() => groupsOf(catalog), [catalog]);
  const list = useMemo(
    () => new Intl.ListFormat(i18n.language, { type: 'conjunction' }),
    [i18n.language],
  );
  const target = targetSlot(picked, { rules, chosen });

  /** Every edit lets go of the slot chosen: the next item goes to the first empty slot again. */
  const edit = (next: readonly string[]) => {
    setChosen(null);
    if (next !== picked) {
      onPick(next);
    }
  };
  const labelOf = (id: string) => itemOf(catalog, id)?.label ?? id;
  const empty = (slot: number) => {
    // Its × button goes with its item: the slot itself keeps the focus.
    slotInputs.current[slot]?.focus();
    edit(removeFromSlot(picked, slot));
  };

  return (
    <div className="flex touch-manipulation flex-col gap-8">
      <fieldset aria-describedby={statusId} className="flex flex-col gap-3">
        <legend className="mb-3 text-sm font-medium">{t(text.slots)}</legend>
        <ol className="grid gap-2 sm:grid-cols-2">
          {Array.from({ length: rules.max }, (_, slot) => {
            const id = picked[slot];
            const label = id === undefined ? null : labelOf(id);

            return (
              <li
                key={slot}
                className="flex items-center gap-1 rounded-xl border bg-card p-1 transition-colors has-checked:border-primary has-checked:bg-primary/5 has-[input:focus-visible]:ring-3 has-[input:focus-visible]:ring-ring/50"
              >
                <label
                  className={cn(
                    'flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg px-3',
                    slot <= picked.length ? 'cursor-pointer hover:bg-muted' : 'opacity-60',
                  )}
                >
                  <input
                    ref={(input) => {
                      slotInputs.current[slot] = input;
                    }}
                    type="radio"
                    name={name}
                    checked={slot === target}
                    // Slots fill with no gaps: an empty one past the first is never the target.
                    disabled={slot > picked.length}
                    onChange={() => setChosen(chooseSlot(picked, { slot }))}
                    className="sr-only"
                  />
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {t(text.slot, { number: slot + 1 })}
                  </span>{' '}
                  <span className={cn('truncate', label ? 'font-medium' : 'text-muted-foreground')}>
                    {label ?? t('loadout.picker.empty')}
                  </span>
                </label>
                {label && slot > 0 && rules.ordered && text.move && (
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    className="size-11"
                    aria-label={t(text.move, { item: label, number: slot })}
                    onClick={() => edit(swapSlots(picked, { rules, slots: [slot - 1, slot] }))}
                  >
                    <ArrowLeftIcon aria-hidden />
                  </Button>
                )}
                {label && (
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    className="size-11"
                    aria-label={t(text.remove, { item: label, number: slot + 1 })}
                    onClick={() => empty(slot)}
                  >
                    <XIcon aria-hidden />
                  </Button>
                )}
              </li>
            );
          })}
        </ol>
        <div id={statusId} role="status" className="min-h-5 text-sm">
          {problems.length > 0 ? (
            <ul className="flex flex-col gap-1 text-destructive">
              {problems.map((problem) => (
                <li key={`${problem.message}:${problem.items.join(',')}`}>
                  {t(problem.message, { count: problem.count, items: list.format(problem.items) })}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">{t(text.next, { number: target + 1 })}</p>
          )}
        </div>
      </fieldset>

      {groups.map(({ category, items }) => {
        const groupId = `${name}-${category}`;
        const { title, description } = text.groups[category];

        return (
          <section key={category} aria-labelledby={groupId} className="flex flex-col gap-3">
            <div className="flex flex-col gap-0.5">
              <h3 id={groupId} className="text-sm font-medium">
                {t(title)}
              </h3>
              <p className="text-sm text-pretty text-muted-foreground">{t(description)}</p>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((item) => {
                const inSlots = slotsOf(picked, item.id);
                const carried = inSlots.length > 0;

                const card = (
                  <>
                    <button
                      type="button"
                      // A toggle where an item is in one slot at most; her drones' slots take more.
                      aria-pressed={rules.distinct ? carried : undefined}
                      onClick={() => edit(pressItem(picked, { item: item.id, rules, chosen }))}
                      className="flex min-h-6 items-start justify-between gap-2 text-left font-medium outline-none after:absolute after:inset-0 after:rounded-xl"
                    >
                      <span>{item.label}</span>
                      {/* Spaces between, not in, the parts: a screen reader hears "Laser Key 2". */}
                      {carried && ' '}
                      {carried && (
                        <span className="flex flex-wrap justify-end gap-1">
                          {inSlots.map((slot, at) => (
                            <Fragment key={slot}>
                              {at > 0 && ' '}
                              <Badge>{t(text.slot, { number: slot + 1 })}</Badge>
                            </Fragment>
                          ))}
                        </span>
                      )}
                    </button>
                    <StatTable fields={stats} values={item.stats} />
                    {item.lines && item.lines.length > 0 && (
                      <ul className="flex flex-col gap-1 border-t pt-3 text-sm text-pretty text-muted-foreground">
                        {item.lines.map((line, at) => (
                          <li key={`${at}:${line}`}>{t(line)}</li>
                        ))}
                      </ul>
                    )}
                  </>
                );

                return (
                  <li
                    key={item.id}
                    data-carried={carried || undefined}
                    className="relative flex flex-col gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-foreground/30 has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50 data-carried:border-primary data-carried:bg-primary/5"
                  >
                    {letterTiles ? (
                      // Its letter beside the rest, as tall as a character's card has it.
                      <div className="flex gap-4">
                        <LetterTile
                          label={item.label}
                          className="h-24 shrink-0 rounded-md text-2xl"
                        />
                        <div className="flex min-w-0 flex-1 flex-col gap-3">{card}</div>
                      </div>
                    ) : (
                      card
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

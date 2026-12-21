import type { FC } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import type { CatalogItem, StatField } from '@/modules/loadout/lib/catalog';

interface StatTableProps {
  /** The kind's rows, in order (`WEAPON_STATS`). */
  fields: readonly StatField[];
  /** The item's numbers, by the rows' keys: a row it has none for is left out. */
  values: CatalogItem['stats'];
  className?: string;
}

/**
 * An item's numbers, as a list of names and values: each row of its kind's table it has a number
 * for, in the player's language and digits, with its unit.
 */
export const StatTable: FC<StatTableProps> = ({ fields, values, className }) => {
  const { t, i18n } = useTranslation();

  return (
    <dl className={cn('grid gap-1 text-sm', className)}>
      {fields.map(({ key, label, unit, digits }) => {
        const value = values[key];
        if (value === undefined) {
          return null;
        }
        const number = value.toLocaleString(i18n.language, { maximumFractionDigits: digits });

        return (
          <div key={key} className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">{t(label)}</dt>
            <dd className="font-medium tabular-nums">
              {unit ? `${number}\u00a0${t(unit)}` : number}
            </dd>
          </div>
        );
      })}
    </dl>
  );
};

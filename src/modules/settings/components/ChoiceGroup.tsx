import type { LucideIcon } from 'lucide-react';
import type { ReactElement } from 'react';
import { cn } from '@/lib/utils';

/** One choice: its value, its label, and optionally an icon and the language the label is in. */
export interface Choice<Value extends string> {
  value: Value;
  label: string;
  icon?: LucideIcon;
  /** The label's language, when it is not the page's, so a screen reader says it right. */
  lang?: string;
}

export interface ChoiceGroupProps<Value extends string> {
  /** Shared by the radios, so the keyboard's arrows move between them. */
  name: string;
  /** The id of the element that names the group. */
  labelledBy: string;
  /** The id of a hint about the group, if it has one. */
  describedBy?: string;
  choices: readonly Choice<Value>[];
  value: Value;
  onChange: (value: Value) => void;
  className?: string;
}

/**
 * One choice of a few, all in view: native radios drawn as pills, so a click, a tap or the arrow
 * keys choose at once and a screen reader hears a radio group. The choice applies as it is made.
 */
export function ChoiceGroup<Value extends string>({
  name,
  labelledBy,
  describedBy,
  choices,
  value,
  onChange,
  className,
}: ChoiceGroupProps<Value>): ReactElement {
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      className={cn('flex flex-wrap gap-2', className)}
    >
      {choices.map(({ value: choice, label, icon: Icon, lang }) => (
        <label key={choice} className="relative">
          <input
            type="radio"
            name={name}
            value={choice}
            checked={choice === value}
            onChange={() => onChange(choice)}
            className="peer sr-only"
          />
          <span
            lang={lang}
            className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm text-muted-foreground transition-colors select-none peer-checked:border-foreground peer-checked:bg-muted peer-checked:font-medium peer-checked:text-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring hover:text-foreground"
          >
            {Icon && <Icon aria-hidden className="size-4 shrink-0" />}
            {label}
          </span>
        </label>
      ))}
    </div>
  );
}

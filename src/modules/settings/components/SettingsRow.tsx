import type { FC, PropsWithChildren, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface SettingsRowProps {
  /** What the setting is: plain text, or an element with the id its control is labelled by. */
  label: ReactNode;
  description?: ReactNode;
  /** A value or a button, beside the label from small screens up. */
  action?: ReactNode;
  className?: string;
}

/**
 * One setting: its label and description, then what it is set to or the button that changes it.
 * Anything wider, such as a set of choices, goes under them as `children`.
 */
export const SettingsRow: FC<PropsWithChildren<SettingsRowProps>> = ({
  label,
  description,
  action,
  className,
  children,
}) => (
  <div className={cn('flex flex-col gap-4 px-4 py-4', className)}>
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0 space-y-1">
        <div className="text-sm font-medium">{label}</div>
        {description && (
          <div className="text-sm leading-relaxed text-muted-foreground">{description}</div>
        )}
      </div>
      {action && <div className="min-w-0 text-sm sm:shrink-0 sm:text-right">{action}</div>}
    </div>
    {children}
  </div>
);

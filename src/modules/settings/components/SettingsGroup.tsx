import { type FC, type PropsWithChildren, useId } from 'react';
import { cn } from '@/lib/utils';

export interface SettingsGroupProps {
  title: string;
  className?: string;
}

/** A titled set of related settings, one row each, in one frame. */
export const SettingsGroup: FC<PropsWithChildren<SettingsGroupProps>> = ({
  title,
  className,
  children,
}) => {
  const titleId = useId();

  return (
    <section aria-labelledby={titleId} className={cn('space-y-3', className)}>
      <h3 id={titleId} className="text-base font-medium">
        {title}
      </h3>
      <div className="divide-y rounded-xl border">{children}</div>
    </section>
  );
};

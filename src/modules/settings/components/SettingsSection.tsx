import type { FC, PropsWithChildren } from 'react';

export interface SettingsSectionProps {
  title: string;
  description?: string;
}

/** One settings section, under its own heading: what the settings' list opened. */
export const SettingsSection: FC<PropsWithChildren<SettingsSectionProps>> = ({
  title,
  description,
  children,
}) => (
  <div className="flex flex-col gap-8">
    <header className="space-y-1">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      {description && <p className="text-sm text-muted-foreground">{description}</p>}
    </header>
    {children}
  </div>
);

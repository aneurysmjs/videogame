import type { FC, PropsWithChildren } from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsNav } from './SettingsNav';

/**
 * Settings: the list of sections down the left from medium screens up, across the top on phones,
 * and the open section beside or under it. The page's own scroller (the shell's `main`) scrolls it.
 */
export const SettingsLayout: FC<PropsWithChildren> = ({ children }) => {
  const { t } = useTranslation();

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-6 md:flex-row md:gap-10 md:py-10">
      <div className="flex shrink-0 flex-col gap-3 md:w-48">
        <h1 className="text-2xl font-semibold tracking-tight">{t('settings.title')}</h1>
        <SettingsNav className="-mx-3 md:mx-0" />
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
};

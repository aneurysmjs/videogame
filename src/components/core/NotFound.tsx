import type { FC } from 'react';
import { useTranslation } from 'react-i18next';

export const NotFound: FC = () => {
  const { t } = useTranslation();

  return (
    <div className="flex h-full items-center justify-center">
      <div className="text-center">
        <h1 className="mb-4 text-6xl font-bold">404</h1>
        <p className="mb-6 text-muted-foreground">{t('app.not_found')}</p>
      </div>
    </div>
  );
};

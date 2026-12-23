import type { FC } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { SignInButton } from '@/modules/auth/components/SignInButton';
import { useAdminStatus } from '@/modules/auth/hooks/useAdminStatus';
import { Workbench } from '@/modules/studio/components/Workbench';
import { useStudioTranslation } from '@/modules/studio/hooks/useStudioTranslation';
import { saveChanges, savePortrait } from '@/modules/studio/infra/contentSave';

/**
 * Save to project: writes the changed definitions into their files through the dev server. Only
 * under `pnpm dev`: in a build this is `undefined` and none of it (the route included) is in the
 * bundle. The editor's draft is left alone: the workbench does not work on it.
 */
const saveToProject = import.meta.env.DEV ? saveChanges : undefined;
/** The Fit tab's portraits, the same way: outside `pnpm dev`, its Portrait button downloads. */
const savePortraitToProject = import.meta.env.DEV ? savePortrait : undefined;

/**
 * `/workbench`, for the admin only, as the editor is: a spinner while it is not yet known who
 * this is or whether they are the admin, the workbench for the admin, and a line for anyone else.
 */
export const WorkbenchPage: FC = () => {
  const { state } = useAuth();
  const { isAdmin, pending } = useAdminStatus();
  const { t } = useStudioTranslation();

  if (state.status === 'loading' || pending) {
    return (
      <div className="grid place-items-center">
        <Spinner />
      </div>
    );
  }

  if (state.status === 'signed-in' && isAdmin) {
    return <Workbench onSave={saveToProject} onSavePortrait={savePortraitToProject} />;
  }

  return (
    <div className="grid place-items-center p-6">
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">
        <h1 className="text-lg font-semibold">{t('workbench.admin_only')}</h1>
        <p className="text-sm text-muted-foreground">
          {state.status === 'signed-in'
            ? t('workbench.admin_only_signed_in')
            : t('workbench.admin_only_signed_out')}
        </p>
        {state.status !== 'signed-in' && <SignInButton />}
      </div>
    </div>
  );
};

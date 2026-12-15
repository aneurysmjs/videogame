import { type FC, type FormEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import type { MessageKey } from '@/lib/i18n';
import { useAccount } from '@/modules/auth/hooks/useAccount';
import { type HandleRefusal, useHandle } from '@/modules/auth/hooks/useHandle';
import { HANDLE_MAX_LENGTH, parseHandle } from '@/modules/auth/lib/handle';
import { SettingsRow } from './SettingsRow';

/** What the player is told when a name was not kept. */
const REFUSAL_KEYS: Record<HandleRefusal, MessageKey> = {
  taken: 'settings.account.handle_taken',
  refused: 'settings.account.handle_refused',
  failed: 'settings.account.handle_failed',
};

/**
 * The name the player is shown by on the leaderboard: picked, changed or let go of here, and kept
 * on their account. Without one, the board shows them as anonymous. Only where there is an API, the
 * board's keeper: the account page leaves it out otherwise.
 */
export const HandleSetting: FC = () => {
  const { t } = useTranslation();
  const account = useAccount();
  const change = useHandle();
  const inputId = useId();
  const errorId = useId();
  // What the player is typing; null until they type, the name kept showing meanwhile.
  const [typed, setTyped] = useState<string | null>(null);
  const kept = account.data?.handle ?? null;
  const value = typed ?? kept ?? '';
  const handle = parseHandle(value);
  const misshapen = typed !== null && typed.trim() !== '' && handle === null;
  const ready = account.data !== undefined && !change.busy;
  const error = misshapen
    ? t('settings.account.handle_rule')
    : change.refusal && t(REFUSAL_KEYS[change.refusal]);

  const save = async (event: FormEvent) => {
    event.preventDefault();

    if (handle === null || handle === kept || !(await change.save(handle))) {
      return;
    }
    setTyped(null);
    toast.success(t('settings.account.handle_saved'));
  };

  const letGo = async () => {
    if (await change.clear()) {
      setTyped(null);
      toast.success(t('settings.account.handle_removed'));
    }
  };

  return (
    <SettingsRow
      label={<label htmlFor={inputId}>{t('settings.account.handle')}</label>}
      description={t('settings.account.handle_hint')}
    >
      <form onSubmit={(event) => void save(event)} className="flex flex-col gap-2">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id={inputId}
            value={value}
            onChange={(event) => {
              setTyped(event.target.value);
              change.reset();
            }}
            placeholder={t('board.anonymous')}
            maxLength={HANDLE_MAX_LENGTH}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            disabled={!ready}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            className="sm:max-w-64"
          />
          <Button type="submit" size="sm" disabled={!ready || handle === null || handle === kept}>
            {t('settings.account.handle_save')}
          </Button>
          {kept !== null && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!ready}
              onClick={() => void letGo()}
            >
              {t('settings.account.handle_remove')}
            </Button>
          )}
        </div>
        {error && <FieldError id={errorId}>{error}</FieldError>}
      </form>
    </SettingsRow>
  );
};

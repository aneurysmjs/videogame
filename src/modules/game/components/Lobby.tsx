import { LogInIcon, PlusIcon } from 'lucide-react';
import { type FC, type FormEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { CONTENT } from '@/modules/game/infra/content';
import type { Loadout } from '@/modules/game/lib/content';
import { weaponSlots } from '@/modules/game/lib/hud';
import { characterOf } from '@/modules/game/lib/loadout';
import { typedRoomCode } from '@/modules/game/lib/onlineClient/roomLink';

interface LobbyProps {
  /** The code in the field at first: the one a link carried, when it was not one. */
  initialCode?: string;
  /** What she plays with in the match she starts or joins. */
  loadout: Loadout;
  /** Pick another: the page shows the screen for it. */
  onChangeLoadout: () => void;
  onCreate: () => void;
  /** Join the room `code`, put in capitals. */
  onJoin: (code: string) => void;
}

/**
 * Where an online match starts: make a room, or join one by its code. A code is put in capitals
 * before it is sent, and one of the wrong shape is refused here; one of the right shape that no
 * room has is the server's to refuse. What she plays with is said first, with the way to change it:
 * nothing changes it once a match has started. Nothing is asked of the API until a button is pressed.
 */
export const Lobby: FC<LobbyProps> = ({
  initialCode = '',
  loadout,
  onChangeLoadout,
  onCreate,
  onJoin,
}) => {
  const { t, i18n } = useTranslation();
  const loadoutId = useId();
  const inputId = useId();
  const hintId = useId();
  const errorId = useId();
  const [typed, setTyped] = useState(initialCode);
  /** Whether Join was pressed with a code of the wrong shape: said until it is typed again. */
  const [refused, setRefused] = useState(initialCode !== '' && typedRoomCode(initialCode) === null);

  const join = (event: FormEvent) => {
    event.preventDefault();
    const code = typedRoomCode(typed);
    if (code === null) {
      setRefused(true);
      return;
    }
    onJoin(code);
  };

  const list = new Intl.ListFormat(i18n.language, { type: 'conjunction' });
  const weapons = list.format(weaponSlots(CONTENT, loadout).map(({ label }) => label));
  // Each type once, with how many she flies past one, as the loadout's screen says them.
  const drones = list.format(
    CONTENT.drones.flatMap(({ id, label }) => {
      const count = loadout.drones.filter((each) => each === id).length;

      return count === 0
        ? []
        : [count > 1 ? `${label}\u00a0×${count.toLocaleString(i18n.language)}` : label];
    }),
  );

  return (
    <div className="grid place-items-center p-6">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h1 className="text-lg font-semibold">{t('online.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('online.intro')}</p>
        </div>

        <section aria-labelledby={loadoutId} className="flex flex-col gap-2 rounded-lg border p-3">
          <div className="flex items-center justify-between gap-2">
            <h2 id={loadoutId} className="text-sm font-medium">
              {t('online.loadout')}
            </h2>
            <Button size="sm" variant="outline" onClick={onChangeLoadout}>
              {t('online.change_loadout')}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            {t('loadout.setup.playing', {
              character: characterOf(CONTENT, loadout.character).label,
              items: weapons,
            })}
            {drones !== '' && ` ${t('loadout.setup.drones', { items: drones })}`}
          </p>
        </section>

        <Button onClick={onCreate}>
          <PlusIcon />
          {t('online.create')}
        </Button>

        <form onSubmit={join} className="flex flex-col gap-2">
          <label htmlFor={inputId} className="text-sm font-medium">
            {t('online.code')}
          </label>
          <div className="flex gap-2">
            <Input
              id={inputId}
              value={typed}
              onChange={(event) => {
                setTyped(event.target.value);
                setRefused(false);
              }}
              maxLength={12}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              aria-invalid={refused ? true : undefined}
              aria-describedby={refused ? errorId : hintId}
              className="font-mono uppercase"
            />
            <Button type="submit" variant="outline" disabled={typed.trim() === ''}>
              <LogInIcon />
              {t('online.join')}
            </Button>
          </div>
          {refused ? (
            <FieldError id={errorId}>{t('online.code_invalid')}</FieldError>
          ) : (
            <p id={hintId} className="text-xs text-muted-foreground">
              {t('online.code_hint')}
            </p>
          )}
        </form>
      </div>
    </div>
  );
};

import type { FC, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import type { WeaponSlot } from '@/modules/game/lib/hud';

interface ControlsListProps {
  /**
   * Her weapons on their keys, as the game plays them (`weaponSlots`): the keys listed are hers,
   * Q only with two or more, and the salvo, the throw, the plant (and F, which sets it off), the
   * charged shot, the scope and the beam only on the keys of weapons she carries.
   */
  slots: readonly WeaponSlot[];
  className?: string;
}

interface KeyProps {
  children: string;
}

const Key: FC<KeyProps> = ({ children }) => (
  <kbd className="inline-flex min-w-6 items-center justify-center rounded border border-border bg-muted px-1.5 font-mono text-xs">
    {children}
  </kbd>
);

interface RowProps {
  keys: ReactNode;
  children: string;
}

/** A key, or keys, and what they do: a term of the list and its meaning, in its two columns. */
const Row: FC<RowProps> = ({ keys, children }) => (
  <div className="contents">
    <dt className="flex gap-1">{keys}</dt>
    <dd className="text-muted-foreground">{children}</dd>
  </div>
);

/**
 * The keys of the game and what each does, for the loadout played, then a few tips: what the Help
 * panel shows (`HelpMenu`), and the workbench Arena's hint (`ControlsHint`). The keys in one
 * column, what they do in the next.
 */
export const ControlsList: FC<ControlsListProps> = ({ slots, className }) => {
  const { t } = useTranslation();
  const salvo = slots.find((slot) => slot.salvo);
  const thrown = slots.find((slot) => slot.throws);
  const planted = slots.find((slot) => slot.fires === 'planted');
  const beam = slots.find((slot) => slot.fires === 'beam');
  const charged = slots.find((slot) => slot.charges);
  const scoped = slots.filter((slot) => slot.scoped);

  return (
    <div className={cn('flex flex-col gap-3 text-sm', className)}>
      <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-2">
        <Row
          keys={
            <>
              <Key>W</Key>
              <Key>S</Key>
            </>
          }
        >
          {t('game.controls.walk')}
        </Row>
        <Row
          keys={
            <>
              <Key>A</Key>
              <Key>D</Key>
            </>
          }
        >
          {t('game.controls.strafe')}
        </Row>
        <Row keys={<Key>Shift</Key>}>{t('game.controls.run')}</Row>
        <Row keys={<Key>{t('game.controls.key_mouse')}</Key>}>{t('game.controls.look')}</Row>
        <Row keys={<Key>Space</Key>}>{t('game.controls.jump')}</Row>
        <Row keys={<Key>{t('game.controls.key_click')}</Key>}>{t('game.controls.shoot')}</Row>
        <Row
          keys={slots.map(({ key }) => (
            <Key key={key}>{String(key)}</Key>
          ))}
        >
          {t('game.controls.switch')}
        </Row>
        {slots.length > 1 && <Row keys={<Key>Q</Key>}>{t('game.controls.swap')}</Row>}
        {salvo && (
          <Row
            keys={
              <>
                <Key>{String(salvo.key)}</Key>
                <Key>{t('game.controls.key_click')}</Key>
              </>
            }
          >
            {t('game.controls.salvo')}
          </Row>
        )}
        {thrown && (
          <Row
            keys={
              <>
                <Key>{String(thrown.key)}</Key>
                <Key>{t('game.controls.key_click')}</Key>
              </>
            }
          >
            {t('game.controls.throw')}
          </Row>
        )}
        {planted && (
          <>
            <Row
              keys={
                <>
                  <Key>{String(planted.key)}</Key>
                  <Key>{t('game.controls.key_click')}</Key>
                </>
              }
            >
              {t('game.controls.plant')}
            </Row>
            <Row keys={<Key>F</Key>}>{t('game.controls.detonate')}</Row>
          </>
        )}
        {charged && (
          <Row
            keys={
              <>
                <Key>{String(charged.key)}</Key>
                <Key>{t('game.controls.key_click')}</Key>
              </>
            }
          >
            {t('game.controls.charge')}
          </Row>
        )}
        {scoped.length > 0 && (
          <Row
            keys={
              <>
                {scoped.map(({ key }) => (
                  <Key key={key}>{String(key)}</Key>
                ))}
                <Key>{t('game.controls.key_right_click')}</Key>
              </>
            }
          >
            {t('game.controls.scope')}
          </Row>
        )}
        <Row keys={<Key>R</Key>}>{t('game.controls.reload')}</Row>
        {beam && (
          <Row
            keys={
              <>
                <Key>{String(beam.key)}</Key>
                <Key>{t('game.controls.key_click')}</Key>
              </>
            }
          >
            {t('game.controls.laser')}
          </Row>
        )}
        <Row
          keys={
            <>
              <Key>←</Key>
              <Key>→</Key>
            </>
          }
        >
          {t('game.controls.turn')}
        </Row>
        <Row keys={<Key>Esc</Key>}>{t('game.controls.pause')}</Row>
      </dl>
      <p className="text-xs text-pretty text-muted-foreground">{t('game.controls.tips')}</p>
    </div>
  );
};

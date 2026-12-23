import type { FC, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { WeaponSlot } from '@/modules/game/lib/hud';

interface ControlsHintProps {
  /** Whether the game has the mouse (the pointer locked to it). Without it, nothing aims. */
  playing: boolean;
  /**
   * Her weapons on their keys, as the game plays them (`weaponSlots`): the keys listed are hers,
   * Q only with two or more, and the salvo, the charged shot and the beam only on the key of a
   * weapon she carries.
   */
  slots: readonly WeaponSlot[];
  onPlay: () => void;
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

const Row: FC<RowProps> = ({ keys, children }) => (
  <div className="flex items-center gap-2">
    <span className="flex gap-1">{keys}</span>
    <span className="text-muted-foreground">{children}</span>
  </div>
);

export const ControlsHint: FC<ControlsHintProps> = ({ playing, slots, onPlay, className }) => {
  const { t } = useTranslation();
  const salvo = slots.find((slot) => slot.salvo);
  const beam = slots.find((slot) => slot.fires === 'beam');
  const charged = slots.find((slot) => slot.charges);

  return (
    <div
      className={cn(
        'flex flex-col gap-2 rounded-lg bg-background/85 p-3 text-sm text-foreground shadow-md backdrop-blur',
        className,
      )}
    >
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
      <p className="max-w-72 text-xs text-muted-foreground">{t('game.controls.tips')}</p>

      {!playing && (
        <Button size="sm" onClick={onPlay}>
          {t('game.controls.play')}
        </Button>
      )}
    </div>
  );
};

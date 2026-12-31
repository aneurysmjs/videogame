import type { FC } from 'react';
import { useTranslation } from 'react-i18next';
import { useLatest } from '@/hooks/useLatest';
import type { Latest } from '@/lib/createLatest';
import { cn } from '@/lib/utils';
import type { HeatHud, MagazineHud, WeaponHud, WeaponSlot } from '@/modules/game/lib/hud';

interface WeaponBarProps {
  /** Her weapons on their keys (`weaponSlots`). */
  slots: readonly WeaponSlot[];
  /**
   * Which is in her hand, how far her launcher has reloaded, her magazines and her laser's heat,
   * as the game reports them.
   */
  weapon: Latest<WeaponHud>;
  className?: string;
}

interface ReloadBarProps {
  /** How far it has reloaded: 0 to 1. */
  value: number;
}

/** How far a weapon has reloaded: a thin bar, lit once it is ready. */
const ReloadBar: FC<ReloadBarProps> = ({ value }) => {
  const { t } = useTranslation();

  return (
    <progress
      aria-label={t('game.hud.reload')}
      value={value}
      max={1}
      className={cn(
        'h-1 w-full appearance-none overflow-hidden rounded-full bg-muted',
        '[&::-webkit-progress-bar]:bg-muted',
        value < 1
          ? '[&::-moz-progress-bar]:bg-muted-foreground [&::-webkit-progress-value]:bg-muted-foreground'
          : '[&::-moz-progress-bar]:bg-primary [&::-webkit-progress-value]:bg-primary',
      )}
    />
  );
};

interface SwitchBarProps {
  /** How far the switch has gone: 0 to 1. */
  value: number;
}

/**
 * How far the switch to the weapon picked has gone: the one in her hands going away, then it coming
 * up. A thin bar, never lit: the weapon fires once it is gone.
 */
const SwitchBar: FC<SwitchBarProps> = ({ value }) => {
  const { t } = useTranslation();

  return (
    <progress
      aria-label={t('game.hud.switching')}
      value={value}
      max={1}
      className={cn(
        'h-1 w-full appearance-none overflow-hidden rounded-full bg-muted',
        '[&::-webkit-progress-bar]:bg-muted',
        '[&::-moz-progress-bar]:bg-muted-foreground [&::-webkit-progress-value]:bg-muted-foreground',
      )}
    />
  );
};

interface HeatBarProps {
  heat: HeatHud;
}

/** How hot a weapon is: a thin bar that fills as it heats, red from overheating until it is cold. */
const HeatBar: FC<HeatBarProps> = ({ heat: { level, overheated } }) => {
  const { t } = useTranslation();

  return (
    <progress
      aria-label={t('game.hud.heat')}
      value={level}
      max={1}
      className={cn(
        'h-1 w-full appearance-none overflow-hidden rounded-full bg-muted',
        '[&::-webkit-progress-bar]:bg-muted',
        overheated
          ? '[&::-moz-progress-bar]:bg-destructive [&::-webkit-progress-value]:bg-destructive'
          : '[&::-moz-progress-bar]:bg-muted-foreground [&::-webkit-progress-value]:bg-muted-foreground',
      )}
    />
  );
};

interface RoundsProps {
  magazine: MagazineHud;
}

/**
 * A magazine's rounds, a pip each, those left lit; while it reloads, how far it has. Both are the
 * same height, so the slot does not jump as it starts or ends.
 */
const Rounds: FC<RoundsProps> = ({ magazine: { rounds, of, loading } }) =>
  loading === null ? (
    <span aria-hidden className="flex h-1 w-full gap-0.5">
      {Array.from({ length: of }, (_, index) => (
        <span
          key={index}
          className={cn('h-full flex-1 rounded-full', index < rounds ? 'bg-primary' : 'bg-muted')}
        />
      ))}
    </span>
  ) : (
    <ReloadBar value={loading} />
  );

/**
 * Her weapons, each on its key, the one she picked marked (faintly, with how far the switch to it
 * has gone, until it is up), how far a launcher has reloaded, a magazine's rounds left (and its
 * spares, after a plus, where it has some), how many charges she has planted of her cap, and how
 * hot her laser is. It reads the reports itself, so switching, firing, reloading or heating draws
 * this alone. With one weapon there is nothing to switch to, and nothing is shown.
 */
export const WeaponBar: FC<WeaponBarProps> = ({ slots, weapon, className }) => {
  const { t } = useTranslation();
  const { armed, switching, ready, magazines, heats, planted } = useLatest(weapon);

  if (slots.length < 2) {
    return null;
  }

  return (
    <ul
      aria-label={t('game.hud.weapons')}
      className={cn('pointer-events-none flex flex-col items-stretch gap-1.5', className)}
    >
      {slots.map(({ key, label, reloads }) => {
        const magazine = magazines[key];
        const heat = heats[key];
        const charges = planted[key];
        const picked = key === armed;
        const coming = picked && switching !== null;

        return (
          <li
            key={key}
            aria-current={picked ? 'true' : undefined}
            aria-busy={coming ? 'true' : undefined}
            className={cn(
              'flex w-56 flex-col gap-1 rounded-lg bg-background/85 px-3 py-1.5 text-sm shadow-md backdrop-blur',
              picked ? 'text-foreground ring-2' : 'text-muted-foreground',
              picked && (coming ? 'ring-primary/40' : 'ring-primary'),
            )}
          >
            <span className="flex items-center gap-2">
              <kbd className="inline-flex min-w-6 items-center justify-center rounded border border-border bg-muted px-1.5 font-mono text-xs">
                {key}
              </kbd>
              <span className="truncate">{label}</span>
              {magazine && (
                <span className="ml-auto font-mono text-xs tabular-nums">
                  <span aria-hidden>
                    {magazine.rounds}/{magazine.of}
                    {magazine.spare !== undefined && ` +${magazine.spare}`}
                  </span>
                  <span className="sr-only">
                    {t('game.hud.rounds', { rounds: magazine.rounds, of: magazine.of })}
                    {magazine.spare !== undefined &&
                      `. ${t('game.hud.spare', { spare: magazine.spare })}`}
                  </span>
                </span>
              )}
              {heat?.overheated && (
                <span className="ml-auto text-xs text-destructive">{t('game.hud.overheated')}</span>
              )}
            </span>
            {/* A line of its own: beside the name and the rounds, it is too long in Russian. */}
            {charges && (
              <span className="text-xs tabular-nums">
                {t('game.hud.planted', { planted: charges.count, of: charges.of })}
              </span>
            )}
            {coming && <SwitchBar value={switching} />}
            {reloads && <ReloadBar value={ready} />}
            {magazine && <Rounds magazine={magazine} />}
            {heat && <HeatBar heat={heat} />}
          </li>
        );
      })}
    </ul>
  );
};

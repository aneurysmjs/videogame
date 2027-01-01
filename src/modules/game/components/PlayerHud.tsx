import type { FC, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLatest } from '@/hooks/useLatest';
import type { Latest } from '@/lib/createLatest';
import { DamageFlash } from '@/modules/game/components/DamageFlash';
import { HealthBar } from '@/modules/game/components/HealthBar';
import { Scoreboard } from '@/modules/game/components/Scoreboard';
import type { HudState } from '@/modules/game/lib/hud';

interface PlayerHudProps {
  /** The player's health and hits, as the game reports them. */
  hud: Latest<HudState>;
  /** All of her health: her character's, as tuned now. */
  maxHealth: number;
  /** How many enemies have gone down; without it, in a match with none, no score is shown. */
  enemiesDown?: Latest<number>;
  /** What the page shows over her health, in the same corner (an online match's room). */
  above?: ReactNode;
  /** What else the game shows under her health and the score (her interceptors' ammo). */
  children?: ReactNode;
}

/**
 * What the game reports of the player as it plays: the damage flash, health, score, and the
 * line while they are down. It reads the reports itself, so a hit, a point of health coming
 * back or a robot going down draws this again and nothing else: not the game view, not the
 * editor beside it.
 */
export const PlayerHud: FC<PlayerHudProps> = ({ hud, maxHealth, enemiesDown, above, children }) => {
  const { t } = useTranslation();
  const { health, hits } = useLatest(hud);

  return (
    <>
      <DamageFlash hits={hits} />
      <div className="absolute top-4 left-4 flex flex-col items-start gap-2">
        {above}
        <HealthBar health={health} max={maxHealth} />
        {enemiesDown && <EnemiesDown count={enemiesDown} />}
        {children}
      </div>
      {health === 0 && (
        <p className="pointer-events-none absolute inset-0 grid place-items-center">
          <span className="rounded-lg bg-background/85 px-4 py-2 text-base font-semibold text-foreground shadow-md backdrop-blur">
            {t('game.hud.down')}
          </span>
        </p>
      )}
    </>
  );
};

interface EnemiesDownProps {
  count: Latest<number>;
}

/** The score, read on its own: a robot going down draws this alone. */
const EnemiesDown: FC<EnemiesDownProps> = ({ count }) => (
  <Scoreboard enemiesDown={useLatest(count)} />
);

interface FinalScoreProps {
  enemiesDown: Latest<number>;
}

/** The score as a number in a sentence: for the screen after the player leaves the game. */
export const FinalScore: FC<FinalScoreProps> = ({ enemiesDown }) => (
  <span className="font-semibold text-foreground">{useLatest(enemiesDown)}</span>
);

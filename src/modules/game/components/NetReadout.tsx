import { type FC, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import type {
  CorrectionCount,
  Corrections,
  ShotsCorrected,
} from '@/modules/game/lib/onlineClient/prediction';

/** What the readout shows, read every `READ_EVERY`. */
export interface Readout {
  /** The last ping's round trip, in ms; `null` before the first. */
  roundTrip: number | null;
  /** No state for over a second: the connection is struggling. */
  quiet: boolean;
  /** How far behind the newest state the moment drawn is, in ms; `null` before any state. */
  buffer: number | null;
  /** States in the last second. */
  states: number;
  /** Kilobytes received in the last second, every message counted. */
  kilobytes: number;
  /** Frames the page could not read. */
  unread: number;
  /** How far ahead of the server's answer her character is, in ms; `null` before the game. */
  ahead: number | null;
  /** What the server set right of her character since the match began; `null` before the game. */
  corrections: Corrections | null;
  /** Her shots the server set right since the match began; `null` before the game. */
  weapon: ShotsCorrected | null;
}

/** How often the readout is read, in ms: often enough to see a stall, not every frame. */
export const READ_EVERY = 500;

interface NetReadoutProps {
  /** Reads the connection and the game as they are now. */
  read: () => Readout;
  /**
   * The admin's: the buffer, what comes in a second, and how her prediction goes, besides the
   * round trip.
   */
  detailed: boolean;
  /** The player has just marked a glitch (key G): the corner says so, for a moment. */
  marked?: boolean;
  className?: string;
}

interface RowProps {
  label: string;
  children: string;
}

const Row: FC<RowProps> = ({ label, children }) => (
  <div className="flex justify-between gap-4">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="tabular-nums">{children}</dd>
  </div>
);

/**
 * The connection, in a corner of an online match: every player sees the round trip, and a mark
 * when no state has come for a second; the admin also sees the buffer's depth, what comes in a
 * second, how far ahead of the server her character is, and what the server set right of it, kept
 * apart by why (`lib/onlineClient/prediction.ts`): the rules disagreed, the network made an input
 * late, or the match moved her in a way the page does not predict (a blast, going down); and her shots
 * it set right, by the same three. Every player sees "Marked" for a moment after pressing G to mark a glitch. It reads what it shows itself, twice a second, so the page around it is not drawn
 * again.
 */
export const NetReadout: FC<NetReadoutProps> = ({ read, detailed, marked = false, className }) => {
  const { t } = useTranslation();
  const [now, setNow] = useState<Readout>(read);

  useEffect(() => {
    const timer = setInterval(() => setNow(read()), READ_EVERY);
    return () => clearInterval(timer);
  }, [read]);

  const ms = (value: number | null) =>
    value === null ? '–' : t('online.readout.milliseconds', { value: Math.round(value) });
  // A count, and the largest in cm: to a tenth of a millimetre, the least one counted.
  const corrected = (value: CorrectionCount | undefined) =>
    value === undefined
      ? '–'
      : value.count === 0
        ? '0'
        : t('online.readout.corrections', {
            times: value.count,
            largest: (value.largest * 100).toFixed(2),
          });
  const shots = (count: number | undefined) => (count === undefined ? '–' : String(count));

  return (
    <div
      className={cn(
        'pointer-events-none flex flex-col gap-1 rounded-lg bg-background/80 px-3 py-2 text-xs text-foreground shadow-md backdrop-blur',
        className,
      )}
    >
      {now.quiet && (
        <output className="flex items-center gap-1.5 font-medium text-amber-700">
          <span aria-hidden className="size-2 rounded-full bg-amber-500" />
          {t('online.readout.waiting')}
        </output>
      )}
      {marked && <output className="font-medium">{t('online.readout.marked')}</output>}
      <dl aria-label={t('online.readout.label')} className="flex flex-col gap-0.5">
        <Row label={t('online.readout.round_trip')}>{ms(now.roundTrip)}</Row>
        {detailed && (
          <>
            <Row label={t('online.readout.buffer')}>{ms(now.buffer)}</Row>
            <Row label={t('online.readout.states')}>
              {t('online.readout.per_second', { value: now.states })}
            </Row>
            <Row label={t('online.readout.received')}>
              {t('online.readout.kilobytes_per_second', { value: now.kilobytes.toFixed(1) })}
            </Row>
            <Row label={t('online.readout.unread')}>{String(now.unread)}</Row>
            <Row label={t('online.readout.ahead')}>{ms(now.ahead)}</Row>
            <Row label={t('online.readout.corrected_rules')}>
              {corrected(now.corrections?.rules)}
            </Row>
            <Row label={t('online.readout.corrected_network')}>
              {corrected(now.corrections?.network)}
            </Row>
            <Row label={t('online.readout.corrected_match')}>
              {corrected(now.corrections?.match)}
            </Row>
            <Row label={t('online.readout.shots_rules')}>{shots(now.weapon?.rules)}</Row>
            <Row label={t('online.readout.shots_network')}>{shots(now.weapon?.network)}</Row>
            <Row label={t('online.readout.shots_match')}>{shots(now.weapon?.match)}</Row>
          </>
        )}
      </dl>
    </div>
  );
};

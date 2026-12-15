import { Link } from '@tanstack/react-router';
import type { FC } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Button, buttonVariants } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { useAccount } from '@/modules/auth/hooks/useAccount';
import { useLeaderboard } from '@/modules/game/hooks/useLeaderboard';
import { CONTENT, GAME_LEVEL } from '@/modules/game/infra/content';
import type { Leaderboard, LeaderboardEntry } from '@/modules/game/infra/runs.types';
import { contentVersion } from '@/modules/game/lib/contentVersion';
import { clockTime } from '@/modules/game/lib/run';

/** The board this build's game is played on: its level, with the content it ships. */
const BOARD_VERSION = contentVersion(CONTENT, GAME_LEVEL);

/**
 * `/leaderboard`: the game's level, with this build's content, its top players by their best
 * games, and the player's own row, marked, below the top when they are not in it. Each player is
 * shown by the name they picked, or as anonymous; a player with none is told where to pick one.
 */
export const LeaderboardPage: FC = () => {
  const { t } = useTranslation();
  const board = useLeaderboard({ level: GAME_LEVEL, contentVersion: BOARD_VERSION });
  const account = useAccount();

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6 sm:px-6 md:py-10">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t('board.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('board.description')}</p>
      </header>
      {account.data?.handle === null && (
        <p className="text-sm text-muted-foreground">
          <Trans
            i18nKey="board.no_handle"
            components={{
              pick: (
                <Link
                  to="/settings/account"
                  className="font-medium text-foreground underline underline-offset-4"
                />
              ),
            }}
          />
        </p>
      )}
      {board.data ? (
        <BoardTable board={board.data} />
      ) : board.isError ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm">{t('board.failed')}</p>
          <Button variant="outline" size="sm" onClick={() => void board.refetch()}>
            {t('board.retry')}
          </Button>
        </div>
      ) : (
        <div className="grid place-items-center py-10">
          <Spinner />
        </div>
      )}
    </div>
  );
};

interface BoardTableProps {
  board: Leaderboard;
}

function BoardTable({ board }: BoardTableProps) {
  const { t } = useTranslation();

  if (board.players === 0) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-sm">{t('board.empty')}</p>
        <Link to="/" className={buttonVariants({ size: 'sm' })}>
          {t('board.play')}
        </Link>
      </div>
    );
  }

  // The player's own row, under the top when it is not in it.
  const below = board.you !== null && !board.entries.some((entry) => entry.is_you);

  return (
    <div className="flex flex-col gap-2">
      <Table aria-label={t('board.title')}>
        <TableHeader>
          <TableRow>
            <TableHead className="w-16">{t('board.rank')}</TableHead>
            <TableHead>{t('board.player')}</TableHead>
            <TableHead className="text-right">{t('board.enemies_down')}</TableHead>
            <TableHead className="text-right">{t('board.time')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {board.entries.map((entry, at) => (
            <BoardRow key={at} entry={entry} />
          ))}
          {below && board.you && (
            <>
              <TableRow aria-hidden className="hover:bg-transparent">
                <TableCell colSpan={4} className="py-1 text-center text-muted-foreground">
                  …
                </TableCell>
              </TableRow>
              <BoardRow entry={board.you} />
            </>
          )}
        </TableBody>
      </Table>
      <p className="text-sm text-muted-foreground">
        {t('board.players', { count: board.players })}
      </p>
    </div>
  );
}

interface BoardRowProps {
  entry: LeaderboardEntry;
}

function BoardRow({ entry }: BoardRowProps) {
  const { t } = useTranslation();

  return (
    <TableRow
      aria-current={entry.is_you ? 'true' : undefined}
      className={cn(entry.is_you && 'bg-muted/60 font-medium')}
    >
      <TableCell className="tabular-nums">{entry.rank}</TableCell>
      <TableCell className="max-w-48 truncate">
        {entry.handle ?? (
          <span className="text-muted-foreground italic">{t('board.anonymous')}</span>
        )}
        {entry.is_you && (
          <span className="ml-2 text-xs text-muted-foreground">({t('board.you')})</span>
        )}
      </TableCell>
      <TableCell className="text-right tabular-nums">{entry.enemies_down}</TableCell>
      <TableCell className="text-right tabular-nums">{clockTime(entry.game_seconds)}</TableCell>
    </TableRow>
  );
}

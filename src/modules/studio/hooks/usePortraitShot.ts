import { useEffect, useState } from 'react';
import type { SavePortrait } from '@/modules/studio/infra/contentSave';
import {
  PORTRAITS_DIR,
  type PortraitProblem,
  portraitWrite,
} from '@/modules/studio/infra/portraitWrite';

/** Where a portrait taken has got to, or why it went no further. */
export type PortraitStatus =
  | 'saving'
  | 'saved'
  | 'downloaded'
  /** No picture could be made. */
  | 'not_taken'
  /** The dev server did not write it, for a reason of its own (`detail`). */
  | 'save_failed'
  | PortraitProblem;

/** A portrait taken in the Fit tab: whose, the picture, and where it has got to. */
export interface PortraitShot {
  /** The character's id. */
  id: string;
  /** The picture, to show (an object url, let go of once another is taken); none when not taken. */
  url: string | null;
  bytes: number;
  /** What the browser made, as a media type: a WebP, or not (Safari's PNG). */
  type: string;
  status: PortraitStatus;
  /** The file written or to be written, the folder to put a download in, or why saving failed. */
  detail: string | null;
}

export interface UsePortraitShotParams {
  /** The ids of the characters there are: only theirs have portraits. */
  characters: readonly string[];
  /** Under `pnpm dev`: writes it into the project. Without it, a portrait is downloaded. */
  onSave?: SavePortrait;
}

export interface PortraitShots {
  /** The last portrait taken, if any. */
  shot: PortraitShot | null;
  /** A picture of `id` taken (`null`: none could be made): check it, show it, save or download it. */
  take: (id: string, picture: Blob | null) => Promise<void>;
}

const PROBLEMS: readonly string[] = ['not_character', 'not_webp', 'over_budget'];

/** Hand `url` to the browser as a download called `name`. */
function download(url: string, name: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
}

/**
 * The Fit tab's portraits: each picture taken is checked as the dev server will check it
 * (`portraitWrite`: a character's, a WebP, within its budget), shown at once with its size, then
 * written into the project (`onSave`, under `pnpm dev`) or downloaded as `<id>.webp` to commit by
 * hand. A picture refused is shown and goes nowhere.
 */
export function usePortraitShot({ characters, onSave }: UsePortraitShotParams): PortraitShots {
  const [shot, setShot] = useState<PortraitShot | null>(null);
  const url = shot?.url;

  // Each picture's url is let go of once another takes its place, and the last as the tab closes.
  useEffect(() => (url ? () => URL.revokeObjectURL(url) : undefined), [url]);

  const take = async (id: string, picture: Blob | null) => {
    if (!picture) {
      setShot({ id, url: null, bytes: 0, type: '', status: 'not_taken', detail: null });
      return;
    }

    const bytes = new Uint8Array(await picture.arrayBuffer());
    const written = portraitWrite({ id, bytes, characters });
    const taken = {
      id,
      url: URL.createObjectURL(picture),
      bytes: bytes.length,
      type: picture.type,
    };
    if (!written.ok) {
      setShot({ ...taken, status: written.problem, detail: null });
      return;
    }
    if (!onSave) {
      download(taken.url, `${id}.webp`);
      setShot({ ...taken, status: 'downloaded', detail: PORTRAITS_DIR });
      return;
    }

    setShot({ ...taken, status: 'saving', detail: written.path });
    /** Only for this picture: another taken since keeps its own. */
    const settle = (status: PortraitStatus, detail: string) =>
      setShot((now) => (now?.url === taken.url ? { ...now, status, detail } : now));
    try {
      settle('saved', await onSave(id, picture));
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      settle(PROBLEMS.includes(reason) ? (reason as PortraitProblem) : 'save_failed', reason);
    }
  };

  return { shot, take };
}

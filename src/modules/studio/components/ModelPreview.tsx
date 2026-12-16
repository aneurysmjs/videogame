import { type FC, useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { Field, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import type { CharacterModel } from '@/modules/game/infra/characterModels';
import { clipLabel } from '@/modules/game/lib/character';
import type { ModelPreview as Preview } from '@/modules/studio/engine/modelPreview';
import { useStudioTranslation } from '@/modules/studio/hooks/useStudioTranslation';

interface ModelPreviewProps {
  model: CharacterModel;
  /** Where its files come from: the game's store, so nothing the game has is fetched again. */
  store: AssetStore;
  /** The editor's "Turn the model", in degrees: shown turned as the game turns it. */
  turn: number;
  className?: string;
}

type Status = 'loading' | 'ready' | 'error';

/**
 * The character's model in 3D, to turn by dragging, and a choice of which of its animations to
 * watch. Its own canvas, separate from the game: the engine (`engine/modelPreview.ts`) is loaded
 * with `import()` here, like the game's, so three.js stays out of the page until it is needed,
 * and everything it holds is released on unmount.
 */
export const ModelPreview: FC<ModelPreviewProps> = ({ model, store, turn, className }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<Preview | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [clips, setClips] = useState<string[]>([]);
  const [clip, setClip] = useState<string | null>(null);
  const labelId = useId();
  const { t } = useStudioTranslation();

  // Reads the turn as it is when the preview starts, without starting it again on every change.
  const initialTurn = useEffectEvent(() => turn);

  useEffect(() => {
    const container = containerRef.current;
    let disposed = false;
    let preview: Preview | undefined;

    import('@/modules/studio/engine/modelPreview').then(
      ({ createModelPreview }) => {
        if (disposed || !container) {
          return;
        }

        try {
          preview = createModelPreview(container, {
            model,
            store,
            turn: initialTurn(),
            onLoad: (loaded) => {
              setClips(loaded.clips);
              setClip(loaded.playing);
              setStatus('ready');
            },
            onError: () => setStatus('error'),
          });
          previewRef.current = preview;
        } catch {
          // No WebGL.
          setStatus('error');
        }
      },
      () => setStatus('error'),
    );

    return () => {
      disposed = true;
      preview?.dispose();
      previewRef.current = null;
    };
  }, [model, store]);

  useEffect(() => {
    previewRef.current?.setTurn(turn);
  }, [turn]);

  const choose = (name: string | null) => {
    if (name) {
      setClip(name);
      previewRef.current?.play(name);
    }
  };

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <figure className="flex flex-col gap-1.5">
        <div
          ref={containerRef}
          className="relative aspect-4/3 cursor-grab overflow-hidden rounded-md border bg-muted/50 active:cursor-grabbing"
        >
          {status !== 'ready' && (
            <div className="absolute inset-0 flex items-center justify-center gap-2 text-xs text-muted-foreground">
              {status === 'loading' ? (
                <>
                  <Spinner />
                  {t('editor.preview.loading')}
                </>
              ) : (
                t('editor.preview.failed')
              )}
            </div>
          )}
        </div>
        {status === 'ready' && (
          <figcaption className="text-xs text-muted-foreground">
            {t('editor.preview.drag')}
          </figcaption>
        )}
      </figure>
      {clips.length > 0 && (
        <Field className="gap-1.5">
          <FieldLabel id={labelId}>{t('editor.preview.animation')}</FieldLabel>
          <Select value={clip} onValueChange={choose}>
            <SelectTrigger aria-labelledby={labelId} className="w-full">
              <SelectValue>{(value: string | null) => (value ? clipLabel(value) : '')}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {clips.map((name) => (
                <SelectItem key={name} value={name}>
                  {clipLabel(name)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
    </div>
  );
};

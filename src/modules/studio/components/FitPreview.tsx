import { CameraIcon, CrosshairIcon } from 'lucide-react';
import { type FC, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import type { CharacterModel } from '@/modules/game/infra/characterModels';
import type { Stance } from '@/modules/game/lib/weapon';
import type {
  FitMotion,
  FitPreview as Preview,
  PreviewFit,
} from '@/modules/studio/engine/modelPreview';
import { useStudioTranslation } from '@/modules/studio/hooks/useStudioTranslation';

interface FitPreviewProps {
  model: CharacterModel;
  store: AssetStore;
  /** The definition as it is being fitted: shown as it changes. */
  fit: PreviewFit;
  motion: FitMotion;
  stance: Stance;
  /**
   * Given, a Portrait button takes the character's portrait (`FitPreview.portrait`) holding this
   * fit's weapon, the one he carries, and hands it to `onPortrait` (`null`: none could be made).
   */
  portraitFit?: PreviewFit;
  onPortrait?: (picture: Blob | null) => void;
  className?: string;
}

type Status = 'loading' | 'ready' | 'error';

/**
 * A character as the game draws it, weapon in hand, on a canvas of its own: the engine's fit
 * preview (`createFitPreview`), loaded with `import()` like the game, so three.js stays out of
 * the page until it is needed. What it shows follows the props; everything it holds is released
 * on unmount. Keyed by its model where it is used: another model is another preview.
 */
export const FitPreview: FC<FitPreviewProps> = ({
  model,
  store,
  fit,
  motion,
  stance,
  portraitFit,
  onPortrait,
  className,
}) => {
  const { t } = useStudioTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<Preview | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [taking, setTaking] = useState(false);

  const takePortrait = async (fitted: PreviewFit, taken: (picture: Blob | null) => void) => {
    setTaking(true);
    try {
      taken((await previewRef.current?.portrait(fitted)) ?? null);
    } finally {
      setTaking(false);
    }
  };

  // What it starts showing, without starting again on every change: the effects below follow.
  const initial = useEffectEvent(() => ({ fit, motion, stance }));

  useEffect(() => {
    const container = containerRef.current;
    let disposed = false;
    let preview: Preview | undefined;

    import('@/modules/studio/engine/modelPreview').then(
      ({ createFitPreview }) => {
        if (disposed || !container) {
          return;
        }

        try {
          preview = createFitPreview(container, {
            model,
            store,
            ...initial(),
            onLoad: () => setStatus('ready'),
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
    previewRef.current?.setFit(fit);
  }, [fit]);

  useEffect(() => {
    previewRef.current?.setMotion(motion);
  }, [motion]);

  useEffect(() => {
    previewRef.current?.setStance(stance);
  }, [stance]);

  return (
    <figure className={cn('flex min-h-0 flex-col gap-2', className)}>
      <div
        ref={containerRef}
        className="relative min-h-0 flex-1 cursor-grab overflow-hidden rounded-md border bg-muted/50 active:cursor-grabbing"
      >
        {status !== 'ready' && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground">
            {status === 'loading' ? (
              <>
                <Spinner />
                {t('workbench.fit.loading_model')}
              </>
            ) : (
              t('workbench.fit.cant_show')
            )}
          </div>
        )}
      </div>
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {t('workbench.fit.drag_camera')}
          {stance === 'aimed' && ` ${t('workbench.fit.drag_target')}`}
        </span>
        <span className="flex flex-wrap items-center gap-2">
          {stance === 'aimed' && (
            <Button variant="outline" size="xs" onClick={() => previewRef.current?.resetTarget()}>
              <CrosshairIcon />
              {t('workbench.fit.target_front')}
            </Button>
          )}
          {portraitFit && onPortrait && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={status !== 'ready' || taking}
                    onClick={() => takePortrait(portraitFit, onPortrait)}
                  />
                }
              >
                <CameraIcon />
                {t('workbench.fit.portrait.take')}
              </TooltipTrigger>
              <TooltipContent>{t('workbench.fit.portrait.tip')}</TooltipContent>
            </Tooltip>
          )}
        </span>
      </figcaption>
    </figure>
  );
};

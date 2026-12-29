import { type FC, useEffect, useId, useState } from 'react';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import { surfaceModelPath, surfaceModelsOf } from '@/modules/game/infra/surfaces';
import {
  type Dressing,
  dressOf,
  dressProblems,
  type SurfaceDefinition,
} from '@/modules/game/lib/surface';
import {
  type StudioMessageKey,
  useStudioTranslation,
} from '@/modules/studio/hooks/useStudioTranslation';
import { type Wearer, WEARERS, wear, wornBy } from '@/modules/studio/lib/dressEditor';
import { glbPicture } from '@/modules/studio/lib/glbPicture';

/** How the picker says "no surface": a select's value is never empty. */
const PLAIN = '(plain)';

const WEARER_NAMES: Record<Wearer, StudioMessageKey> = {
  floor: 'workbench.level.dress.floor',
  wall: 'workbench.level.dress.wall',
  pillar: 'workbench.level.dress.pillar',
  barricade: 'workbench.level.dress.barricade',
  block: 'workbench.level.dress.block',
};

export interface LevelDressProps {
  /** The level being drawn, by id. */
  level: string;
  /** Every level's id: a dress for none of them is a problem. */
  levels: readonly string[];
  /** The surfaces there are and what each level wears, as the workbench has them. */
  dressing: Dressing;
  onChange: (dressing: Dressing) => void;
  /** The page's files: a surface's picture is read from its maps' file. */
  store: AssetStore;
}

/**
 * What the level wears (`lib/surface.ts`): a surface for its floor and one for each kind of its
 * blocks, picked from those in `content/surfaces/`, each shown by its colour map. Only the look
 * of the level: no check of the level reads it, and the map beside it keeps its colours.
 * "Play here" draws it in the arena; the header's Export and Save to project take it to
 * `content/dress/<level>.json`.
 */
export const LevelDress: FC<LevelDressProps> = ({ level, levels, dressing, onChange, store }) => {
  const { t } = useStudioTranslation();
  const titleId = useId();
  const dress = dressOf(dressing, level);
  const problems = dressProblems(dressing, levels);
  const [models] = useState(() => surfaceModelsOf(dressing.surfaces));

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3">
      <h3 id={titleId} className="text-sm font-semibold">
        {t('workbench.level.dress.title')}
      </h3>
      {dressing.surfaces.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t('workbench.level.dress.none')}</p>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">{t('workbench.level.dress.hint')}</p>
          {WEARERS.map((wearer) => (
            <WearerPick
              key={wearer}
              label={t(WEARER_NAMES[wearer])}
              surfaces={dressing.surfaces}
              worn={wornBy(dress, wearer)}
              url={models[wornBy(dress, wearer) ?? ''] ?? null}
              store={store}
              onPick={(surface) => onChange(wear(dressing, { level, wearer, surface }))}
            />
          ))}
        </>
      )}
      {problems.length > 0 && (
        <ul className="flex flex-col gap-1 text-xs text-destructive">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
    </section>
  );
};

interface WearerPickProps {
  /** What wears it: "Floor", "Walls"… */
  label: string;
  surfaces: readonly SurfaceDefinition[];
  /** The surface worn, by id, or `null`. */
  worn: string | null;
  /** Its maps' file, or `null`: none worn, or its maps are not in `assets/surfaces/`. */
  url: string | null;
  store: AssetStore;
  onPick: (surface: string | null) => void;
}

/** One wearer's surface: its picture, and the list to pick another from. */
const WearerPick: FC<WearerPickProps> = ({ label, surfaces, worn, url, store, onPick }) => {
  const { t } = useStudioTranslation();
  const labelId = useId();
  const surface = surfaces.find(({ id }) => id === worn);

  return (
    <Field className="gap-1.5">
      <FieldLabel id={labelId}>{label}</FieldLabel>
      <div className="flex items-center gap-2">
        <Swatch url={url} store={store} />
        <Select
          value={worn ?? PLAIN}
          onValueChange={(next: string | null) => next && onPick(next === PLAIN ? null : next)}
        >
          <SelectTrigger aria-labelledby={labelId} className="w-full min-w-0">
            <SelectValue>
              {(value: string | null) =>
                value === PLAIN || value === null
                  ? t('workbench.level.dress.plain')
                  : (surfaces.find(({ id }) => id === value)?.label ?? value)
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={PLAIN}>{t('workbench.level.dress.plain')}</SelectItem>
            {surfaces.map(({ id, label: name }) => (
              <SelectItem key={id} value={id}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {surface && (
        <FieldDescription>
          {url === null
            ? t('workbench.level.dress.no_maps', { file: surfaceModelPath(surface.model) })
            : t(
                surface.tinted
                  ? 'workbench.level.dress.repeats_tinted'
                  : 'workbench.level.dress.repeats',
                { metres: surface.tile },
              )}
        </FieldDescription>
      )}
    </Field>
  );
};

interface SwatchProps {
  /** A surface's maps' file, or `null` for none. */
  url: string | null;
  store: AssetStore;
}

/**
 * A surface's colour map, small and repeated twice each way, so its seams show if it has any.
 * Read from the file's own bytes (`glbPicture`): no three.js, no WebGL context. An empty square
 * with none, or while it loads.
 */
const Swatch: FC<SwatchProps> = ({ url, store }) => {
  const [picture, setPicture] = useState<string | null>(null);

  useEffect(() => {
    if (url === null) {
      return undefined;
    }

    let made: string | null = null;
    let over = false;
    store.hold(url).then(
      (file) => {
        const found = over ? null : glbPicture(file);
        if (found) {
          made = URL.createObjectURL(new Blob([found.bytes.slice()], { type: found.type }));
          setPicture(made);
        }
      },
      () => undefined,
    );

    return () => {
      over = true;
      store.release(url);
      setPicture(null);
      if (made) {
        URL.revokeObjectURL(made);
      }
    };
  }, [url, store]);

  return (
    <span
      aria-hidden
      className="size-9 shrink-0 rounded-md border bg-muted bg-[length:50%_50%]"
      style={picture ? { backgroundImage: `url(${picture})` } : undefined}
    />
  );
};

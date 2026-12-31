import type { FC } from 'react';
import { cn } from '@/lib/utils';
import {
  type StudioMessageKey,
  useStudioTranslation,
} from '@/modules/studio/hooks/useStudioTranslation';
import { COLLIDER_INKS, DEBUG_INKS } from '@/modules/studio/lib/physicsDebug';

/** Each row of the legend: its colours, and what they show. */
const ROWS: readonly (readonly [readonly string[], StudioMessageKey])[] = [
  [
    [COLLIDER_INKS.level, COLLIDER_INKS.body, COLLIDER_INKS.mover],
    'editor.physics_debug.colliders',
  ],
  [[DEBUG_INKS.path], 'editor.physics_debug.path'],
  [[DEBUG_INKS.ahead], 'editor.physics_debug.ahead'],
  [[DEBUG_INKS.velocity], 'editor.physics_debug.velocity'],
  [[DEBUG_INKS.contact, DEBUG_INKS.normal], 'editor.physics_debug.contact'],
  [[DEBUG_INKS.centre, DEBUG_INKS.reach], 'editor.physics_debug.blast'],
  [[DEBUG_INKS.inner], 'editor.physics_debug.inner'],
  [[DEBUG_INKS.falloff], 'editor.physics_debug.falloff'],
  [[DEBUG_INKS.clear, DEBUG_INKS.blocked], 'editor.physics_debug.sight'],
];

interface PhysicsDebugLegendProps {
  className?: string;
}

/** What the physics debug view's colours are, beside the game while it is drawn. */
export const PhysicsDebugLegend: FC<PhysicsDebugLegendProps> = ({ className }) => {
  const { t } = useStudioTranslation();

  return (
    <section
      aria-label={t('editor.physics_debug.label')}
      className={cn(
        'pointer-events-none rounded-lg bg-background/85 px-3 py-2 text-xs text-foreground shadow-md backdrop-blur',
        className,
      )}
    >
      <ul className="flex flex-col gap-0.5">
        {ROWS.map(([colours, label]) => (
          <li key={label} className="flex items-center gap-2">
            <span className="flex gap-0.5" aria-hidden="true">
              {colours.map((colour) => (
                <span
                  key={colour}
                  className="size-2.5 rounded-xs border border-foreground/20"
                  style={{ backgroundColor: colour }}
                />
              ))}
            </span>
            {t(label)}
          </li>
        ))}
      </ul>
    </section>
  );
};

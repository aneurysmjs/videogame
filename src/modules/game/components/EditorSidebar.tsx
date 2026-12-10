import { zodResolver } from '@hookform/resolvers/zod';
import { BotIcon, DroneIcon, PersonStandingIcon, RotateCcwIcon, XIcon } from 'lucide-react';
import { type FC, type ReactNode, useEffect, useEffectEvent, useId } from 'react';
import { type Control, useForm, useWatch } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { ModelPreview } from '@/modules/game/components/ModelPreview';
import { ResizeHandle } from '@/modules/game/components/ResizeHandle';
import { TuningPanel } from '@/modules/game/components/TuningPanel';
import {
  type CharacterModel,
  characterModelPath,
  ENEMY_MODEL,
  ENEMY_MODEL_NAME,
  PLAYER_MODEL,
  PLAYER_MODEL_NAME,
} from '@/modules/game/infra/characterModels';
import { tuningSchema } from '@/modules/game/infra/tuning.schema';
import { EDITOR_WIDTH } from '@/modules/game/lib/editorWidth';
import { DEFAULT_TUNING, type Tuning, type TuningGroup } from '@/modules/game/lib/tuning';

interface EditorSidebarProps {
  id?: string;
  /** The main character's model, shown in its section; `null` while there is none (the capsule). */
  playerModel?: CharacterModel | null;
  /** The enemies' model, shown in theirs; `null` while there is none (the robots). */
  enemyModel?: CharacterModel | null;
  /** Where the sliders start. */
  initialTuning?: Tuning;
  /** Called with every valid change, as the sliders move. */
  onTuningChange: (tuning: Tuning) => void;
  /** How wide it is, in pixels. */
  width?: number;
  /** Called as its edge is dragged (or moved with the arrow keys) with the new width. */
  onWidthChange?: (width: number) => void;
  onClose: () => void;
  className?: string;
}

const GROUPS: Record<TuningGroup, { title: string; description: string; icon: ReactNode }> = {
  character: {
    title: 'Character',
    description: 'You: how fast you run, and how your model is drawn and walks.',
    icon: <PersonStandingIcon />,
  },
  drones: { title: 'Drones', description: 'How your drones fly and shoot.', icon: <DroneIcon /> },
  enemies: {
    title: 'Enemies',
    description: 'How enemies move, see and fight, and how their model is drawn and walks.',
    icon: <BotIcon />,
  },
};

const ORDER = Object.keys(GROUPS) as TuningGroup[];

/**
 * The editor: a sidebar beside the game with its settings, one section per group, one after
 * another, and an edge to drag to make it wider or narrower. A form like any other
 * (react-hook-form, checked by `tuningSchema`), except that it never submits: every valid change
 * is reported as it happens, so the game changes while you watch.
 */
export const EditorSidebar: FC<EditorSidebarProps> = ({
  id,
  playerModel = PLAYER_MODEL,
  enemyModel = ENEMY_MODEL,
  initialTuning = DEFAULT_TUNING,
  onTuningChange,
  width = EDITOR_WIDTH.initial,
  onWidthChange = () => {},
  onClose,
  className,
}) => {
  const { control, subscribe, setValue } = useForm<Tuning>({
    resolver: zodResolver(tuningSchema),
    defaultValues: initialTuning,
    mode: 'onChange',
  });

  const report = useEffectEvent((values: unknown) => {
    const parsed = tuningSchema.safeParse(values);

    if (parsed.success) {
      onTuningChange(parsed.data);
    }
  });

  useEffect(
    () => subscribe({ formState: { values: true }, callback: ({ values }) => report(values) }),
    [subscribe],
  );

  const resetGroup = (group: TuningGroup) => {
    setValue(group, DEFAULT_TUNING[group], { shouldDirty: true, shouldValidate: true });
  };

  return (
    <aside
      id={id}
      aria-label="Editor"
      style={{ width }}
      // Never wider than leaves the game its room, even when the window shrinks after a drag.
      className={cn(
        'relative flex max-w-[calc(100vw-320px)] min-w-[260px] flex-col border-l bg-background text-foreground',
        className,
      )}
    >
      <ResizeHandle width={width} onResize={onWidthChange} />
      <header className="flex items-start justify-between gap-2 border-b p-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-semibold">Game settings</h2>
          <p className="text-xs text-muted-foreground">
            Changes apply at once and are kept for next time.
          </p>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Close the editor" onClick={onClose}>
          <XIcon />
        </Button>
      </header>
      {/* One section after another, in one scroll: each header stays in view over its settings. */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {ORDER.map((group) => (
          <Section
            key={group}
            group={group}
            control={control}
            onReset={() => resetGroup(group)}
            note={
              group === 'character' ? (
                <ModelNote
                  model={playerModel}
                  name={PLAYER_MODEL_NAME}
                  turn="character.turn"
                  without="No model yet, so you play as the capsule."
                  control={control}
                />
              ) : group === 'enemies' ? (
                <ModelNote
                  model={enemyModel}
                  name={ENEMY_MODEL_NAME}
                  turn="enemies.turn"
                  without="No model yet, so enemies are robots."
                  control={control}
                />
              ) : null
            }
          />
        ))}
      </div>
    </aside>
  );
};

/** One group of settings: a header that stays in view, with a reset for the group, and its sliders. */
const Section: FC<{
  group: TuningGroup;
  control: Control<Tuning>;
  onReset: () => void;
  note?: ReactNode;
}> = ({ group, control, onReset, note }) => {
  const headingId = useId();
  const { title, description, icon } = GROUPS[group];
  const values = useWatch({ control, name: group });
  const defaults = DEFAULT_TUNING[group] as unknown as Record<string, number>;
  const atDefaults = Object.entries(defaults).every(
    ([key, value]) => (values as unknown as Record<string, number>)[key] === value,
  );

  return (
    <section aria-labelledby={headingId} className="border-b last:border-b-0">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b bg-muted px-4 py-2.5 [&_svg:not([class*='size-'])]:size-4">
        <span aria-hidden className="text-muted-foreground">
          {icon}
        </span>
        <h3 id={headingId} className="flex-1 text-sm font-semibold">
          {title}
        </h3>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                // Plainly out of play when there is nothing to reset, not just a little fainter.
                className="disabled:text-muted-foreground"
                aria-label={`Reset all ${title} settings`}
                // Already there: nothing to reset.
                disabled={atDefaults}
                onClick={onReset}
              />
            }
          >
            <RotateCcwIcon />
          </TooltipTrigger>
          <TooltipContent>Reset all {title} settings</TooltipContent>
        </Tooltip>
      </header>
      <div className="flex flex-col gap-4 p-4">
        <p className="text-xs text-muted-foreground">{description}</p>
        {note}
        <TuningPanel group={group} control={control} />
      </div>
    </section>
  );
};

/**
 * A character's model, in 3D, turned as its "Turn the model" setting (`turn`) turns it, and where
 * its file is. Without one: where a model goes (`name`), and what is drawn instead (`without`).
 */
const ModelNote: FC<{
  model: CharacterModel | null;
  name: string;
  turn: 'character.turn' | 'enemies.turn';
  without: string;
  control: Control<Tuning>;
}> = ({ model, name, turn, without, control }) => {
  const degrees = useWatch({ control, name: turn });

  return (
    <>
      {/* Keyed by its file: another model is a new preview, not this one reloading. */}
      {model && <ModelPreview key={model.url} model={model} turn={degrees} />}
      <p className="rounded-md border p-3 text-xs text-muted-foreground">
        {model ? 'Drawn with your model: ' : `${without} Add a .glb at `}
        <code className="break-all text-foreground">{characterModelPath(name)}</code>
        {model ? '.' : ' and reload.'}
      </p>
    </>
  );
};

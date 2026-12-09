import { zodResolver } from '@hookform/resolvers/zod';
import { BotIcon, DroneIcon, PauseIcon } from 'lucide-react';
import { type FC, type ReactNode, useEffect, useEffectEvent } from 'react';
import { type Control, useForm, useWatch } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { TuningPanel } from '@/modules/game/components/TuningPanel';
import { tuningSchema } from '@/modules/game/infra/tuning.schema';
import { DEFAULT_TUNING, type Tuning, type TuningGroup } from '@/modules/game/lib/tuning';

interface EditorToolbarProps {
  /** Where the sliders start. */
  initialTuning?: Tuning;
  /** Called with every valid change, as the sliders move. */
  onTuningChange: (tuning: Tuning) => void;
  /** Open the pause menu. */
  onOpenMenu: () => void;
  /** Show the drones and enemies settings. Without it, only the menu button is left. */
  canEdit?: boolean;
  className?: string;
}

const GROUPS: Record<TuningGroup, { title: string; description: string; icon: ReactNode }> = {
  drones: { title: 'Drones', description: 'How your drones fly and shoot.', icon: <DroneIcon /> },
  enemies: {
    title: 'Enemies',
    description: 'How the robots move, see and fight.',
    icon: <BotIcon />,
  },
};

const GroupPopover: FC<{
  group: TuningGroup;
  control: Control<Tuning>;
  onReset: () => void;
}> = ({ group, control, onReset }) => {
  const { title, description, icon } = GROUPS[group];
  const drones = useWatch({ control, name: 'drones.count' });

  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="sm" />}>
        {icon}
        {title}
        {group === 'drones' && (
          <span className="rounded bg-muted px-1.5 text-xs tabular-nums">{drones}</span>
        )}
      </PopoverTrigger>
      <PopoverContent className="max-h-[70vh] w-80 overflow-y-auto">
        <PopoverHeader>
          <PopoverTitle>{title}</PopoverTitle>
          <PopoverDescription>
            {description} Changes apply at once and are kept for next time.
          </PopoverDescription>
        </PopoverHeader>
        <TuningPanel group={group} control={control} onReset={onReset} />
      </PopoverContent>
    </Popover>
  );
};

/**
 * The editor: a bar at the top of the game with the settings for drones and enemies, each in
 * its own popover of sliders, and the pause menu. Only an admin (`canEdit`) sees the settings;
 * everyone gets the menu. A form like any other (react-hook-form, checked
 * by `tuningSchema`), except that it never submits: every valid change is reported as it happens,
 * so the game changes while you watch.
 */
export const EditorToolbar: FC<EditorToolbarProps> = ({
  initialTuning = DEFAULT_TUNING,
  onTuningChange,
  onOpenMenu,
  canEdit = true,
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
    <div
      role="toolbar"
      aria-label={canEdit ? 'Editor' : 'Game'}
      className={cn(
        'flex items-center gap-1 rounded-lg bg-background/85 p-1 text-foreground shadow-md backdrop-blur',
        className,
      )}
    >
      {canEdit && (
        <>
          <GroupPopover group="drones" control={control} onReset={() => resetGroup('drones')} />
          <GroupPopover group="enemies" control={control} onReset={() => resetGroup('enemies')} />
          <div aria-hidden className="mx-1 h-5 w-px bg-border" />
        </>
      )}
      <Button variant="ghost" size="sm" onClick={onOpenMenu}>
        <PauseIcon />
        Menu
        <kbd className="rounded border border-border bg-muted px-1 font-mono text-[0.65rem]">
          Esc
        </kbd>
      </Button>
    </div>
  );
};

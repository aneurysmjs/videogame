import { zodResolver } from '@hookform/resolvers/zod';
import { BotIcon, DroneIcon, XIcon } from 'lucide-react';
import { type FC, type ReactNode, useEffect, useEffectEvent } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { TuningPanel } from '@/modules/game/components/TuningPanel';
import { tuningSchema } from '@/modules/game/infra/tuning.schema';
import { DEFAULT_TUNING, type Tuning, type TuningGroup } from '@/modules/game/lib/tuning';

interface EditorSidebarProps {
  id?: string;
  /** Where the sliders start. */
  initialTuning?: Tuning;
  /** Called with every valid change, as the sliders move. */
  onTuningChange: (tuning: Tuning) => void;
  onClose: () => void;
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

const ORDER = Object.keys(GROUPS) as TuningGroup[];

/**
 * The editor: a sidebar beside the game with its settings, one tab per group. A form like any
 * other (react-hook-form, checked by `tuningSchema`), except that it never submits: every valid
 * change is reported as it happens, so the game changes while you watch.
 */
export const EditorSidebar: FC<EditorSidebarProps> = ({
  id,
  initialTuning = DEFAULT_TUNING,
  onTuningChange,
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
      className={cn('flex min-h-0 flex-col border-l bg-background text-foreground', className)}
    >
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
      <Tabs defaultValue={ORDER[0]} className="min-h-0 flex-1">
        <TabsList className="mx-4 mt-4 w-auto">
          {ORDER.map((group) => (
            <TabsTrigger key={group} value={group}>
              {GROUPS[group].icon}
              {GROUPS[group].title}
            </TabsTrigger>
          ))}
        </TabsList>
        {ORDER.map((group) => (
          <TabsContent key={group} value={group} className="min-h-0 overflow-y-auto p-4">
            <p className="mb-4 text-xs text-muted-foreground">{GROUPS[group].description}</p>
            <TuningPanel group={group} control={control} onReset={() => resetGroup(group)} />
          </TabsContent>
        ))}
      </Tabs>
    </aside>
  );
};

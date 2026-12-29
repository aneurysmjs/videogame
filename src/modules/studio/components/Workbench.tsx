import {
  BoxesIcon,
  GaugeIcon,
  MapIcon,
  PersonStandingIcon,
  ScissorsIcon,
  SwordsIcon,
  VideoIcon,
} from 'lucide-react';
import { type FC, useMemo, useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { createAssetStore } from '@/modules/game/infra/assetStore';
import { CONTENT } from '@/modules/game/infra/content';
import { modelFileSize } from '@/modules/game/infra/propModels';
import { DRESSING } from '@/modules/game/infra/surfaces';
import type { Content } from '@/modules/game/lib/content';
import type { Dressing } from '@/modules/game/lib/surface';
import { ArenaTab } from '@/modules/studio/components/ArenaTab';
import { AssetsTab } from '@/modules/studio/components/AssetsTab';
import { BenchTab } from '@/modules/studio/components/BenchTab';
import { CameraTab } from '@/modules/studio/components/CameraTab';
import { ContentActions, type SaveContent } from '@/modules/studio/components/ContentActions';
import { CutsTab } from '@/modules/studio/components/CutsTab';
import { FitTab } from '@/modules/studio/components/FitTab';
import { type LevelPlay, LevelTab } from '@/modules/studio/components/LevelTab';
import { useStudioTranslation } from '@/modules/studio/hooks/useStudioTranslation';
import type { SavePortrait } from '@/modules/studio/infra/contentSave';
import { contentChanges, dressChanges } from '@/modules/studio/lib/contentDiff';

type Tab = 'assets' | 'fit' | 'camera' | 'level' | 'arena' | 'cuts' | 'bench';

interface WorkbenchProps {
  /** Writes what differs from the project's files into them: given only under `pnpm dev`. */
  onSave?: SaveContent;
  /** Writes a character's portrait (the Fit tab's) into the project: only under `pnpm dev`. */
  onSavePortrait?: SavePortrait;
  /** The tab it opens on. */
  initialTab?: Tab;
}

/**
 * The workbench (`/workbench`): a quiet stage beside the game for bringing content in. Assets
 * lists every model file with its cost and what the checks say; Fit shows a character as the
 * game draws it, weapon in hand, and fits its definition with sliders; Camera sets the camera up
 * behind the player, beside a game to try it in; Level draws a level from above, checked as it is
 * drawn; Arena runs the real game on a level with one type of enemy, slowed down or a step at a
 * time ("Play here" opens it on the level being drawn); Cuts times the laser's cuts on this
 * device, as `pnpm bench:cuts` does on a computer; Benchmark plays a scripted fight on the real
 * game, the same every run, and times its frames: the loop's work and the GPU's own.
 *
 * It works on its own copy of the definitions, starting from the project's files (not the
 * editor's draft), and of what each level wears (`lib/surface.ts`, beside the content and never
 * in it): what Fit, Camera and Level change, Arena and Benchmark play, and Export or
 * Save to project takes to the files, as the editor's do. Only one tab is drawn at a time (the others are unmounted), so only
 * one WebGL context is alive; the files they load come from one store, each fetched once.
 */
export const Workbench: FC<WorkbenchProps> = ({
  onSave,
  onSavePortrait,
  initialTab = 'assets',
}) => {
  const { t } = useStudioTranslation();
  const [tab, setTab] = useState<Tab>(initialTab);
  /** The definitions as the workbench has made them: the project's until something is fitted. */
  const [content, setContent] = useState<Content>(CONTENT);
  /** What each level wears, as the Level tab has picked it: the project's until something is. */
  const [dressing, setDressing] = useState<Dressing>(DRESSING);
  const changes = useMemo(
    () => [...contentChanges(CONTENT, content), ...dressChanges(DRESSING, dressing)],
    [content, dressing],
  );
  /** The page's files, shared by every tab: never disposed, each user lets go of what it holds. */
  const [store] = useState(() => createAssetStore({ sizeOf: modelFileSize }));
  /** What "Play here" asked the arena for, the next time it opens. */
  const [play, setPlay] = useState<LevelPlay | null>(null);

  return (
    <Tabs
      value={tab}
      onValueChange={(next: Tab) => setTab(next)}
      className="flex size-full min-h-0 flex-col gap-0"
    >
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b px-4 py-3">
        <div className="flex max-w-full min-w-0 items-center gap-4">
          <h1 className="text-base font-semibold">{t('workbench.title')}</h1>
          {/* On a narrow screen (a phone, timing the cuts) the tabs scroll rather than run off. */}
          <TabsList className="min-w-0 justify-start overflow-x-auto">
            <TabsTrigger value="assets">
              <BoxesIcon />
              {t('workbench.tab.assets')}
            </TabsTrigger>
            <TabsTrigger value="fit">
              <PersonStandingIcon />
              {t('workbench.tab.fit')}
            </TabsTrigger>
            <TabsTrigger value="camera">
              <VideoIcon />
              {t('workbench.tab.camera')}
            </TabsTrigger>
            <TabsTrigger value="level">
              <MapIcon />
              {t('workbench.tab.level')}
            </TabsTrigger>
            <TabsTrigger value="arena">
              <SwordsIcon />
              {t('workbench.tab.arena')}
            </TabsTrigger>
            <TabsTrigger value="cuts">
              <ScissorsIcon />
              {t('workbench.tab.cuts')}
            </TabsTrigger>
            <TabsTrigger value="bench">
              <GaugeIcon />
              {t('workbench.tab.bench')}
            </TabsTrigger>
          </TabsList>
        </div>
        <ContentActions changes={changes} onSave={onSave} />
      </header>
      <TabsContent value="assets" className="min-h-0">
        <AssetsTab content={content} dressing={dressing} store={store} />
      </TabsContent>
      <TabsContent value="fit" className="min-h-0">
        <FitTab
          content={content}
          onChange={setContent}
          store={store}
          onSavePortrait={onSavePortrait}
        />
      </TabsContent>
      <TabsContent value="camera" className="min-h-0">
        <CameraTab content={content} onChange={setContent} store={store} />
      </TabsContent>
      <TabsContent value="level" className="min-h-0">
        <LevelTab
          content={content}
          onChange={setContent}
          dressing={dressing}
          onDress={setDressing}
          store={store}
          initialLevel={play?.level}
          onPlay={(next) => {
            setPlay(next);
            setTab('arena');
          }}
        />
      </TabsContent>
      <TabsContent value="arena" className="min-h-0">
        <ArenaTab
          content={content}
          dressing={dressing}
          store={store}
          initialLevel={play?.level}
          initialCount={play?.count}
        />
      </TabsContent>
      <TabsContent value="cuts" className="min-h-0">
        <CutsTab store={store} />
      </TabsContent>
      <TabsContent value="bench" className="min-h-0">
        <BenchTab content={content} dressing={dressing} />
      </TabsContent>
    </Tabs>
  );
};

import { BoxesIcon, PersonStandingIcon, SwordsIcon } from 'lucide-react';
import { type FC, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ContentActions, type SaveContent } from '@/modules/game/components/ContentActions';
import { createAssetStore } from '@/modules/game/infra/assetStore';
import { characterFileSize } from '@/modules/game/infra/characterModels';
import { CONTENT } from '@/modules/game/infra/content';
import type { Content } from '@/modules/game/lib/content';
import { contentChanges } from '@/modules/game/lib/contentDiff';
import { ArenaTab } from '@/modules/workbench/components/ArenaTab';
import { AssetsTab } from '@/modules/workbench/components/AssetsTab';
import { FitTab } from '@/modules/workbench/components/FitTab';

type Tab = 'assets' | 'fit' | 'arena';

interface WorkbenchProps {
  /** Writes what differs from the project's files into them: given only under `pnpm dev`. */
  onSave?: SaveContent;
  /** The tab it opens on. */
  initialTab?: Tab;
}

/**
 * The workbench (`/workbench`): a quiet stage beside the game for bringing content in. Assets
 * lists every character file with its cost and what the checks say; Fit shows a character as the
 * game draws it, weapon in hand, and fits its definition with sliders; Arena runs the real game
 * in a small level with one type of enemy, slowed down or a step at a time.
 *
 * It works on its own copy of the definitions, starting from the project's files (not the
 * editor's draft): what Fit changes, Arena plays, and Export or Save to project takes to the
 * files, as the editor's do. Only one tab is drawn at a time (the others are unmounted), so only
 * one WebGL context is alive; the files they load come from one store, each fetched once.
 */
export const Workbench: FC<WorkbenchProps> = ({ onSave, initialTab = 'assets' }) => {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>(initialTab);
  /** The definitions as the workbench has made them: the project's until something is fitted. */
  const [content, setContent] = useState<Content>(CONTENT);
  const changes = useMemo(() => contentChanges(CONTENT, content), [content]);
  /** The page's files, shared by every tab: never disposed, each user lets go of what it holds. */
  const [store] = useState(() => createAssetStore({ sizeOf: characterFileSize }));

  return (
    <Tabs
      value={tab}
      onValueChange={(next: Tab) => setTab(next)}
      className="flex size-full min-h-0 flex-col gap-0"
    >
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b px-4 py-3">
        <div className="flex items-center gap-4">
          <h1 className="text-base font-semibold">{t('workbench.title')}</h1>
          <TabsList>
            <TabsTrigger value="assets">
              <BoxesIcon />
              {t('workbench.tab.assets')}
            </TabsTrigger>
            <TabsTrigger value="fit">
              <PersonStandingIcon />
              {t('workbench.tab.fit')}
            </TabsTrigger>
            <TabsTrigger value="arena">
              <SwordsIcon />
              {t('workbench.tab.arena')}
            </TabsTrigger>
          </TabsList>
        </div>
        <ContentActions changes={changes} onSave={onSave} />
      </header>
      <TabsContent value="assets" className="min-h-0">
        <AssetsTab content={content} store={store} />
      </TabsContent>
      <TabsContent value="fit" className="min-h-0">
        <FitTab content={content} onChange={setContent} store={store} />
      </TabsContent>
      <TabsContent value="arena" className="min-h-0">
        <ArenaTab content={content} store={store} />
      </TabsContent>
    </Tabs>
  );
};

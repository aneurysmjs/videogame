import { type FC, type ReactNode, useCallback, useId, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { createLatest } from '@/lib/createLatest';
import { GameView } from '@/modules/game/components/GameView';
import type { GameRuns } from '@/modules/game/hooks/useGameRuns';
import { useQualityTier } from '@/modules/game/hooks/useQualityTier';
import { createAssetStore } from '@/modules/game/infra/assetStore';
import { DEFAULT_TUNING } from '@/modules/game/infra/content';
import { loadDrawer } from '@/modules/game/infra/loadDrawer';
import { DEFAULT_LOOK } from '@/modules/game/infra/look';
import { modelFileSize } from '@/modules/game/infra/propModels';
import type { Loadout } from '@/modules/game/lib/content';
import { type Look, LOOK_BEFORE } from '@/modules/game/lib/look';
import { qualityOf } from '@/modules/game/lib/quality';
import { DEFAULT_RENDERER, type RendererChoice } from '@/modules/game/lib/renderer';
import type { GameStats } from '@/modules/game/lib/stats';
import type { Tuning } from '@/modules/game/lib/tuning';
import { EditorButton } from '@/modules/studio/components/EditorButton';
import { EditorSidebar } from '@/modules/studio/components/EditorSidebar';
import { PhysicsDebugButton } from '@/modules/studio/components/PhysicsDebugButton';
import { PhysicsDebugLegend } from '@/modules/studio/components/PhysicsDebugLegend';
import { StatsReadout } from '@/modules/studio/components/StatsReadout';
import { usePhysicsDebug } from '@/modules/studio/hooks/usePhysicsDebug';
import { useStudioTranslation } from '@/modules/studio/hooks/useStudioTranslation';
import type { TuningDraftSaver } from '@/modules/studio/hooks/useTuningDraftSaver';
import { saveChanges } from '@/modules/studio/infra/contentSave';
import { loadEditorWidth, saveEditorWidth } from '@/modules/studio/infra/editorWidth.storage';
import { clearLook, loadLook, saveLook } from '@/modules/studio/infra/look.storage';
import { loadRenderer, saveRenderer } from '@/modules/studio/infra/renderer.storage';
import { loadRenderScale, saveRenderScale } from '@/modules/studio/infra/renderScale.storage';
import { clearTuning, saveTuning } from '@/modules/studio/infra/tuning.storage';
import type { ContentChange } from '@/modules/studio/lib/contentDiff';

/**
 * Save to project: writes the changed definitions into their files through the dev server (the
 * view then throws the draft away, since the files now say the same). Only under `pnpm dev`: in a
 * build this is `undefined` and none of it (the route included) is in the bundle.
 */
const saveToProject = import.meta.env.DEV
  ? (changes: readonly ContentChange[]) => saveChanges(changes)
  : undefined;

/** The draft kept in this browser alone, as with no API: what a game given no `draft` keeps. */
const LOCAL_DRAFT: TuningDraftSaver = {
  keep: (tuning) => saveTuning(tuning),
  discard: () => clearTuning(),
  status: undefined,
};

interface EditableGameProps {
  /** The level to play, by its id: the game's own by default. */
  level?: string;
  /** The editor's settings as last saved: the game and the editor start from them. */
  savedTuning?: Tuning;
  /**
   * Where the editor's changes are kept (`useTuningDraftSaver`: this browser, and the admin's
   * account with an API). This browser alone by default.
   */
  draft?: TuningDraftSaver;
  /** Where each game's run is kept (see `GameView`). None by default. */
  runs?: GameRuns;
  /** Who plays and what she carries (see `GameView`): her own by default. */
  loadout?: Loadout;
  /** Back to the screen her loadout is picked on (see `GameView`). Not offered without. */
  onChangeLoadout?: () => void;
  /**
   * The screen shown in place of the game while her loadout is picked, given the editor's latest
   * tuning, which the game will play: the page's (`Home`), so the studio knows nothing of it.
   * While it shows, no game runs, and the editor's tuning and the page's fetched files are kept.
   */
  setup?: (tuning: Tuning) => ReactNode;
}

/**
 * The admin's game: `GameView` with the studio's tools in their places round it. The editor's
 * button and the physics debug view's in its toolbar, what frames cost over it (and, while the
 * debug view is drawn, what its colours are), and the editor's sidebar beside it. The editor's
 * settings go to the game as its `tuning`, and into the draft; its look goes to the game as its
 * `look`, and into this browser (`look.storage.ts`: the account keeps the tuning's draft alone).
 * The renderer picked there (`RendererSection`) goes to the game as its `loadDrawer`, and into this
 * browser (`renderer.storage.ts`): a game is made again when it changes, the readout names what
 * really draws, and under a game that could not be drawn there is a way back to today's. The
 * game's `quality` is this browser's tier (`useQualityTier`, a player's own preference), at the
 * render scale set there where one is (`renderScale.storage.ts`, the studio's alone).
 *
 * Play never draws the editor again: the game's reports never reach this component (only
 * `StatsReadout` reads what frames cost), and what `GameView` changes in itself leaves the sidebar
 * the same element. `EditorSidebar` is memoised, and its callbacks and stores are stable. Nor does
 * the editor's own change: the sidebar reads `tuning` (its `initialTuning`) only as it opens.
 */
export const EditableGame: FC<EditableGameProps> = ({
  level,
  savedTuning = DEFAULT_TUNING,
  draft = LOCAL_DRAFT,
  runs,
  loadout,
  onChangeLoadout,
  setup,
}) => {
  /** The editor's latest tuning: the game plays with it, and a new game starts with it. */
  const [tuning, setTuning] = useState<Tuning>(savedTuning);
  /** The editor's latest look: this browser's draft, or without one the project's. */
  const [look, setLook] = useState<Look>(() => loadLook() ?? DEFAULT_LOOK);
  /** Which renderer of three.js draws the game: this browser's choice, today's without one. */
  const [renderer, setRenderer] = useState<RendererChoice>(loadRenderer);
  /** The render scale set in the editor: this browser's, `null` (the tier's own) without one. */
  const [renderScale, setRenderScale] = useState<number | null>(loadRenderScale);
  const tier = useQualityTier();
  /** What the game is drawn with: the same object until the tier or the scale changes. */
  const quality = useMemo(() => qualityOf(tier.value, renderScale), [tier.value, renderScale]);
  /** The game is drawn as it was before it had a look, to compare: only while the editor is open. */
  const [asItWas, setAsItWas] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  /** The physics debug view is asked for (`PhysicsDebugButton`); off as a game opens. */
  const [debugOn, setDebugOn] = useState(false);
  /** The physics debug view, once it has loaded: `null` while off. */
  const debug = usePhysicsDebug(debugOn);
  /** As wide as the admin last left it (the route never prerenders, so the window is there). */
  const [editorWidth, setEditorWidth] = useState(() => loadEditorWidth(window.innerWidth));
  const editorId = useId();
  /** What frames cost, as the game reports it: only `StatsReadout` reads it. */
  const [stats] = useState(() => createLatest<GameStats | null>(null));
  /** The page's files, shared by the game and the editor's previews: each fetched once. */
  const [assets] = useState(() => createAssetStore({ sizeOf: modelFileSize }));
  const { keep: keepDraft, discard: discardDraft } = draft;
  const { t } = useStudioTranslation();

  const applyTuning = useCallback(
    (next: Tuning) => {
      setTuning(next);
      keepDraft(next);
    },
    [keepDraft],
  );

  const applyLook = useCallback((next: Look) => {
    setLook(next);
    saveLook(next);
  }, []);

  const applyRenderer = useCallback((next: RendererChoice) => {
    setRenderer(next);
    saveRenderer(next);
  }, []);
  const applyRenderScale = useCallback((next: number | null) => {
    setRenderScale(next);
    saveRenderScale(next);
  }, []);
  /** What fetches the renderer picked: another one for another pick, which starts a new game. */
  const drawer = useMemo(() => () => loadDrawer(renderer, quality), [renderer, quality]);

  const saveDraftToProject = useMemo(
    () =>
      saveToProject &&
      (async (changes: readonly ContentChange[]) => {
        await saveToProject(changes);
        discardDraft();
        // The look's file says the same now, as the content's do.
        clearLook();
      }),
    [discardDraft],
  );

  const resizeEditor = useCallback((width: number) => {
    setEditorWidth(width);
    saveEditorWidth(width);
  }, []);

  // Closed, the editor's switch is out of sight: the game is drawn with its look again.
  const closeEditor = useCallback(() => {
    setEditorOpen(false);
    setAsItWas(false);
  }, []);
  const toggleEditor = useCallback(() => {
    setEditorOpen((open) => !open);
    setAsItWas(false);
  }, []);
  const toggleDebug = useCallback(() => setDebugOn((on) => !on), []);

  if (setup) {
    return setup(tuning);
  }

  return (
    <GameView
      level={level}
      loadout={loadout}
      tuning={tuning}
      look={asItWas ? LOOK_BEFORE : look}
      loadDrawer={drawer}
      quality={quality}
      runs={runs}
      onChangeLoadout={onChangeLoadout}
      assets={assets}
      onStats={stats.set}
      tools={{
        inUse: editorOpen,
        toolbar: (
          <>
            <EditorButton open={editorOpen} editorId={editorId} onToggle={toggleEditor} />
            <PhysicsDebugButton on={debugOn} onToggle={toggleDebug} />
          </>
        ),
        overlay: (
          <div className="pointer-events-none absolute top-4 right-4 flex flex-col items-end gap-2">
            <StatsReadout stats={stats} renderer={renderer} quality={quality} />
            {debug && <PhysicsDebugLegend />}
          </div>
        ),
        debug,
        // The editor does not show beside a game that could not be drawn: the way back is here.
        failed: renderer !== DEFAULT_RENDERER && (
          <Button variant="outline" size="sm" onClick={() => applyRenderer(DEFAULT_RENDERER)}>
            {t('editor.renderer.back')}
          </Button>
        ),
        aside: editorOpen && (
          <EditorSidebar
            id={editorId}
            initialTuning={tuning}
            onTuningChange={applyTuning}
            initialLook={look}
            onLookChange={applyLook}
            asItWas={asItWas}
            onAsItWas={setAsItWas}
            renderer={renderer}
            onRendererChange={applyRenderer}
            renderScale={renderScale}
            onRenderScaleChange={applyRenderScale}
            onSave={saveDraftToProject}
            draftStatus={draft.status}
            assets={assets}
            width={editorWidth}
            onWidthChange={resizeEditor}
            onClose={closeEditor}
            className="shrink-0"
          />
        ),
      }}
    />
  );
};

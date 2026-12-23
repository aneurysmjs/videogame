import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { getI18n } from '@/lib/i18n';
import type { Manifest, ManifestEntry } from '@/modules/game/infra/assetManifest.schema';
import { createAssetStore } from '@/modules/game/infra/assetStore';
import type { ModelInspection } from '@/modules/game/lib/assetChecks';
import { type Budgets, MB } from '@/modules/game/lib/budgets';
import { TEST_CONTENT } from '@/modules/game/lib/fixtures';
import { AssetsTab } from '@/modules/studio/components/AssetsTab';

// The model preview needs WebGL: it stands in.
vi.mock('@/modules/studio/engine/modelPreview', () => ({
  createModelPreview: () => ({ play() {}, setTurn() {}, dispose() {} }),
}));

const BUDGETS: Budgets = {
  content: 10 * MB,
  bytes: { player: 3 * MB, enemy: 3 * MB, prop: 0.5 * MB, weapon: 0.5 * MB },
  triangles: { player: 20_000, enemy: 10_000, prop: 5000, weapon: 5000 },
  textureSide: { player: 2048, enemy: 2048, prop: 1024, weapon: 1024 },
  portrait: 30_000,
};

const ARMS = ['Arm', 'ForeArm', 'Hand'].flatMap((bone) => [
  `mixamorig:Right${bone}`,
  `mixamorig:Left${bone}`,
]);

/** What was read of a model with nothing wrong with it. */
const INSPECTION: ModelInspection = {
  bytes: 2 * MB,
  triangles: 8000,
  vertices: 4100,
  openEdges: 0,
  quantized: false,
  textureSides: [1024],
  extensions: [],
  skinRoots: [['mixamorig:Hips']],
  bones: ['mixamorig:Hips', ...ARMS],
  clips: [
    { name: 'Idle', duration: 4, travel: 0 },
    { name: 'Walking', duration: 1.1, travel: 0 },
  ],
  unusedBytes: 0,
};

const MODEL: ManifestEntry = {
  kind: 'player',
  bytes: 2 * MB,
  triangles: 8000,
  textureSide: 1024,
  clips: ['Idle', 'Walking'],
  source: 'Meshy.ai',
  licence: null,
  inspection: INSPECTION,
};

const MANIFEST: Manifest = {
  'characters/player/model.glb': MODEL,
  'characters/player/animations/death.glb': {
    ...MODEL,
    kind: 'clip',
    bytes: 0.5 * MB,
    triangles: 0,
    textureSide: 0,
    clips: ['death'],
    inspection: null,
  },
  'characters/brute/model.glb': {
    ...MODEL,
    kind: 'enemy',
    inspection: { ...INSPECTION, openEdges: 12 },
  },
};

/** No recordings to measure: the download is the characters'. */
const NO_SOUNDS = {};

function renderAssets() {
  render(
    <AssetsTab
      content={TEST_CONTENT}
      store={createAssetStore()}
      manifest={MANIFEST}
      budgets={BUDGETS}
      sounds={NO_SOUNDS}
    />,
  );
}

function renderAssetsIn(locale: 'es' | 'ru') {
  render(
    <I18nextProvider i18n={getI18n(locale)}>
      <AssetsTab
        content={TEST_CONTENT}
        store={createAssetStore()}
        manifest={MANIFEST}
        budgets={BUDGETS}
        sounds={NO_SOUNDS}
      />
    </I18nextProvider>,
  );
}

describe('the Assets tab', () => {
  it('shows how much of the first download the files come to', async () => {
    renderAssets();

    expect(await screen.findByText('First download: 4.50 MB of 10.00 MB')).toBeInTheDocument();
    expect(screen.getByText(/Characters 4.50 MB · sounds 0.00 MB/)).toBeInTheDocument();
  });

  it('lists every file with its kind, size and how many problems it has', () => {
    renderAssets();
    const files = within(screen.getByRole('region', { name: 'Files' }));
    const names = files.getAllByRole('button').map((button) => button.textContent);

    expect(names).toEqual([
      expect.stringMatching(/^brute1 errorEnemy · 2.00 MB · 8,000 triangles$/),
      expect.stringMatching(/^player: deathClip · 0.50 MB$/),
      expect.stringMatching(/^playerPlayer · 2.00 MB · 8,000 triangles$/),
    ]);
  });

  it('shows a file picked: what the checks say, who uses it, its facts and its clips', async () => {
    const user = userEvent.setup();
    renderAssets();

    await user.click(screen.getByRole('button', { name: /^brute/ }));
    const file = within(screen.getByRole('region', { name: 'File' }));

    expect(file.getByRole('heading', { name: 'brute' })).toBeInTheDocument();
    expect(file.getByText(/Its mesh is open \(12 edges/)).toBeInTheDocument();
    expect(file.getByText('Error:')).toBeInTheDocument();
    expect(file.getByText('Brute')).toBeInTheDocument();
    expect(file.getByText('Open: 12 edges with nothing on one side')).toBeInTheDocument();
    expect(file.getByText('Not recorded yet')).toBeInTheDocument();
    expect(file.getByText('Walking')).toBeInTheDocument();
  });

  it("counts in the player's language, its sizes and plurals", async () => {
    const user = userEvent.setup();
    renderAssetsIn('ru');
    const files = within(screen.getByRole('region', { name: 'Файлы' }));

    expect(await screen.findByText('Первая загрузка: 4.50 МБ из 10.00 МБ')).toBeInTheDocument();
    expect(
      files.getByRole('button', { name: /^brute1 ошибкаВраг · 2.00 МБ · 8\s000 треугольников$/ }),
    ).toBeInTheDocument();

    await user.click(files.getByRole('button', { name: /^brute/ }));
    const file = within(screen.getByRole('region', { name: 'Файл' }));

    expect(
      file.getByText('Незамкнутая: 12 рёбер с гранью лишь с одной стороны'),
    ).toBeInTheDocument();
    // A type of enemy is named as its file has it; the checks' reports stay English.
    expect(file.getByText('Brute')).toBeInTheDocument();
    expect(file.getByText(/Its mesh is open \(12 edges/)).toBeInTheDocument();
  });

  it('says a clip of its own is not checked, only its character’s model', async () => {
    const user = userEvent.setup();
    renderAssets();

    await user.click(screen.getByRole('button', { name: /^player: death/ }));

    expect(
      screen.getByText('A clip in a file of its own: only its character’s model is checked.'),
    ).toBeInTheDocument();
  });
});

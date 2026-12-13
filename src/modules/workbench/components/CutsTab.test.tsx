import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { getI18n } from '@/lib/i18n';
import { createAssetStore } from '@/modules/game/infra/assetStore';
import { CutsTab, type RunCuts } from '@/modules/workbench/components/CutsTab';

const REPORT = ['Cut bench: enemy-type-1', '  A cut: 13.05 ms average'];

/** A bench that runs only when told to finish. */
interface HeldBench {
  run: RunCuts;
  finish(lines: string[]): void;
  fail(error: Error): void;
}

function heldBench(): HeldBench {
  let finish: (lines: string[]) => void = () => {};
  let fail: (error: Error) => void = () => {};
  const run = vi.fn<RunCuts>(
    () =>
      new Promise((resolve, reject) => {
        finish = resolve;
        fail = reject;
      }),
  );

  return { run, finish: (lines) => finish(lines), fail: (error) => fail(error) };
}

describe('CutsTab', () => {
  it('runs the bench on the page store, says so meanwhile, and shows its report', async () => {
    const user = userEvent.setup();
    const store = createAssetStore();
    const bench = heldBench();
    render(<CutsTab store={store} run={bench.run} />);

    await user.click(screen.getByRole('button', { name: 'Run the bench' }));

    expect(bench.run).toHaveBeenCalledWith(store);
    expect(screen.getByRole('status')).toHaveTextContent('Cutting… this takes a few seconds.');
    expect(screen.getByRole('button', { name: 'Run the bench' })).toBeDisabled();

    bench.finish(REPORT);

    expect(await screen.findByLabelText('Report')).toHaveTextContent(
      'Cut bench: enemy-type-1 A cut: 13.05 ms average',
    );
    expect(screen.getByRole('status')).toHaveTextContent('');
    expect(screen.getByRole('button', { name: 'Run the bench' })).toBeEnabled();
  });

  it('says why it failed, and can be run again', async () => {
    const user = userEvent.setup();
    const bench = heldBench();
    render(<CutsTab store={createAssetStore()} run={bench.run} />);

    await user.click(screen.getByRole('button', { name: 'Run the bench' }));
    bench.fail(new Error('No enemy-type-1/model.glb: nothing to time the cuts on.'));

    expect(
      await screen.findByText(
        'The bench failed: No enemy-type-1/model.glb: nothing to time the cuts on.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run the bench' })).toBeEnabled();
  });

  it('speaks the player’s language, and leaves the report as the script prints it', async () => {
    const user = userEvent.setup();
    const bench = heldBench();
    render(
      <I18nextProvider i18n={getI18n('ru')}>
        <CutsTab store={createAssetStore()} run={bench.run} />
      </I18nextProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Запустить замер' }));
    bench.finish(REPORT);

    expect(await screen.findByLabelText('Отчёт')).toHaveTextContent('Cut bench: enemy-type-1');
  });
});

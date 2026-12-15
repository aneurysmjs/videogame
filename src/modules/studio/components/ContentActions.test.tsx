import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { describe, expect, it, vi } from 'vitest';
import { CONTENT, DEFAULT_TUNING } from '@/modules/game/infra/content';
import { ContentActions, type SaveContent } from '@/modules/studio/components/ContentActions';
import { exportChanges } from '@/modules/studio/infra/contentSave';
import { contentChanges, tunedContent } from '@/modules/studio/lib/contentDiff';

vi.mock('sonner', () => ({
  toast: { success: vi.fn<(message: string) => void>(), error: vi.fn<(message: string) => void>() },
}));

/** The shipped content with the drones' count changed: one file differs. */
const CHANGES = contentChanges(
  CONTENT,
  tunedContent(CONTENT, {
    ...DEFAULT_TUNING,
    drones: { ...DEFAULT_TUNING.drones, count: DEFAULT_TUNING.drones.count + 1 },
  }),
);

describe('ContentActions', () => {
  it('says the settings are the project’s, with nothing to export or save', () => {
    render(<ContentActions changes={[]} onSave={vi.fn<SaveContent>()} />);

    expect(screen.getByText('Same as the project’s files.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save to project' })).toBeDisabled();
  });

  it('says which files differ, and copies them as JSON', async () => {
    const user = userEvent.setup();
    render(<ContentActions changes={CHANGES} />);

    expect(screen.getByText('Differs from the project’s drones.json.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Export' }));

    expect(await navigator.clipboard.readText()).toBe(exportChanges(CHANGES));
    expect(toast.success).toHaveBeenCalledWith('Copied drones.json as JSON.');
  });

  it('has no Save to project without the dev server', () => {
    render(<ContentActions changes={CHANGES} />);

    expect(screen.queryByRole('button', { name: 'Save to project' })).not.toBeInTheDocument();
  });

  it('saves the changes to the project', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn<SaveContent>(async () => {});
    render(<ContentActions changes={CHANGES} onSave={onSave} />);

    await user.click(screen.getByRole('button', { name: 'Save to project' }));

    expect(onSave).toHaveBeenCalledWith(CHANGES);
    expect(toast.success).toHaveBeenCalledWith('Saved drones.json.');
  });

  it('says why a save failed', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn<SaveContent>(async () => {
      throw new Error('drones.json was not saved: Not a valid definition');
    });
    render(<ContentActions changes={CHANGES} onSave={onSave} />);

    await user.click(screen.getByRole('button', { name: 'Save to project' }));

    expect(toast.error).toHaveBeenCalledWith('drones.json was not saved: Not a valid definition');
    expect(screen.getByRole('button', { name: 'Save to project' })).toBeEnabled();
  });
});

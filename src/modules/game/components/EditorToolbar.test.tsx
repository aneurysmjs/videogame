import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EditorToolbar } from '@/modules/game/components/EditorToolbar';

describe('EditorToolbar', () => {
  it('gives the admin the editor button and the menu', () => {
    render(<EditorToolbar onOpenMenu={vi.fn<() => void>()} editorId="editor" />);
    const toolbar = screen.getByRole('toolbar', { name: 'Editor' });

    expect(within(toolbar).getByRole('button', { name: /Editor/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(within(toolbar).getByRole('button', { name: /Menu/ })).toBeInTheDocument();
  });

  it('says when the editor is open, and which element it is', () => {
    render(<EditorToolbar onOpenMenu={vi.fn<() => void>()} editorOpen editorId="editor" />);
    const button = screen.getByRole('button', { name: /Editor/ });

    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveAttribute('aria-controls', 'editor');
  });

  it('leaves only the menu for a player who may not edit', () => {
    render(<EditorToolbar onOpenMenu={vi.fn<() => void>()} canEdit={false} />);
    const toolbar = screen.getByRole('toolbar', { name: 'Game' });

    expect(within(toolbar).getAllByRole('button')).toHaveLength(1);
    expect(within(toolbar).getByRole('button', { name: /Menu/ })).toBeInTheDocument();
  });

  it('opens and closes the editor, and opens the menu', async () => {
    const user = userEvent.setup();
    const onToggleEditor = vi.fn<() => void>();
    const onOpenMenu = vi.fn<() => void>();
    render(<EditorToolbar onOpenMenu={onOpenMenu} onToggleEditor={onToggleEditor} />);

    await user.click(screen.getByRole('button', { name: /Editor/ }));
    await user.click(screen.getByRole('button', { name: /Menu/ }));

    expect(onToggleEditor).toHaveBeenCalledTimes(1);
    expect(onOpenMenu).toHaveBeenCalledTimes(1);
  });
});

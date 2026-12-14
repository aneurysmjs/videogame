import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SettingsNav } from '@/modules/settings/components/SettingsNav';

/** The nav over the two sections' routes, opened at `path`. */
function renderAt(path: string) {
  const root = createRootRoute({
    component: () => (
      <>
        <SettingsNav />
        <Outlet />
      </>
    ),
  });
  const sections = ['/settings/preferences', '/settings/account'].map((section) =>
    createRoute({ getParentRoute: () => root, path: section, component: () => null }),
  );
  const router = createRouter({
    routeTree: root.addChildren(sections),
    history: createMemoryHistory({ initialEntries: [path] }),
  });

  render(<RouterProvider router={router} />);

  return router;
}

describe('SettingsNav', () => {
  it('lists the sections in order, the open one marked', async () => {
    renderAt('/settings/account');
    const nav = await screen.findByRole('navigation', { name: 'Settings sections' });

    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Preferences', 'Account']);
    expect(within(nav).getByRole('link', { name: 'Account' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: 'Preferences' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('opens a section', async () => {
    const user = userEvent.setup();
    const router = renderAt('/settings/account');

    await user.click(await screen.findByRole('link', { name: 'Preferences' }));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/settings/preferences'));
  });
});

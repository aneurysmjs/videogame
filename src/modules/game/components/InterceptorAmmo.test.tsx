import { act, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createLatest } from '@/lib/createLatest';
import { InterceptorAmmo } from '@/modules/game/components/InterceptorAmmo';
import { NO_SQUAD_AMMO, type SquadAmmo } from '@/modules/game/lib/hud';

/** The readout's rows as text, in order: `Bullets20 / 20`. */
function rows(): Array<string | null> {
  const list = screen.getByLabelText('Interceptors');

  return within(list)
    .getAllByRole('term')
    .map((term) => term.parentElement?.textContent ?? null);
}

describe('InterceptorAmmo', () => {
  it('shows nothing for a squad with no interceptor', () => {
    const { container } = render(<InterceptorAmmo ammo={createLatest(NO_SQUAD_AMMO)} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('shows what each kind has left of all it holds, and follows a stop', () => {
    const ammo = createLatest<SquadAmmo>({
      bullets: { left: 20, of: 20 },
      projectiles: { left: 2, of: 2 },
    });
    render(<InterceptorAmmo ammo={ammo} />);

    expect(rows()).toEqual(['Bullets20 / 20', 'Rockets and grenades2 / 2']);

    act(() => ammo.set({ bullets: { left: 19, of: 20 }, projectiles: { left: 2, of: 2 } }));
    expect(rows()).toEqual(['Bullets19 / 20', 'Rockets and grenades2 / 2']);
  });

  it('shows a row only for a kind her squad has, and goes once it has none', () => {
    const ammo = createLatest<SquadAmmo>({ bullets: { left: 0, of: 20 }, projectiles: null });
    const { container } = render(<InterceptorAmmo ammo={ammo} />);

    expect(rows()).toEqual(['Bullets0 / 20']);

    act(() => ammo.set(NO_SQUAD_AMMO));
    expect(container).toBeEmptyDOMElement();
  });
});

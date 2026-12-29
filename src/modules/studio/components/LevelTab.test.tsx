import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createAssetStore } from '@/modules/game/infra/assetStore';
import type { Content, LevelDefinition } from '@/modules/game/lib/content';
import { TEST_CONTENT, TEST_LEVEL_DEFINITION, TEST_PROP } from '@/modules/game/lib/fixtures';
import { COVER } from '@/modules/game/lib/level';
import { NO_DRESSING } from '@/modules/game/lib/surface';
import { LevelTab, type LevelPlay } from '@/modules/studio/components/LevelTab';

/** The content as the tab last changed it, to read after each step. */
interface Latest {
  content: Content;
}

const STORE = createAssetStore();

interface HarnessProps {
  onContent: (content: Content) => void;
  onPlay: (play: LevelPlay) => void;
}

/** The tab with the content it changes held, as the workbench holds it. */
function Harness({ onContent, onPlay }: HarnessProps) {
  const [content, setContent] = useState(TEST_CONTENT);

  return (
    <LevelTab
      content={content}
      onChange={(next) => {
        setContent(next);
        onContent(next);
      }}
      dressing={NO_DRESSING}
      onDress={() => undefined}
      store={STORE}
      onPlay={onPlay}
      initialLevel={TEST_LEVEL_DEFINITION.id}
    />
  );
}

/** The map is 220 px square: ten units of floor each way and one of margin, 10 px a unit. */
const PX = 10;
const REACH = TEST_LEVEL_DEFINITION.halfExtent + 1;

/** Where on the page a place on the floor is. */
function client(x: number, z: number) {
  return { clientX: (x + REACH) * PX, clientY: (z + REACH) * PX, button: 0, pointerId: 1 };
}

function renderTab() {
  const latest: Latest = { content: TEST_CONTENT };
  const onPlay = vi.fn<(play: LevelPlay) => void>();
  render(
    <Harness
      onContent={(content) => {
        latest.content = content;
      }}
      onPlay={onPlay}
    />,
  );
  const map = screen.getByRole('application', { name: 'Test level from above' });
  vi.spyOn(map, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 0, y: 0, width: 2 * REACH * PX, height: 2 * REACH * PX }),
  );
  const level = (): LevelDefinition =>
    latest.content.levels.find(({ id }) => id === TEST_LEVEL_DEFINITION.id) ??
    latest.content.levels[0];

  return { latest, onPlay, map, level, user: userEvent.setup() };
}

describe('LevelTab', () => {
  it('draws every block by its kind, every patrol and the spawn, and says the level passes', () => {
    renderTab();

    expect(screen.getAllByRole('button', { name: /^Wall \d+, at/ })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: /^Pillar \d+, at/ })).toHaveLength(5);
    expect(screen.getAllByRole('button', { name: /^Barricade \d+, at/ })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Block \d+, at/ })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Patrol \d$/ })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'The player’s spawn, at 0, 6' })).toBeVisible();
    expect(screen.getByText('None: every check passes.')).toBeVisible();
  });

  it('moves a block dragged across the floor, snapped to half a unit', () => {
    const { map, level } = renderTab();
    const pillar = screen.getByRole('button', { name: 'Pillar 4, at 6, 0' });

    fireEvent.pointerDown(pillar, client(6, 0));
    fireEvent.pointerMove(map, client(7.3, 1.9));
    fireEvent.pointerUp(map, client(7.3, 1.9));

    expect(level().blocks[4]).toMatchObject({ min: { x: 6.5, z: 1 }, max: { x: 8.5, z: 3 } });
    expect(screen.getByRole('button', { name: 'Pillar 4, at 7.5, 2' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('resizes the block picked by a handle', () => {
    const { map, level } = renderTab();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Pillar 4, at 6, 0' }), client(6, 0));
    fireEvent.pointerUp(map, client(6, 0));

    const east = screen.getByRole('button', { name: 'Resize block 4: its east side' });
    fireEvent.pointerDown(east, client(7, 0));
    fireEvent.pointerMove(map, client(8.4, 0));
    fireEvent.pointerUp(map, client(8.4, 0));

    expect(level().blocks[4]).toMatchObject({ min: { x: 5 }, max: { x: 8.5 } });
  });

  it('moves what is picked with the arrow keys, and removes it with Delete', () => {
    const { map, level } = renderTab();
    fireEvent.pointerDown(
      screen.getByRole('button', { name: 'Pillar 0, at -6, -6' }),
      client(-6, -6),
    );
    fireEvent.pointerUp(map, client(-6, -6));

    fireEvent.keyDown(map, { key: 'ArrowRight' });
    fireEvent.keyDown(map, { key: 'ArrowUp', shiftKey: true });
    expect(level().blocks[0].min).toMatchObject({ x: -6.5, z: -9 });

    fireEvent.keyDown(map, { key: 'Delete' });
    expect(level().blocks).toHaveLength(TEST_LEVEL_DEFINITION.blocks.length - 1);
  });

  it('adds a wall in the middle, and lists the problems it makes, marked on the map', async () => {
    const { user, level } = renderTab();

    await user.click(screen.getByRole('button', { name: 'Add a wall' }));

    const wall = screen.getByRole('button', { name: 'Wall 9, at 0, 0' });
    expect(wall).toHaveAttribute('aria-pressed', 'true');
    expect(level().blocks[9]).toMatchObject({ kind: 'wall', max: { y: COVER.wall.height } });
    const problems = screen.getByRole('region', { name: /^Problems: [1-9]/ });
    const room = within(problems).getAllByRole('button', { name: /^Room/ });
    expect(room.length).toBeGreaterThan(0);
    expect(wall).toHaveClass('stroke-primary');
    // Picked in the list, the problem's blocks are marked.
    await user.click(room[0]);
    expect(room[0]).toHaveAttribute('aria-pressed', 'true');
    const marked = screen
      .getAllByRole('button', { name: /, at / })
      .filter((each) => each.classList.contains('stroke-destructive'));
    expect(marked.length).toBeGreaterThan(0);
  });

  it('draws a patrol, a click on the floor a point, finished with Enter', async () => {
    const { user, map, level } = renderTab();
    const floor = screen.getByTestId('level-floor');

    await user.click(screen.getByRole('button', { name: 'Draw a patrol' }));
    fireEvent.pointerDown(floor, client(-8.2, 7.9));
    fireEvent.pointerDown(floor, client(8.1, 8));
    expect(screen.getByText(/so far: 2/)).toBeVisible();
    fireEvent.keyDown(map, { key: 'Enter' });

    expect(level().enemies[2]).toEqual({
      patrol: [
        { x: -8, y: 0, z: 8 },
        { x: 8, y: 0, z: 8 },
      ],
    });
    expect(screen.getByRole('button', { name: 'Patrol 2' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('gives the block picked another kind, and a prop', async () => {
    const { user, map, level } = renderTab();
    fireEvent.pointerDown(
      screen.getByRole('button', { name: 'Pillar 0, at -6, -6' }),
      client(-6, -6),
    );
    fireEvent.pointerUp(map, client(-6, -6));

    await user.click(screen.getByRole('combobox', { name: 'Kind' }));
    await user.click(await screen.findByRole('option', { name: 'Barricade' }));
    await user.click(screen.getByRole('combobox', { name: 'Prop' }));
    await user.click(await screen.findByRole('option', { name: TEST_PROP.label }));

    expect(level().blocks[0]).toMatchObject({
      kind: 'barricade',
      color: COVER.barricade.color,
      max: { y: COVER.barricade.height },
      prop: TEST_PROP.id,
    });
  });

  it('opens the arena on the level as drawn, an enemy on each patrol', async () => {
    const { user, onPlay } = renderTab();

    await user.click(screen.getByRole('button', { name: 'Play here' }));

    expect(onPlay).toHaveBeenCalledWith({ level: TEST_LEVEL_DEFINITION.id, count: 2 });
  });

  it('makes a new level, refusing a file name that cannot be one or is taken', async () => {
    const { user, latest } = renderTab();

    await user.click(screen.getByRole('button', { name: 'New level' }));
    const form = screen.getByRole('form', { name: 'New level' });
    const id = within(form).getByLabelText('File name');
    const name = within(form).getByLabelText('Name');
    await user.type(id, 'Big Yard');
    await user.type(name, 'Docks');
    await user.click(within(form).getByRole('button', { name: 'Create' }));
    expect(await within(form).findByText(/^Lowercase letters, digits and dashes/)).toBeVisible();

    await user.clear(id);
    await user.type(id, TEST_LEVEL_DEFINITION.id);
    await user.click(within(form).getByRole('button', { name: 'Create' }));
    expect(await within(form).findByText('A level already has that file name.')).toBeVisible();

    await user.clear(id);
    await user.type(id, 'docks');
    await user.click(within(form).getByRole('button', { name: 'Create' }));

    expect(latest.content.levels.map(({ id: each }) => each)).toEqual(['docks', 'test-level']);
    expect(screen.getByRole('application', { name: 'Docks from above' })).toBeVisible();
    expect(screen.getByText(/nowhere to hide/)).toBeVisible();
  });
});

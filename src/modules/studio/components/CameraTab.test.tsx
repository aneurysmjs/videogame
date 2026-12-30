import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import type { CreateGameParams, Game } from '@/modules/game/engine/createGame';
import { CONTENT, GAME_LEVEL } from '@/modules/game/infra/content';
import { CAMERA_FIELDS, cameraProblems, type CameraSettings } from '@/modules/game/lib/camera';
import { defaultTuning } from '@/modules/game/lib/content';
import { lightingOf, QUALITIES } from '@/modules/game/lib/quality';
import type { TuningField } from '@/modules/game/lib/tuning';
import { Workbench } from '@/modules/studio/components/Workbench';
import { type StudioMessageKey, studioT } from '@/modules/studio/hooks/useStudioTranslation';

/** The game stands in: jsdom has no WebGL. Each game started is kept, with its handle. */
/** The game's handle, every method a mock. */
type GameMock = { [Method in keyof Game]: Mock<Game[Method]> };

/** A game the tab started: what it was given, and its handle. */
interface StartedGame {
  params: CreateGameParams;
  handle: GameMock;
}

const games = vi.hoisted(() => ({ started: [] as StartedGame[] }));

vi.mock('@/modules/game/engine/createGame', () => ({
  createGame: (_container: HTMLElement, params: CreateGameParams) => {
    const handle: GameMock = {
      setTuning: vi.fn<Game['setTuning']>(),
      setLook: vi.fn<Game['setLook']>(),
      setDrones: vi.fn<Game['setDrones']>(),
      setPaused: vi.fn<Game['setPaused']>(),
      setTimeScale: vi.fn<Game['setTimeScale']>(),
      stepOnce: vi.fn<Game['stepOnce']>(),
      setEnemyMode: vi.fn<Game['setEnemyMode']>(),
      setUntouchable: vi.fn<Game['setUntouchable']>(),
      respawnEnemies: vi.fn<Game['respawnEnemies']>(),
      setCamera: vi.fn<Game['setCamera']>(),
      lookFrom: vi.fn<Game['lookFrom']>(),
      setOverlay: vi.fn<Game['setOverlay']>(),
      drawnBy: vi.fn<Game['drawnBy']>(() => ({ renderer: 'WebGLRenderer', backend: 'WebGL 2' })),
      passes: vi.fn<Game['passes']>(() => null),
      held: vi.fn<Game['held']>(() => ({
        maps: { count: 0, bytes: 0 },
        targets: { count: 0, bytes: 0 },
        meshes: { count: 0, bytes: 0 },
        bytes: 0,
        shared: true,
      })),
      pixelRatio: vi.fn<Game['pixelRatio']>(() => 1),
      lighting: vi.fn<Game['lighting']>(() => lightingOf(QUALITIES.medium, false)),
      probes: vi.fn<Game['probes']>(() => null),
      play: vi.fn<Game['play']>(),
      played: vi.fn<Game['played']>(() => ({ enemiesDown: 0, deaths: 0, gameSeconds: 0 })),
      dispose: vi.fn<Game['dispose']>(),
    };
    games.started.push({ params, handle });
    return handle;
  },
}));

/** The camera as the project's file has it: what the tab opens on. */
const PROJECT = CONTENT.camera.settings;
const NORMAL = { tilt: PROJECT.tilt, distance: PROJECT.distance };

/** The camera's row for `key`. */
function rowOf(key: keyof CameraSettings): TuningField {
  const row = CAMERA_FIELDS.find((field) => field.key === key);
  if (!row) {
    throw new Error(`The camera has no row for "${key}"`);
  }
  return row;
}

/** A row's label as the form shows it, in English (a row keeps the key of its label). */
function labelOf(key: keyof CameraSettings): string {
  return studioT('en')(rowOf(key).label as StudioMessageKey);
}

/** The slider of the setting `key`, in the part of the form called `group`. */
async function findSlider(key: keyof CameraSettings, group: string): Promise<HTMLInputElement> {
  const name = labelOf(key);
  const label = await within(screen.getByRole('region', { name: group })).findByText(name, {
    selector: '[data-slot=field-label]',
  });
  const slider = document.querySelector<HTMLInputElement>(
    `input[type=range][aria-labelledby="${label.id}"]`,
  );
  if (!slider) {
    throw new Error(`No slider is labelled "${name}"`);
  }
  return slider;
}

/** The game running now. */
function current(): StartedGame {
  const game = games.started.at(-1);
  if (!game) {
    throw new Error('No game was started');
  }
  return game;
}

/** The settings the game running was last given. */
function given(): CameraSettings | undefined {
  return current().handle.setCamera.mock.lastCall?.[0];
}

async function renderCamera() {
  render(<Workbench initialTab="camera" />);
  await vi.waitFor(() => expect(games.started).toHaveLength(1));
  await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Normal view' })).toBeEnabled());
}

describe('the Camera tab', () => {
  beforeEach(() => {
    games.started = [];
  });

  it('is a tab of the workbench, with the real game to try the camera in', async () => {
    await renderCamera();
    const { params } = current();

    expect(screen.getByRole('tab', { name: 'Camera' })).toHaveAttribute('aria-selected', 'true');
    expect(params.level).toBe(GAME_LEVEL);
    expect(params.content?.camera.settings).toEqual(PROJECT);
    expect(params.tuning).toEqual(defaultTuning(CONTENT));
    // A quiet place to look round.
    expect(params.enemyMode).toBe('patrolling');
    expect(params.untouchable).toBe(true);
    expect(screen.getByText('Same as the project’s files.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset all' })).toBeDisabled();
  });

  it('has a slider for every setting of the camera, at the project’s value', async () => {
    await renderCamera();
    const sliders = document.querySelectorAll('input[type=range]');

    expect(sliders).toHaveLength(CAMERA_FIELDS.length);
    expect(await findSlider('distance', 'View')).toHaveValue(String(PROJECT.distance));
    expect(await findSlider('fieldOfView', 'View')).toHaveValue(String(PROJECT.fieldOfView));
    expect(await findSlider('shoulder', 'View')).toHaveValue(String(PROJECT.shoulder));
    expect(await findSlider('tiltAtTop', 'Mouse')).toHaveValue(String(PROJECT.tiltAtTop));
    // Nothing for a zoom: the wheel does nothing in the game.
    expect(screen.queryByRole('region', { name: 'Wheel' })).not.toBeInTheDocument();
    expect(await findSlider('trailUp', 'Follow')).toHaveValue(String(PROJECT.trailUp));
    expect(await findSlider('droneFadeEnd', 'Drones')).toHaveValue(String(PROJECT.droneFadeEnd));
  });

  it('sets the camera up in the game running as a slider moves, and says the file differs', async () => {
    const user = userEvent.setup();
    await renderCamera();
    const { handle } = current();

    (await findSlider('distance', 'View')).focus();
    await user.keyboard('{ArrowRight}');

    await vi.waitFor(() =>
      expect(given()?.distance).toBeCloseTo(PROJECT.distance + rowOf('distance').step),
    );
    expect(given()).toEqual({ ...PROJECT, distance: given()?.distance });
    // The normal view moved: the camera is put there to show it.
    expect(handle.lookFrom).toHaveBeenLastCalledWith({ ...NORMAL, distance: given()?.distance });
    expect(screen.getByText('Differs from the project’s camera.json.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset all' })).toBeEnabled();
    // The same game throughout: it never starts again for a slider.
    expect(games.started).toHaveLength(1);
    expect(handle.dispose).not.toHaveBeenCalled();
  });

  it('goes to a limit to show it', async () => {
    const user = userEvent.setup();
    await renderCamera();
    const { handle } = current();

    (await findSlider('tiltAtTop', 'Mouse')).focus();
    await user.keyboard('{ArrowRight}');
    await vi.waitFor(() => expect(given()?.tiltAtTop).toBe(PROJECT.tiltAtTop + 1));
    expect(handle.lookFrom).toHaveBeenLastCalledWith({ ...NORMAL, tilt: PROJECT.tiltAtTop + 1 });

    (await findSlider('tiltAtBottom', 'Mouse')).focus();
    await user.keyboard('{ArrowRight}');
    await vi.waitFor(() => expect(given()?.tiltAtBottom).toBe(PROJECT.tiltAtBottom + 1));
    expect(handle.lookFrom).toHaveBeenLastCalledWith({ ...NORMAL, tilt: PROJECT.tiltAtBottom + 1 });
  });

  it('leaves the view where it is for a setting seen from anywhere', async () => {
    const user = userEvent.setup();
    await renderCamera();
    const { handle } = current();

    (await findSlider('fieldOfView', 'View')).focus();
    await user.keyboard('{ArrowRight}');
    await vi.waitFor(() => expect(given()?.fieldOfView).toBe(PROJECT.fieldOfView + 1));
    (await findSlider('trail', 'Follow')).focus();
    await user.keyboard('{ArrowRight}');
    await vi.waitFor(() => expect(given()?.trail).toBeCloseTo(PROJECT.trail + rowOf('trail').step));

    expect(handle.lookFrom).not.toHaveBeenCalled();
  });

  it('puts the camera back at the normal view when asked', async () => {
    const user = userEvent.setup();
    await renderCamera();

    await user.click(screen.getByRole('button', { name: 'Normal view' }));

    expect(current().handle.lookFrom).toHaveBeenLastCalledWith(NORMAL);
    expect(current().handle.setCamera).not.toHaveBeenCalled();
  });

  it('says what the checks say of a camera that does not hold together', async () => {
    const user = userEvent.setup();
    await renderCamera();
    expect(screen.queryByRole('region', { name: 'What the checks say' })).not.toBeInTheDocument();

    // Looking up as far as its row goes: past the normal view's tilt.
    (await findSlider('tiltAtTop', 'Mouse')).focus();
    await user.keyboard('{End}');
    await vi.waitFor(() => expect(given()?.tiltAtTop).toBe(rowOf('tiltAtTop').max));

    const [problem] = cameraProblems({ ...PROJECT, tiltAtTop: rowOf('tiltAtTop').max });
    expect(problem).toBeDefined();
    const checks = await screen.findByRole('region', { name: 'What the checks say' });
    expect(within(checks).getByText(problem)).toBeInTheDocument();
  });

  it('puts every setting back at once with Reset all', async () => {
    const user = userEvent.setup();
    await renderCamera();
    const { handle } = current();

    (await findSlider('distance', 'View')).focus();
    await user.keyboard('{ArrowRight}');
    (await findSlider('fieldOfView', 'View')).focus();
    await user.keyboard('{ArrowRight}');
    await vi.waitFor(() => expect(given()?.fieldOfView).toBe(PROJECT.fieldOfView + 1));

    await user.click(screen.getByRole('button', { name: 'Reset all' }));

    await vi.waitFor(() => expect(given()).toEqual(PROJECT));
    expect(handle.lookFrom).toHaveBeenLastCalledWith(NORMAL);
    expect(screen.getByText('Same as the project’s files.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset all' })).toBeDisabled();
    // The sliders show the project's values again.
    expect(await findSlider('distance', 'View')).toHaveValue(String(PROJECT.distance));
    expect(await findSlider('fieldOfView', 'View')).toHaveValue(String(PROJECT.fieldOfView));
    expect(games.started).toHaveLength(1);
  });

  it('does not take the mouse when it opens, so the view stays put while the sliders are used', async () => {
    const user = userEvent.setup();
    await renderCamera();
    const { handle, params } = current();

    expect(screen.getByRole('application')).not.toHaveFocus();
    expect(handle.play).not.toHaveBeenCalled();

    // Only a button over the game, not the list of controls: nothing covers the character.
    await user.click(screen.getByRole('button', { name: 'Click to play' }));
    expect(handle.play).toHaveBeenCalledTimes(1);

    act(() => params.events?.onPointerLock?.(true));
    expect(screen.queryByRole('button', { name: 'Click to play' })).not.toBeInTheDocument();

    // Letting go of it pauses nothing: the sliders are used with the game running.
    act(() => params.events?.onPointerLock?.(false));
    expect(screen.getByRole('button', { name: 'Click to play' })).toBeInTheDocument();
    expect(handle.setPaused).not.toHaveBeenCalledWith(true);
  });

  it('pauses the game on Escape, and carries on at the next', async () => {
    const user = userEvent.setup();
    await renderCamera();
    const { handle } = current();

    screen.getByRole('application').focus();
    await user.keyboard('{Escape}');
    expect(handle.setPaused).toHaveBeenLastCalledWith(true);
    expect(screen.getByText('Paused')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(handle.setPaused).toHaveBeenLastCalledWith(false);
    expect(screen.queryByText('Paused')).not.toBeInTheDocument();
  });

  it('ends the game when the tab is left', async () => {
    const user = userEvent.setup();
    await renderCamera();
    const { handle } = current();

    await user.click(screen.getByRole('tab', { name: 'Assets' }));

    await vi.waitFor(() => expect(handle.dispose).toHaveBeenCalledTimes(1));
  });
});

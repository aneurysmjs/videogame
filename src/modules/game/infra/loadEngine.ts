/**
 * The engine's code (`createGame`, three.js, Rapier), fetched with `import()`: never at the top of a
 * route or a component, so it stays out of the prerender and of the first page load. One fetch
 * whoever asks first: `GameView` as a game starts (and the workbench's Arena and Camera tabs as
 * theirs do), and the page while the player picks her loadout (`preloadEngine`), so Start is not
 * followed by a wait for it.
 */
export function loadEngine(): Promise<typeof import('@/modules/game/engine/createGame')> {
  return import('@/modules/game/engine/createGame');
}

/**
 * Fetch the engine's code ahead of a game, once the page is idle (in a while, where the browser
 * has no idle callback): its parse should not hold up what the player is doing. A fetch that fails
 * is left for the game to meet again, and say. Returns what calls it off.
 */
export function preloadEngine(): () => void {
  const fetch = () => {
    loadEngine().catch(() => undefined);
  };

  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(fetch, { timeout: 2000 });

    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(fetch, 500);

  return () => window.clearTimeout(id);
}

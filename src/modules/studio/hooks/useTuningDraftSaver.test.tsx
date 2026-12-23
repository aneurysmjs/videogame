import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TUNING } from '@/modules/game/infra/content';
import type { Tuning } from '@/modules/game/lib/tuning';
import { loadDraft, loadDraftMark, saveDraftMark } from '@/modules/studio/infra/tuning.storage';
import type {
  SendOnCloseParams,
  SendTuningDraftParams,
} from '@/modules/studio/infra/tuningDraftRepository';
import type { AccountDraft, DraftMark } from '@/modules/studio/lib/tuningDraft';
import { DRAFT_SAVE_DELAY, useTuningDraftSaver } from './useTuningDraftSaver';

// Who owns the draft stands in: the test says which admin, if any.
const owner = vi.hoisted(() => ({ uid: 'u1' as string | null }));

vi.mock('@/modules/studio/hooks/useTuningDraftOwner', () => ({
  useTuningDraftOwner: () => owner.uid,
}));

// The API stands in: the test says how each send goes.
const api = vi.hoisted(() => ({
  sendTuningDraft: vi.fn<(params: SendTuningDraftParams) => Promise<AccountDraft>>(),
  sendTuningDraftOnClose: vi.fn<(params: SendOnCloseParams) => Promise<AccountDraft>>(),
}));

vi.mock('@/modules/studio/infra/tuningDraftRepository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/modules/studio/infra/tuningDraftRepository')>()),
  sendTuningDraft: api.sendTuningDraft,
  sendTuningDraftOnClose: api.sendTuningDraftOnClose,
}));
vi.mock('@/lib/apiClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/apiClient')>()),
  idTokenOf: async (uid: string) => `token-of-${uid}`,
}));

/** The default tuning, its drones taking turns `n` quarters of a second apart: a draft told by `n`. */
const gapped = (n: number): Tuning => ({
  ...DEFAULT_TUNING,
  squad: { ...DEFAULT_TUNING.squad, volleyGap: n / 4 },
});

const EARLIER = '2026-12-17T12:00:00+00:00';
const LATER = '2026-12-17T12:05:00+00:00';
const LATEST = '2026-12-17T12:09:00+00:00';

const mark = (state: DraftMark['state'], base: string | null = EARLIER, uid = 'u1'): DraftMark => ({
  uid,
  state,
  base,
});

/** A send held until the test answers it. */
interface Held {
  answer: (draft: AccountDraft) => void;
  fail: (error: Error) => void;
}

function heldSend(): Held {
  const held: Held = { answer: () => {}, fail: () => {} };

  api.sendTuningDraft.mockImplementationOnce(
    () =>
      new Promise<AccountDraft>((resolve, reject) => {
        held.answer = resolve;
        held.fail = reject;
      }),
  );

  return held;
}

let queryClient: QueryClient;
let visibility: DocumentVisibilityState;

beforeEach(() => {
  vi.useFakeTimers();
  owner.uid = 'u1';
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });
  api.sendTuningDraft.mockReset().mockImplementation(async ({ tuning }) => ({
    tuning,
    updatedAt: tuning && LATER,
  }));
  api.sendTuningDraftOnClose.mockReset().mockReturnValue(new Promise(() => {}));
  queryClient = new QueryClient();
  saveDraftMark(mark('synced'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  queryClient.clear();
  localStorage.clear();
});

/** The saver, as `Home` holds it, once the account's copy has been read (`settled`). */
async function renderSaver(settled = true) {
  const rendered = renderHook((ready: boolean) => useTuningDraftSaver(ready), {
    initialProps: settled,
    wrapper: ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
  // The token it holds for a page being closed.
  await act(() => vi.advanceTimersByTimeAsync(0));

  return rendered;
}

/** Lets the debounce run out, and whatever it sent be answered. */
async function changesStop() {
  await act(() => vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY));
}

function hide() {
  visibility = 'hidden';
  act(() => document.dispatchEvent(new Event('visibilitychange')));
}

async function show() {
  visibility = 'visible';
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  await act(() => vi.advanceTimersByTimeAsync(0));
}

describe('useTuningDraftSaver', () => {
  it('keeps each change here at once, and sends the latest once the changes stop', async () => {
    const { result } = await renderSaver();

    act(() => result.current.keep(gapped(4)));
    act(() => result.current.keep(gapped(5)));

    expect(loadDraft()).toEqual(gapped(5));
    expect(loadDraftMark()).toEqual(mark('unsent'));
    expect(result.current.status).toBe('saving');

    await act(() => vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY - 1));
    expect(api.sendTuningDraft).not.toHaveBeenCalled();

    await act(() => vi.advanceTimersByTimeAsync(1));

    expect(api.sendTuningDraft).toHaveBeenCalledExactlyOnceWith({ uid: 'u1', tuning: gapped(5) });
    expect(loadDraftMark()).toEqual(mark('synced', LATER));
    expect(result.current.status).toBe('saved');
  });

  it('sends one at a time, and an answer to an older draft never marks a newer one synced', async () => {
    const first = heldSend();
    const second = heldSend();
    const { result } = await renderSaver();

    act(() => result.current.keep(gapped(4)));
    await changesStop();
    act(() => result.current.keep(gapped(5)));
    await changesStop();

    // The second waits its turn.
    expect(api.sendTuningDraft).toHaveBeenCalledTimes(1);

    await act(async () => first.answer({ tuning: gapped(4), updatedAt: LATER }));

    expect(loadDraftMark()).toEqual(mark('unsent', LATER));
    expect(api.sendTuningDraft).toHaveBeenLastCalledWith({ uid: 'u1', tuning: gapped(5) });

    await act(async () => second.answer({ tuning: gapped(5), updatedAt: LATEST }));
    // React Query tells its observers on a timer of its own.
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(loadDraftMark()).toEqual(mark('synced', LATEST));
    expect(result.current.status).toBe('saved');
  });

  it('leaves the draft here, not sent, when several sends fail at once, and says so', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    api.sendTuningDraft.mockRejectedValue(new Error('offline'));
    saveDraftMark(mark('unsent'));
    const { result } = await renderSaver();

    act(() => result.current.keep(gapped(4)));
    act(() => result.current.discard());
    act(() => result.current.keep(gapped(6)));
    await changesStop();

    expect(api.sendTuningDraft.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(loadDraft()).toEqual(gapped(6));
    expect(loadDraftMark()).toEqual(mark('unsent'));
    expect(result.current.status).toBe('failed');
    expect(warn).toHaveBeenCalled();
  });

  it('sends nothing once the draft here is another admin’s, and says nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = await renderSaver();

    act(() => result.current.keep(gapped(4)));
    // Another admin signed in here meanwhile, and their read took the draft over.
    saveDraftMark(mark('synced', LATER, 'u2'));
    await changesStop();

    expect(api.sendTuningDraft).not.toHaveBeenCalled();
    expect(loadDraftMark()).toEqual(mark('synced', LATER, 'u2'));
    expect(result.current.status).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it('sends a change still waiting as the page closes, with keepalive, and marks it closing', async () => {
    const { result } = await renderSaver();

    act(() => result.current.keep(gapped(4)));
    act(() => window.dispatchEvent(new Event('pagehide')));

    expect(api.sendTuningDraftOnClose).toHaveBeenCalledExactlyOnceWith({
      token: 'token-of-u1',
      tuning: gapped(4),
    });
    expect(loadDraftMark()).toEqual(mark('closing'));

    // Its answer is never heard (the page is gone), and nothing else is sent.
    await changesStop();
    expect(api.sendTuningDraft).not.toHaveBeenCalled();
    expect(loadDraftMark()).toEqual(mark('closing'));
  });

  it('leaves a draft closing when the page unloads and its request is called off', async () => {
    // What Chrome tells a page being unloaded of its keepalive request, which goes on without it.
    api.sendTuningDraftOnClose.mockRejectedValue(new TypeError('Failed to fetch'));
    const { result } = await renderSaver();

    act(() => result.current.keep(gapped(4)));
    act(() => window.dispatchEvent(new Event('pagehide')));
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(api.sendTuningDraftOnClose).toHaveBeenCalledOnce();
    expect(loadDraftMark()).toEqual(mark('closing'));
  });

  it('sends nothing as the page closes when nothing is waiting', async () => {
    await renderSaver();

    hide();
    act(() => window.dispatchEvent(new Event('pagehide')));

    expect(api.sendTuningDraftOnClose).not.toHaveBeenCalled();
  });

  it('hears the answer when the page was only hidden, and still sends a change made since', async () => {
    let answer: (draft: AccountDraft) => void = () => {};
    api.sendTuningDraftOnClose.mockReturnValue(
      new Promise<AccountDraft>((resolve) => (answer = resolve)),
    );
    const { result } = await renderSaver();

    act(() => result.current.keep(gapped(4)));
    hide();
    expect(loadDraftMark()).toEqual(mark('closing'));

    await show();
    act(() => result.current.keep(gapped(5)));
    // The answer to the draft sent as the page was hidden comes in late.
    await act(async () => answer({ tuning: gapped(4), updatedAt: LATER }));

    expect(loadDraftMark()).toEqual(mark('unsent', LATER));

    await changesStop();

    expect(api.sendTuningDraft).toHaveBeenCalledExactlyOnceWith({ uid: 'u1', tuning: gapped(5) });
    expect(loadDraftMark()).toEqual(mark('synced', LATER));
  });

  it('marks a draft sent as the page was hidden synced when its answer comes', async () => {
    api.sendTuningDraftOnClose.mockResolvedValue({ tuning: gapped(4), updatedAt: LATER });
    const { result } = await renderSaver();

    act(() => result.current.keep(gapped(4)));
    hide();
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(loadDraftMark()).toEqual(mark('synced', LATER));

    await show();
    expect(api.sendTuningDraft).not.toHaveBeenCalled();
  });

  it('sends again, as the page comes back, a draft its send on hiding did not deliver', async () => {
    api.sendTuningDraftOnClose.mockRejectedValue(new Error('offline'));
    const { result } = await renderSaver();

    act(() => result.current.keep(gapped(4)));
    hide();
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(loadDraftMark()).toEqual(mark('unsent'));

    await show();

    expect(api.sendTuningDraft).toHaveBeenCalledExactlyOnceWith({ uid: 'u1', tuning: gapped(4) });
  });

  it('sends a change still waiting at once as the game is left', async () => {
    const { result, unmount } = await renderSaver();

    act(() => result.current.keep(gapped(4)));
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(api.sendTuningDraft).toHaveBeenCalledExactlyOnceWith({ uid: 'u1', tuning: gapped(4) });
  });

  it('throws the draft away here and on the account at once (Save to project)', async () => {
    const { result } = await renderSaver();

    act(() => result.current.keep(gapped(4)));
    act(() => result.current.discard());
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(loadDraft()).toBeNull();
    expect(api.sendTuningDraft).toHaveBeenCalledExactlyOnceWith({ uid: 'u1', tuning: null });
    expect(loadDraftMark()).toEqual(mark('synced', null));
  });

  it('sends a draft not sent yet once the account’s copy has been read, not before', async () => {
    saveDraftMark(mark('unsent'));
    const { rerender } = await renderSaver(false);

    expect(api.sendTuningDraft).not.toHaveBeenCalled();

    rerender(true);
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(api.sendTuningDraft).toHaveBeenCalledExactlyOnceWith({ uid: 'u1', tuning: null });
  });

  it('keeps the draft in this browser alone with no account to send it to', async () => {
    owner.uid = null;
    const { result } = await renderSaver();

    act(() => result.current.keep(gapped(4)));
    await changesStop();
    act(() => window.dispatchEvent(new Event('pagehide')));

    expect(loadDraft()).toEqual(gapped(4));
    // A mark left from an account: not sent, so that account's copy does not replace it.
    expect(loadDraftMark()).toEqual(mark('unsent'));
    expect(api.sendTuningDraft).not.toHaveBeenCalled();
    expect(api.sendTuningDraftOnClose).not.toHaveBeenCalled();
    expect(result.current.status).toBeUndefined();
  });
});

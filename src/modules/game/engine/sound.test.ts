import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createSoundPlayer,
  type CreateSoundPlayerParams,
  type SoundPlayer,
} from '@/modules/game/engine/sound';
import { TEST_CONTENT } from '@/modules/game/lib/fixtures';
import type { LoopTone, SoundCue } from '@/modules/game/lib/sound';

// Which sound, how loud and where is decided in lib/sound.ts and tested there. This covers the
// wiring to Web Audio, with a stand-in for the browser's audio: nothing plays until the user does
// something, a cue becomes a source with its volume and place, and dispose lets go of it all.

const SHOT: SoundCue = { name: 'playerShot', volume: 0.5, pan: -0.25 };
const HUMMING: LoopTone = { volume: 0.25, rate: 1 };
const SOUNDS = TEST_CONTENT.sounds.named;
/** Every one-shot, and every loop (the laser's hum, its sizzle). */
const RECORDINGS = Object.keys(SOUNDS).length + Object.keys(TEST_CONTENT.sounds.loops).length;
/** Each recording the sounds name, at a url of its own. */
const LIBRARY = Object.fromEntries(
  [...Object.values(SOUNDS), ...Object.values(TEST_CONTENT.sounds.loops)].map(({ file }) => [
    file,
    `/${file}`,
  ]),
);

/** A player for the test content's sounds, with the whole library. */
function soundPlayer(
  target: HTMLElement,
  params: Partial<CreateSoundPlayerParams> = {},
): SoundPlayer {
  return createSoundPlayer(target, { sounds: TEST_CONTENT.sounds, library: LIBRARY, ...params });
}

/** A volume, a side or a pitch. Eased changes land at once here: there is no time to pass. */
function param(initial: number) {
  const value = {
    value: initial,
    setTargetAtTime: vi.fn<(target: number, at: number, ease: number) => void>((target) => {
      value.value = target;
    }),
    cancelScheduledValues: vi.fn<(at: number) => void>(),
  };

  return value;
}

interface FakeSource {
  buffer: unknown;
  loop: boolean;
  playbackRate: ReturnType<typeof param>;
  stop: ReturnType<typeof vi.fn<(at?: number) => void>>;
  volume?: ReturnType<typeof param>;
  pan?: ReturnType<typeof param>;
}

/** What the stand-in decodes a recording to: the bytes it was given. */
interface FakeDecoded {
  decodedFrom: ArrayBuffer;
}

function fakeAudio() {
  const started: FakeSource[] = [];
  const node = () => ({
    connect: vi.fn<(to: unknown) => void>(),
    disconnect: vi.fn<() => void>(),
  });

  const context = {
    state: 'suspended',
    currentTime: 0,
    destination: node(),
    createGain: () => ({ ...node(), gain: param(1) }),
    createDynamicsCompressor: node,
    createStereoPanner: () => ({ ...node(), pan: param(0) }),
    createBufferSource() {
      const source = {
        buffer: null as unknown,
        loop: false,
        playbackRate: param(1),
        stop: vi.fn<(at?: number) => void>(),
        // Follow the chain the player builds: source → gain → panner.
        connect(gain: ReturnType<typeof context.createGain>) {
          Object.assign(source, { volume: gain.gain });
          gain.connect.mockImplementation((panner) => {
            Object.assign(source, { pan: (panner as { pan: ReturnType<typeof param> }).pan });
          });
        },
        disconnect: vi.fn<() => void>(),
        addEventListener: vi.fn<(type: string, listener: () => void) => void>(),
        start: () => started.push(source),
      };

      return source;
    },
    decodeAudioData: vi.fn<(data: ArrayBuffer) => Promise<FakeDecoded>>(async (data) => ({
      decodedFrom: data,
    })),
    // Like the real thing, it is not running yet when `resume()` returns.
    resume: vi.fn<() => Promise<void>>(async () => {
      await Promise.resolve();
      context.state = 'running';
    }),
    close: vi.fn<() => Promise<void>>(async () => {
      context.state = 'closed';
    }),
  };

  return { context, started };
}

describe('createSoundPlayer', () => {
  let target: HTMLDivElement;
  let player: SoundPlayer | undefined;

  const loaded = (context: ReturnType<typeof fakeAudio>['context']) =>
    vi.waitFor(async () => {
      expect(context.decodeAudioData).toHaveBeenCalledTimes(RECORDINGS);
      await Promise.all(context.decodeAudioData.mock.results.map((result) => result.value));
    });

  /** A browser with audio, where every recording loads unless its address matches `missing`. */
  function browser(missing?: string) {
    const audio = fakeAudio();

    vi.stubGlobal('AudioContext', function AudioContext() {
      return audio.context;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: !missing || !url.includes(missing),
        status: 404,
        statusText: 'Not Found',
        arrayBuffer: async () => new ArrayBuffer(8),
      })),
    );

    return audio;
  }

  beforeEach(() => {
    target = document.createElement('div');
    target.tabIndex = 0;
    document.body.append(target);
  });

  afterEach(() => {
    player?.dispose();
    player = undefined;
    target.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is silent, and harmless, where there is no Web Audio', () => {
    player = soundPlayer(target);

    expect(() => player?.play(SHOT)).not.toThrow();
    expect(() => player?.dispose()).not.toThrow();
  });

  it('stays quiet until the user does something, then plays', async () => {
    const { context, started } = browser();
    player = soundPlayer(target);
    await loaded(context);

    player.play(SHOT);
    expect(started).toHaveLength(0);

    target.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    expect(context.resume).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(context.state).toBe('running'));

    // What was asked for before the key press is gone for good, not saved up.
    expect(started).toHaveLength(0);

    player.play(SHOT);
    expect(started).toHaveLength(1);
  });

  it('plays the sound of the very key press that switched the audio on', async () => {
    const { context, started } = browser();
    player = soundPlayer(target);
    await loaded(context);

    // The jump key: it switches the audio on, and the jump it causes wants its sound at once.
    target.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
    player.play({ name: 'jump', volume: 0.3, pan: 0 });
    expect(started).toHaveLength(0);

    await vi.waitFor(() => expect(started).toHaveLength(1));
    expect(started[0].volume?.value).toBe(0.3);
  });

  it('drops a sound that waited too long for the audio to switch on', async () => {
    const { context, started } = browser();
    let finish = () => {};
    context.resume.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = () => {
            context.state = 'running';
            resolve();
          };
        }),
    );
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    player = soundPlayer(target);
    await loaded(context);

    target.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
    player.play(SHOT);

    // The browser takes a whole second to switch the audio on.
    now.mockReturnValue(2000);
    finish();
    await Promise.resolve();
    await Promise.resolve();

    expect(context.state).toBe('running');
    expect(started).toHaveLength(0);
  });

  it('starts on a click too', async () => {
    const { context } = browser();
    player = soundPlayer(target);

    target.dispatchEvent(new Event('pointerdown'));

    expect(context.resume).toHaveBeenCalledTimes(1);
  });

  it('plays a library recording by its file name, as loud and where it is told', async () => {
    const { context, started } = browser();
    context.state = 'running';
    // One new recording, and one that is also a named sound: that one is fetched only once.
    player = soundPlayer(target, {
      random: () => 0.5,
      library: { ...LIBRARY, 'voice.mp3': '/voice.mp3' },
    });
    await vi.waitFor(async () => {
      expect(context.decodeAudioData).toHaveBeenCalledTimes(RECORDINGS + 1);
      await Promise.all(context.decodeAudioData.mock.results.map((result) => result.value));
    });
    expect(fetch).toHaveBeenCalledTimes(RECORDINGS + 1);

    player.playFile('voice.mp3', { volume: 0.4, pan: 0.5 });
    player.playFile('enemy-shot.wav', { volume: 0.2, pan: 0 });
    player.playFile('voice.mp3', null);
    player.playFile('nowhere.wav', { volume: 1, pan: 0 });

    expect(started).toHaveLength(2);
    expect(started[0].volume?.value).toBe(0.4);
    expect(started[0].pan?.value).toBe(0.5);
    expect(started[1].volume?.value).toBe(0.2);
  });

  it('is silent for a named sound whose recording is not in the library, and says so', async () => {
    const { context, started } = browser();
    context.state = 'running';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { 'player-shot.wav': _gone, ...library } = LIBRARY;
    player = soundPlayer(target, { library });
    await vi.waitFor(() => expect(context.decodeAudioData).toHaveBeenCalledTimes(RECORDINGS - 1));

    player.play(SHOT);

    expect(started).toHaveLength(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('player-shot.wav'));
  });

  it('plays a cue at its volume and on its side', async () => {
    const { context, started } = browser();
    context.state = 'running';
    player = soundPlayer(target, { random: () => 0.5 });
    await loaded(context);

    player.play(SHOT);

    expect(started[0].buffer).toBeTruthy();
    expect(started[0].volume?.value).toBe(0.5);
    expect(started[0].pan?.value).toBe(-0.25);
    // The middle of the random range: no change of pitch.
    expect(started[0].playbackRate.value).toBe(1);
  });

  it('varies the pitch from one play to the next', async () => {
    const { context, started } = browser();
    context.state = 'running';
    const rolls = [0, 1];
    player = soundPlayer(target, { random: () => rolls.shift() ?? 0.5 });
    await loaded(context);

    player.play(SHOT);
    player.play(SHOT);

    expect(started[0].playbackRate.value).toBeCloseTo(1 - SOUNDS.playerShot.variation);
    expect(started[1].playbackRate.value).toBeCloseTo(1 + SOUNDS.playerShot.variation);
  });

  it('plays nothing for a sound too far away to hear', async () => {
    const { context, started } = browser();
    context.state = 'running';
    player = soundPlayer(target);
    await loaded(context);

    player.play(null);

    expect(started).toHaveLength(0);
  });

  it('carries on without a recording that fails to load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { context, started } = browser('jump');
    context.state = 'running';
    player = soundPlayer(target);
    await vi.waitFor(() =>
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('"jump"'), expect.anything()),
    );
    await vi.waitFor(() => expect(context.decodeAudioData).toHaveBeenCalledTimes(RECORDINGS - 1));
    await Promise.all(context.decodeAudioData.mock.results.map((result) => result.value));

    player.play({ name: 'jump', volume: 1, pan: 0 });
    expect(started).toHaveLength(0);

    player.play(SHOT);
    expect(started).toHaveLength(1);
  });

  it('starts a loop from silence and brings it to its tone', async () => {
    const { context, started } = browser();
    context.state = 'running';
    player = soundPlayer(target);
    await loaded(context);

    player.loop('laserHum', { volume: 0.4, rate: 1.1 });

    expect(started).toHaveLength(1);
    expect(started[0].loop).toBe(true);
    // Eased in, not switched on: the first thing it is given is silence.
    expect(started[0].volume?.setTargetAtTime).toHaveBeenCalledTimes(1);
    expect(started[0].volume?.value).toBe(0.4);
    expect(started[0].playbackRate.value).toBe(1.1);
  });

  it('keeps the one loop going however often it is told, and follows the tone', async () => {
    const { context, started } = browser();
    context.state = 'running';
    player = soundPlayer(target);
    await loaded(context);

    player.loop('laserHum', HUMMING);
    player.loop('laserHum', HUMMING);
    player.loop('laserHum', { volume: 0.5, rate: 1.3 });

    expect(started).toHaveLength(1);
    expect(started[0].volume?.value).toBe(0.5);
    expect(started[0].playbackRate.value).toBe(1.3);
    expect(started[0].stop).not.toHaveBeenCalled();
  });

  it('fades a loop out when told to stop, and starts a new one next time', async () => {
    const { context, started } = browser();
    context.state = 'running';
    player = soundPlayer(target);
    await loaded(context);

    player.loop('laserHum', HUMMING);
    player.loop('laserHum', null);

    expect(started[0].volume?.value).toBe(0);
    expect(started[0].stop).toHaveBeenCalledTimes(1);
    // Stopping what isn't playing is nothing.
    expect(() => player?.loop('laserHum', null)).not.toThrow();
    expect(started[0].stop).toHaveBeenCalledTimes(1);

    player.loop('laserHum', HUMMING);
    expect(started).toHaveLength(2);
  });

  it('hushes every loop, until the next one is asked for', async () => {
    const { context, started } = browser();
    context.state = 'running';
    player = soundPlayer(target);
    await loaded(context);

    player.loop('laserHum', HUMMING);
    player.hush();
    expect(started[0].stop).toHaveBeenCalledTimes(1);

    player.loop('laserHum', HUMMING);
    expect(started).toHaveLength(2);
  });

  it('hushes every loop while the page is hidden, and starts none until it is back', async () => {
    const { context, started } = browser();
    context.state = 'running';
    player = soundPlayer(target);
    await loaded(context);
    const hidden = vi.spyOn(document, 'hidden', 'get');

    player.loop('laserHum', HUMMING);
    player.loop('laserSizzle', HUMMING);

    // Another tab, or a minimised window: the browser runs no frames, so no step says stop.
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(started[0].stop).toHaveBeenCalledTimes(1);
    expect(started[1].stop).toHaveBeenCalledTimes(1);

    // A step that runs all the same starts nothing that nobody would be there to stop.
    player.loop('laserHum', HUMMING);
    expect(started).toHaveLength(2);

    // Back, the next step starts it again.
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    player.loop('laserHum', HUMMING);
    expect(started).toHaveLength(3);
  });

  it('does not start a loop before the audio is on', async () => {
    const { context, started } = browser();
    player = soundPlayer(target);
    await loaded(context);

    player.loop('laserHum', HUMMING);
    expect(started).toHaveLength(0);

    // Asked again once it is running, as the game does every step, it starts.
    context.state = 'running';
    player.loop('laserHum', HUMMING);
    expect(started).toHaveLength(1);
  });

  it('lets go of everything on dispose', async () => {
    const { context, started } = browser();
    context.state = 'running';
    player = soundPlayer(target);
    await loaded(context);

    player.dispose();
    expect(context.close).toHaveBeenCalledTimes(1);

    context.state = 'suspended';
    target.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    expect(context.resume).not.toHaveBeenCalled();

    context.state = 'running';
    player.play(SHOT);
    expect(started).toHaveLength(0);
    player = undefined;
  });
});

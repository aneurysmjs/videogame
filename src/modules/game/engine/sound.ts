import type { SoundsDefinition } from '@/modules/game/lib/content';
import {
  type Heard,
  type LoopName,
  type LoopTone,
  SOUND,
  type SoundCue,
  type SoundName,
} from '@/modules/game/lib/sound';

export interface SoundPlayer {
  /** Play a sound now. `null` (a sound too far away to hear) plays nothing. */
  play(cue: SoundCue | null): void;
  /**
   * Play a recording from the library by its file name (one the editor gave an enemy), as loud
   * and where `heard` says. An unknown file, or `null`, plays nothing.
   */
  playFile(file: string, heard: Heard | null): void;
  /**
   * Keep a loop sounding like `tone` from now on, or stop it with `null`. Meant to be said every
   * physics step for as long as the thing lasts: it starts the loop if it isn't going, and
   * otherwise only eases it toward the new volume and pitch.
   */
  loop(name: LoopName, tone: LoopTone | null): void;
  /**
   * Stop every loop (the game is paused). The next `loop` starts it again. The page going hidden
   * does the same by itself.
   */
  hush(): void;
  dispose(): void;
}

const SILENT: SoundPlayer = { play() {}, playFile() {}, loop() {}, hush() {}, dispose() {} };

/** How much a library recording's pitch varies from one play to the next. */
const FILE_VARIATION = 0.04;

/**
 * Seconds a sound asked for while the audio is still switching on may wait for it. Longer than
 * that and it would no longer sound like it belongs to what the player did.
 */
const LATE = 0.25;

/**
 * How quickly a loop follows what it is told, as time constants in seconds (it gets 63% of the
 * way in that time). It is told sixty times a second, in steps: eased, the steps can't be heard.
 */
const LOOP = {
  /** Coming in, slowly enough for the sound of switching on to hand over to it. */
  start: 0.12,
  /** Changes of volume and pitch after that. */
  follow: 0.06,
  /** Going out. Short, but not a click. */
  stop: 0.03,
} as const;

/** A loop that is playing: its source and its volume. Loops play in the middle. */
interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

/** A sound as it is heard, and how much its pitch may change from one play to the next. */
interface VariedCue extends Heard {
  variation: number;
}

export interface CreateSoundPlayerParams {
  /** The named sounds and loops: which recording each is (`content/sounds.json`). */
  sounds: Pick<SoundsDefinition, 'named' | 'loops'>;
  /** Every recording there is, file name → url (`SOUND_FILES`): what `sounds` names, and `playFile` plays. */
  library?: Record<string, string>;
  /** The small change of pitch from one play to the next. */
  random?: () => number;
}

/**
 * Plays the game's sounds with the Web Audio API. Which sound, how loud and on which side is
 * decided by `lib/sound.ts`; this only loads the recordings and plays what it is told.
 *
 * Browsers keep audio switched off until the user does something, so it starts on the first key
 * or click on `target` (the game's element). Until then, and for a recording that hasn't loaded
 * (or failed to), `play` does nothing: sound must never get in the way of the game. The one
 * exception is the sound of that first key or click itself (a jump, a shot): switching on takes
 * a moment, so it is played as soon as the audio is running. A named sound whose recording is not
 * in `library` is silent, and says so in the console.
 *
 * A loop lasts as long as each step says it does, so while the page is hidden (another tab, a
 * minimised window) and the browser runs no frames, every loop is hushed and none is started:
 * otherwise the last tone would play on, with no step to stop it.
 */
export function createSoundPlayer(
  target: HTMLElement,
  { sounds, library = {}, random = Math.random }: CreateSoundPlayerParams,
): SoundPlayer {
  if (typeof AudioContext === 'undefined') {
    return SILENT;
  }

  const context = new AudioContext();
  const output = context.createGain();
  output.gain.value = SOUND.master;
  // Keeps a burst of overlapping sounds (a firefight) from distorting.
  const limiter = context.createDynamicsCompressor();
  output.connect(limiter);
  limiter.connect(context.destination);

  const buffers = new Map<SoundName | LoopName, AudioBuffer>();
  const fileBuffers = new Map<string, AudioBuffer>();
  const voices = new Map<LoopName, Voice>();
  let disposed = false;
  /** Each url fetched and decoded once, though a named sound and a library file share it. */
  const loads = new Map<string, Promise<AudioBuffer>>();

  const load = (url: string) => {
    let loading = loads.get(url);
    if (!loading) {
      loading = fetch(url)
        .then((response) => {
          if (!response.ok) {
            throw new Error(`${response.status} ${response.statusText}`);
          }

          return response.arrayBuffer();
        })
        .then((data) => context.decodeAudioData(data));
      loads.set(url, loading);
    }

    return loading;
  };

  const keep = <K>(into: Map<K, AudioBuffer>, key: K, url: string) => {
    load(url)
      .then((buffer) => {
        if (!disposed) {
          into.set(key, buffer);
        }
      })
      .catch((error: unknown) => {
        if (!disposed) {
          console.warn(
            `The "${String(key)}" sound could not be loaded, so it will be silent.`,
            error,
          );
        }
      });
  };

  const recordings = [...Object.entries(sounds.named), ...Object.entries(sounds.loops)] as [
    SoundName | LoopName,
    { file: string },
  ][];
  for (const [name, { file }] of recordings) {
    const url = library[file];
    if (url === undefined) {
      console.warn(
        `The "${name}" sound is "${file}", which is not in assets/sounds/: it is silent.`,
      );
    } else {
      keep(buffers, name, url);
    }
  }
  for (const [file, url] of Object.entries(library)) {
    keep(fileBuffers, file, url);
  }

  /** Set while the audio is switching on. */
  let starting: Promise<void> | null = null;

  const unlock = () => {
    if (context.state === 'suspended' && !starting) {
      starting = context
        .resume()
        .catch(() => {})
        .finally(() => {
          starting = null;
        });
    }
  };

  function start(cue: VariedCue, buffer: AudioBuffer) {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 1 + (random() * 2 - 1) * cue.variation;
    const gain = context.createGain();
    gain.gain.value = cue.volume;
    const panner = context.createStereoPanner();
    panner.pan.value = cue.pan;

    source.connect(gain);
    gain.connect(panner);
    panner.connect(output);
    source.addEventListener(
      'ended',
      () => {
        source.disconnect();
        gain.disconnect();
        panner.disconnect();
      },
      { once: true },
    );
    source.start();
  }

  function startLoop(name: LoopName, buffer: AudioBuffer): Voice {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = context.createGain();
    // From silence: it is eased up to its volume by whoever started it.
    gain.gain.value = 0;

    source.connect(gain);
    gain.connect(output);
    source.addEventListener(
      'ended',
      () => {
        source.disconnect();
        gain.disconnect();
      },
      { once: true },
    );
    source.start();

    const voice = { source, gain };
    voices.set(name, voice);

    return voice;
  }

  function stopLoop(name: LoopName) {
    const voice = voices.get(name);

    if (!voice) {
      return;
    }

    voices.delete(name);
    const now = context.currentTime;
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setTargetAtTime(0, now, LOOP.stop);
    // Once it can no longer be heard.
    voice.source.stop(now + LOOP.stop * 8);
  }

  const page = target.ownerDocument;
  const onVisibility = () => {
    if (page.hidden) {
      hushAll();
    }
  };

  function hushAll() {
    for (const name of voices.keys()) {
      stopLoop(name);
    }
  }

  target.addEventListener('pointerdown', unlock);
  target.addEventListener('keydown', unlock);
  page.addEventListener('visibilitychange', onVisibility);

  /** Play `buffer` as `cue` says, now if the audio is on (or about to be), else not at all. */
  function playNow(cue: VariedCue, buffer: AudioBuffer) {
    if (context.state === 'running') {
      start(cue, buffer);
      return;
    }

    // Anything asked for before the user has done something is dropped: started now, it would
    // wait and burst out later, all at once.
    if (!starting) {
      return;
    }

    const asked = performance.now();
    void starting.then(() => {
      const waited = (performance.now() - asked) / 1000;

      if (!disposed && context.state === 'running' && waited < LATE) {
        start(cue, buffer);
      }
    });
  }

  return {
    play(cue) {
      const buffer = cue ? buffers.get(cue.name) : undefined;

      if (cue && buffer) {
        playNow({ ...cue, variation: sounds.named[cue.name].variation }, buffer);
      }
    },

    playFile(file, heard) {
      const buffer = fileBuffers.get(file);

      if (heard && buffer) {
        playNow({ ...heard, variation: FILE_VARIATION }, buffer);
      }
    },

    loop(name, tone) {
      const buffer = buffers.get(name);

      // Not while the audio is off, either: started now, it would be heard from the middle on.
      // Nor while the page is hidden: no step may come to stop it.
      if (!tone || !buffer || disposed || context.state !== 'running' || page.hidden) {
        stopLoop(name);
        return;
      }

      const playing = voices.get(name);
      const voice = playing ?? startLoop(name, buffer);
      const ease = playing ? LOOP.follow : LOOP.start;
      const now = context.currentTime;
      voice.gain.gain.setTargetAtTime(tone.volume, now, ease);
      voice.source.playbackRate.setTargetAtTime(tone.rate, now, LOOP.follow);
    },

    hush: hushAll,

    dispose() {
      disposed = true;
      target.removeEventListener('pointerdown', unlock);
      target.removeEventListener('keydown', unlock);
      page.removeEventListener('visibilitychange', onVisibility);
      buffers.clear();
      fileBuffers.clear();
      voices.clear();
      // Closing stops whatever is still playing and frees the audio device.
      void context.close().catch(() => {});
    },
  };
}

import droneShotUrl from '@/modules/game/assets/sounds/drone-shot.wav?url';
import enemyDownUrl from '@/modules/game/assets/sounds/enemy-down.wav?url';
import enemyShotUrl from '@/modules/game/assets/sounds/enemy-shot.wav?url';
import jumpUrl from '@/modules/game/assets/sounds/jump.wav?url';
import laserCutUrl from '@/modules/game/assets/sounds/laser-cut.wav?url';
import laserHumUrl from '@/modules/game/assets/sounds/laser-hum.wav?url';
import laserOffUrl from '@/modules/game/assets/sounds/laser-off.wav?url';
import laserOnUrl from '@/modules/game/assets/sounds/laser-on.wav?url';
import playerDownUrl from '@/modules/game/assets/sounds/player-down.wav?url';
import playerShotUrl from '@/modules/game/assets/sounds/player-shot.wav?url';
import {
  type LoopName,
  type LoopTone,
  SOUND,
  type SoundCue,
  type SoundName,
  SOUNDS,
} from '@/modules/game/lib/sound';

export interface SoundPlayer {
  /** Play a sound now. `null` (a sound too far away to hear) plays nothing. */
  play(cue: SoundCue | null): void;
  /**
   * Keep a loop sounding like `tone` from now on, or stop it with `null`. Meant to be said every
   * physics step for as long as the thing lasts: it starts the loop if it isn't going, and
   * otherwise only eases it toward the new volume, side and pitch.
   */
  loop(name: LoopName, tone: LoopTone | null): void;
  /** Stop every loop (the game is paused). The next `loop` starts it again. */
  hush(): void;
  dispose(): void;
}

/** The recording behind each sound. To change a sound, replace its file. */
const FILES: Record<SoundName | LoopName, string> = {
  playerShot: playerShotUrl,
  droneShot: droneShotUrl,
  enemyShot: enemyShotUrl,
  enemyDown: enemyDownUrl,
  playerDown: playerDownUrl,
  jump: jumpUrl,
  laserOn: laserOnUrl,
  laserOff: laserOffUrl,
  laserCut: laserCutUrl,
  laserHum: laserHumUrl,
};

const SILENT: SoundPlayer = { play() {}, loop() {}, hush() {}, dispose() {} };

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
  /** Changes of volume, side and pitch after that. */
  follow: 0.06,
  /** Going out. Short, but not a click. */
  stop: 0.03,
} as const;

/** A loop that is playing: its source and the nodes it goes through. */
interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  panner: StereoPannerNode;
}

/**
 * Plays the game's sounds with the Web Audio API. Which sound, how loud and on which side is
 * decided by `lib/sound.ts`; this only loads the recordings and plays what it is told.
 *
 * Browsers keep audio switched off until the user does something, so it starts on the first key
 * or click on `target` (the game's element). Until then, and for a recording that hasn't loaded
 * (or failed to), `play` does nothing: sound must never get in the way of the game. The one
 * exception is the sound of that first key or click itself (a jump, a shot): switching on takes
 * a moment, so it is played as soon as the audio is running. `random` gives the small change of
 * pitch from one play to the next.
 */
export function createSoundPlayer(
  target: HTMLElement,
  random: () => number = Math.random,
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
  const voices = new Map<LoopName, Voice>();
  let disposed = false;

  for (const [name, url] of Object.entries(FILES) as [SoundName | LoopName, string][]) {
    fetch(url)
      .then((response) => {
        if (!response.ok) {
          throw new Error(`${response.status} ${response.statusText}`);
        }

        return response.arrayBuffer();
      })
      .then((data) => context.decodeAudioData(data))
      .then((buffer) => {
        if (!disposed) {
          buffers.set(name, buffer);
        }
      })
      .catch((error: unknown) => {
        if (!disposed) {
          console.warn(`The "${name}" sound could not be loaded, so it will be silent.`, error);
        }
      });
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

  function start(cue: SoundCue, buffer: AudioBuffer) {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 1 + (random() * 2 - 1) * SOUNDS[cue.name].variation;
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
    const panner = context.createStereoPanner();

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

    const voice = { source, gain, panner };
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

  target.addEventListener('pointerdown', unlock);
  target.addEventListener('keydown', unlock);

  return {
    play(cue) {
      const buffer = cue ? buffers.get(cue.name) : undefined;

      if (!cue || !buffer) {
        return;
      }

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
    },

    loop(name, tone) {
      const buffer = buffers.get(name);

      // Not while the audio is off, either: started now, it would be heard from the middle on.
      if (!tone || !buffer || disposed || context.state !== 'running') {
        stopLoop(name);
        return;
      }

      const playing = voices.get(name);
      const voice = playing ?? startLoop(name, buffer);
      const ease = playing ? LOOP.follow : LOOP.start;
      const now = context.currentTime;
      voice.gain.gain.setTargetAtTime(tone.volume, now, ease);
      voice.panner.pan.setTargetAtTime(tone.pan, now, LOOP.follow);
      voice.source.playbackRate.setTargetAtTime(tone.rate, now, LOOP.follow);
    },

    hush() {
      for (const name of voices.keys()) {
        stopLoop(name);
      }
    },

    dispose() {
      disposed = true;
      target.removeEventListener('pointerdown', unlock);
      target.removeEventListener('keydown', unlock);
      buffers.clear();
      voices.clear();
      // Closing stops whatever is still playing and frees the audio device.
      void context.close().catch(() => {});
    },
  };
}

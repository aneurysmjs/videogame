import droneShotUrl from '@/modules/game/assets/sounds/drone-shot.wav?url';
import enemyDownUrl from '@/modules/game/assets/sounds/enemy-down.wav?url';
import enemyShotUrl from '@/modules/game/assets/sounds/enemy-shot.wav?url';
import jumpUrl from '@/modules/game/assets/sounds/jump.wav?url';
import playerDownUrl from '@/modules/game/assets/sounds/player-down.wav?url';
import playerShotUrl from '@/modules/game/assets/sounds/player-shot.wav?url';
import { SOUND, type SoundCue, type SoundName, SOUNDS } from '@/modules/game/lib/sound';

export interface SoundPlayer {
  /** Play a sound now. `null` (a sound too far away to hear) plays nothing. */
  play(cue: SoundCue | null): void;
  dispose(): void;
}

/** The recording behind each sound. To change a sound, replace its file. */
const FILES: Record<SoundName, string> = {
  playerShot: playerShotUrl,
  droneShot: droneShotUrl,
  enemyShot: enemyShotUrl,
  enemyDown: enemyDownUrl,
  playerDown: playerDownUrl,
  jump: jumpUrl,
};

const SILENT: SoundPlayer = { play() {}, dispose() {} };

/**
 * Seconds a sound asked for while the audio is still switching on may wait for it. Longer than
 * that and it would no longer sound like it belongs to what the player did.
 */
const LATE = 0.25;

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

  const buffers = new Map<SoundName, AudioBuffer>();
  let disposed = false;

  for (const [name, url] of Object.entries(FILES) as [SoundName, string][]) {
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

    dispose() {
      disposed = true;
      target.removeEventListener('pointerdown', unlock);
      target.removeEventListener('keydown', unlock);
      buffers.clear();
      // Closing stops whatever is still playing and frees the audio device.
      void context.close().catch(() => {});
    },
  };
}

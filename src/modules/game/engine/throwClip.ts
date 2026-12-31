import * as THREE from 'three';

export interface ThrowClipSyncParams {
  /** Seconds into the clip. */
  time: number;
  /** How much of it her body above the hips takes, and how much her hips and legs do: 0 to 1. */
  upper: number;
  lower: number;
}

/**
 * A throw's clip laid over a character's others. The mixer shares a body out by whole clips, and
 * a throw takes only a part of one on the move: her legs go on running under it. So it is laid on
 * after the mixer has played, bone by bone, as the arms are bent to a weapon.
 */
export interface ThrowClip {
  /** Once a frame, after the animator (`createAnimator`) has posed the body. */
  sync(params: ThrowClipSyncParams): void;
}

/** The bones a throw leaves to how she moves, unless she stands: her hips and her legs. */
const LOWER = /hips|leg|foot|toe/i;

/** One bone's turn or place, as the clip has it. */
interface Laid {
  lower: boolean;
  /** The clip's value at a moment, as an array. */
  at: THREE.Interpolant;
  value: THREE.Quaternion | THREE.Vector3;
  /** What the mixer had there, and what was laid over it. */
  base: number[];
  laid: number[];
}

/** Lay `clip` over whatever poses `target`: a fitted model's body, or a copy of it. */
export function createThrowClip(clip: THREE.AnimationClip, target: THREE.Object3D): ThrowClip {
  const parts = clip.tracks.flatMap((track): Laid[] => {
    const [name, property] = track.name.split('.');
    const bone = target.getObjectByName(name);
    if (!bone || (property !== 'quaternion' && property !== 'position')) {
      return [];
    }
    const buffer = new Float32Array(track.getValueSize());

    return [
      {
        lower: LOWER.test(name),
        at:
          property === 'quaternion'
            ? new THREE.QuaternionLinearInterpolant(track.times, track.values, 4, buffer)
            : new THREE.LinearInterpolant(track.times, track.values, 3, buffer),
        value: bone[property],
        base: [],
        laid: [],
      },
    ];
  });
  const turn = new THREE.Quaternion();
  const place = new THREE.Vector3();
  let laid = false;

  return {
    sync({ time, upper, lower }) {
      const shows = upper > 0 || lower > 0;
      if (!shows && !laid) {
        return;
      }
      laid = shows;

      for (const part of parts) {
        const weight = part.lower ? lower : upper;
        // The mixer writes only what has changed: held still, a bone is still as it was laid here
        // last, and laying it again over itself would creep.
        const now = part.value.toArray();
        if (part.laid.length > 0 && now.every((value, index) => value === part.laid[index])) {
          part.value.fromArray(part.base);
        }
        part.laid = [];
        if (weight === 0) {
          continue;
        }

        part.base = part.value.toArray();
        const values = part.at.evaluate(time) as ArrayLike<number>;
        if (part.value instanceof THREE.Quaternion) {
          part.value.slerp(turn.fromArray(values), weight);
        } else {
          part.value.lerp(place.fromArray(values), weight);
        }
        part.laid = part.value.toArray();
      }
    },
  };
}

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createCharacterView, fitModel } from '@/modules/game/engine/character';
import { CHARACTER_TUNING } from '@/modules/game/lib/character';
import { createPlayerState } from '@/modules/game/lib/physics';

/** A one-bone skinned box, `height` tall, standing `lift` above its origin and off to one side. */
function skinnedModel({ height, lift }: { height: number; lift: number }): THREE.Group {
  const geometry = new THREE.BoxGeometry(height / 4, height, height / 8);
  geometry.translate(3, lift + height / 2, -2);
  const count = geometry.attributes.position.count;
  geometry.setAttribute(
    'skinIndex',
    new THREE.Uint16BufferAttribute(
      Array.from({ length: count * 4 }, () => 0),
      4,
    ),
  );
  geometry.setAttribute(
    'skinWeight',
    new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4),
  );

  const hips = new THREE.Bone();
  hips.name = 'Hips';
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
  mesh.add(hips);
  mesh.bind(new THREE.Skeleton([hips]));

  const scene = new THREE.Group();
  scene.add(mesh);
  return scene;
}

const clip = (name: string) => new THREE.AnimationClip(name, 1.1, []);

describe('fitModel', () => {
  it('stands the model on its origin, centred over it, and measures it', () => {
    // Exported in centimetres, the way a rig often is.
    const scene = skinnedModel({ height: 170, lift: 20 });
    const fitted = fitModel({ scene, animations: [] });

    fitted.body.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(fitted.body);

    expect(fitted.height).toBeCloseTo(170);
    expect(box.min.y).toBeCloseTo(0);
    expect((box.min.x + box.max.x) / 2).toBeCloseTo(0);
    expect((box.min.z + box.max.z) / 2).toBeCloseTo(0);
  });

  it('makes every part cast a shadow and able to fade, and never culls the skinned mesh', () => {
    const fitted = fitModel({ scene: skinnedModel({ height: 2, lift: 0 }), animations: [] });
    const mesh = fitted.scene.children[0] as THREE.SkinnedMesh;

    expect(mesh.castShadow).toBe(true);
    expect((mesh.material as THREE.Material).transparent).toBe(true);
    expect(mesh.frustumCulled).toBe(false);
  });

  it('picks the walk and the idle clips out by name', () => {
    const walking = clip('Armature|Walking|baselayer');
    const idle = clip('Idle');
    const fitted = fitModel({
      scene: skinnedModel({ height: 2, lift: 0 }),
      animations: [idle, clip('Wave'), walking],
    });

    expect(fitted.walk).toBe(walking);
    expect(fitted.idle).toBe(idle);
  });

  it('picks each part out of a Meshy "All Added" file, by its plainest name', () => {
    const names = [
      'Running',
      'Walking',
      'Dead',
      'Fall_Dead_from_Abdominal_Injury',
      'Groovy_Walk',
      'Hip_Hop_Dance_3',
      'Idle',
      'Regular_Jump',
      'Walk_Backward',
      'Walking_Woman',
    ];
    const fitted = fitModel({
      scene: skinnedModel({ height: 2, lift: 0 }),
      animations: names.map(clip),
    });

    expect({
      walk: fitted.walk?.name,
      run: fitted.run?.name,
      back: fitted.back?.name,
      idle: fitted.idle?.name,
      jump: fitted.jump?.clip.name,
      death: fitted.death?.name,
    }).toEqual({
      walk: 'Walking',
      run: 'Running',
      back: 'Walk_Backward',
      idle: 'Idle',
      jump: 'Regular_Jump',
      death: 'Dead',
    });
  });

  it('walks with the run when there is no walk', () => {
    const running = clip('Running');
    const fitted = fitModel({ scene: skinnedModel({ height: 2, lift: 0 }), animations: [running] });

    expect(fitted.walk).toBe(running);
  });

  it('takes the first clip that is not an idle as the walk when none is named like one', () => {
    const only = clip('Armature|clip0|baselayer');
    const fitted = fitModel({ scene: skinnedModel({ height: 2, lift: 0 }), animations: [only] });

    expect(fitted.walk).toBe(only);
    expect(fitted.idle).toBeNull();
  });

  it('finds the jump, when it leaves the ground and lands, and keeps its hips from rising', () => {
    const times = [0, 0.25, 0.5, 0.8, 1.1, 1.3, 1.9];
    const heights = [90, 64, 90, 140, 87, 64, 90];
    const hips = new THREE.VectorKeyframeTrack(
      'Hips.position',
      times,
      heights.flatMap((y) => [0, y, 0]),
    );
    const jump = new THREE.AnimationClip('jump', 1.9, [hips]);
    const walking = clip('Walking');

    const fitted = fitModel({
      scene: skinnedModel({ height: 2, lift: 0 }),
      animations: [jump, walking],
    });
    const lifted = fitted.jump?.clip.tracks[0].values ?? [];

    expect(fitted.walk).toBe(walking);
    // Clip times are stored as 32-bit floats.
    expect(fitted.jump?.phases).toEqual({
      takeoff: 0.5,
      landing: expect.closeTo(1.1),
      duration: expect.closeTo(1.9),
    });
    // Never above standing (the physics lifts her), but the crouches stay.
    expect(Array.from({ length: times.length }, (_, index) => lifted[index * 3 + 1])).toEqual([
      90, 64, 90, 90, 87, 64, 90,
    ]);
    // The clip it was given is left as it was: it is shared between games.
    expect(hips.values[3 * 3 + 1]).toBe(140);
  });

  it('copes with a model that has no clips at all', () => {
    const fitted = fitModel({ scene: skinnedModel({ height: 2, lift: 0 }), animations: [] });

    expect(fitted.walk).toBeNull();
    expect(fitted.idle).toBeNull();
  });
});

describe('createCharacterView', () => {
  it('draws the capsule without a model, and syncs and disposes without one', () => {
    const view = createCharacterView(null);

    expect(view.root.children).toHaveLength(1);
    view.sync({
      player: createPlayerState({ x: 0, y: 0, z: 0 }),
      alive: true,
      frameTime: 1 / 60,
      tuning: CHARACTER_TUNING,
    });
    view.dispose();
  });
});

// A white studio for one object: soft panels to reflect, one soft shadow, a ground without a horizon.
import * as THREE from 'three';
import type { Model } from 'kinelume/kiln';
import { defineWorld, ease, shown, studio } from 'kinelume/world';
import mug from '../models/mug';

export default defineWorld<{ ground: string; vertical: boolean }>(async (ctx, { ground, vertical }) => {
  const { scene, root } = ctx;
  // `shown` works the tone curve backwards, so this is the same colour as `ground` in the CSS.
  const paper = shown(ctx, ground);
  scene.background = paper;
  scene.fog = new THREE.Fog(paper, 12, 30);
  await ctx.environment(studio([
    { size: [8, 4], intensity: 3.2, position: [0, 7, 2] },
    { size: [3, 6], intensity: 2.6, position: [-7, 2, 4] },
    { size: [2, 6], intensity: 2, position: [7, 2, 3] },
  ], { ambient: '#a9a6a0' }), { intensity: 0.8 });
  const key = new THREE.DirectionalLight('#fff6ea', 2.4);
  key.position.set(-3, 6, 4);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1, far: 20 });
  key.shadow.normalBias = 0.02;
  ctx.soften(key, 0.5);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: '#2a2018', opacity: 0.3 }));
  floor.receiveShadow = true;
  const object = ((await mug({}, ctx)) as Model).toObject();
  root.add(key, floor, object);

  return {
    // Everything is placed from `t` alone: frames are drawn in any order, several times each.
    update(t) {
      const p = ease('outCubic', t / 1.6);
      object.position.y = 1.4 * (1 - p);
      object.rotation.y = (-150 * (1 - p) + 24 - 5 * t) * (Math.PI / 180);
    },
    // Wide, the object stands right of the words; tall, below them and nearer.
    camera: (t) => {
      const target: [number, number, number] = vertical ? [0.12, 1.02, 0] : [-0.75, 0.62, 0];
      return { target, position: [target[0], target[1] + 0.75, vertical ? 5.6 : 4.4 - 0.05 * t], fov: vertical ? 34 : 28, aperture: 0.02 };
    },
  };
});

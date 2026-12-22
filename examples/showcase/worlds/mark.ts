// The mark, cut from solid with Kiln: the bar and the lower ray in ink, the upper ray made of light.
import * as THREE from 'three';
import { finish, form, model, outline, part } from 'kinelume/kiln';
import { defineWorld } from 'kinelume/world';
import { bar, box, colours, lit, ray, type Point } from '../../../brand/mark';
import { daylight, mix, settle, smooth, workshop } from './kit';

/** The mark is this high; its foot stands on the floor. */
const HEIGHT = 3.2;
const S = HEIGHT / box.height, FLOOR = -HEIGHT / 2;

export default defineWorld<{ vertical: boolean; still?: boolean }>(async (ctx, { vertical, still = false }) => {
  const light = await daylight(ctx, FLOOR, { near: 18, far: 46 });
  light.key.intensity = 2.7;
  const shape = (points: Point[]) => outline.polygon(points.map(([x, y]) => [(x - box.x - box.width / 2) * S, (box.y + box.height / 2 - y) * S]));
  const solid = (points: Point[]) => shape(points).extrude(0.66, { bevel: 0.022, bevelSegments: 4 });
  const flare = new THREE.MeshPhysicalMaterial({ color: '#b52c05', roughness: 0.5, envMapIntensity: 0.35, emissive: '#ff4a14' });
  const ink = finish.enamel(colours.ink, { coat: 0.7, rough: 0.34, name: 'ink' });
  const object = workshop({ flare })(model({
    bar: part(solid(bar), ink), ray: part(solid(ray), ink), lit: part(solid(lit), finish.enamel(colours.flare, { name: 'flare' })),
  }));
  ctx.root.add(object);
  const [stem, lower, upper] = ['bar', 'ray', 'lit'].map((n) => object.getObjectByName(n)!) as [THREE.Object3D, THREE.Object3D, THREE.Object3D];
  const glow = new THREE.PointLight(colours.flare, 0, 7, 1.7);
  glow.position.set(0.7, 1.2, 1.3);
  ctx.root.add(glow);
  return {
    update(t) {
      const T = still ? 10 : t;
      light.follow(1);
      // The bar comes down first; the rays open from its middle, the way light leaves a slit.
      stem.position.y = 5 * (1 - settle(-0.1, 0.55, T));
      const open = (o: THREE.Object3D, at: number, way: number) => { const p = settle(at, at + 0.9, T); o.visible = p > 0; o.position.set(mix(-0.2, 0, p), 0, mix(-1.4, 0, p)); o.scale.setScalar(Math.max(0.001, p)); o.rotation.x = way * (1 - p) * 0.9; };
      open(lower, 0.5, 1);
      open(upper, 0.75, -1);
      const on = smooth(1.35, 1.5, T);
      flare.emissiveIntensity = 0.05 + 0.2 * on * (1 + 2.5 * Math.exp(-6 * Math.max(0, T - 1.45)));
      glow.intensity = 2.5 * on;
    },
    camera(t) {
      const a = ((still ? 24 : mix(38, 17, smooth(0, 5, t) * 0.7 + 0.3 * (t / 6))) * Math.PI) / 180, r = vertical ? 13 : 9.6;
      const target: [number, number, number] = vertical ? [0, 1.35, 0] : [2.15 + Math.max(0, ctx.width / ctx.height - 16 / 9) * 1.15, 0.08, 0];
      return { target, position: [target[0] + Math.sin(a) * r, target[1] + 0.9, Math.cos(a) * r], fov: 31, aperture: 0.03 };
    },
  };
});

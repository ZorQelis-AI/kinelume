// Shots 4 and 8: what he sees when he looks down. First the envelope, in the morning, held for the thousandth time; at the
// end the drawing that was inside, by the light of his own lamp.
import * as THREE from 'three';
import { defineWorld } from 'kinelume/world';
import { flowers, grass, land } from '../look/nature';
import { HOURS, createLook, smooth } from '../look/paint';
import { ramp, sheet } from '../look/stage';
import { BODY, pieces } from '../models/bertil';

export default defineWorld<{ shot: 'letter' | 'drawing' }>(async (ctx, { shot }) => {
  const look = createLook(ctx, { reach: 2.4 }), night = shot === 'drawing', { root } = ctx;
  if (night) look.hour({ ...HOURS.dusk, fill: 1.7, power: 0.9 }, undefined, 0, [0, 1, 0]);
  else look.hour({ ...HOURS.morning, sun: [0.62, 0.62, 0.55], light: '#fff7ea', sky: '#c6d0cc', thick: 0.01, power: 1.75, fill: 1.15 }, undefined, 0, [0, 1, 0]);
  // The ground a long way below, out of focus.
  const world = new THREE.Group();
  root.add(world);
  land(look, 14, 14, () => 0, night ? '#4a5a3a' : '#77814b');
  grass(look, { count: 26000, seeds: 0.1, dark: night ? '#33452c' : '#4c5d31', light: night ? '#66784a' : '#a3a85c', width: 0.013, place: (r) => [r.range(-2.6, 2.6), r.range(-2.4, 1.6), 0.4] });
  for (const [kind, seed] of [['daisy', 3], ['cornflower', 5], ['poppy', 8], ['buttercup', 9]] as const) flowers(look, { kind, seed, count: 46, face: [0, 1, 0.3], place: (r) => [r.range(-2.4, 2.4), r.range(-2.2, 1.2), 0.5] });

  // He looks down at it: the sheet leans back, the lens looks along his light.
  const held = new THREE.Group();
  held.position.set(0, 1.22, 0); held.rotation.x = -0.86;
  root.add(held);
  const w = night ? 0.31 : 0.262, h = night ? 0.219 : 0.18, paper = sheet(look, ctx, night ? 'drawing' : 'envelope', w, h, { curl: night ? 0.013 : 0.007 });
  held.add(paper);
  const wear = { red: { patch: 0.14, stray: 0.15, rust: 0.42 }, cream: { patch: 0.07, stray: 0.1, rust: 0.42, shine: 0.25 }, iron: { patch: 0.06, stray: 0.2, shine: 0.25 }, navy: { patch: 0.07, stray: 0.16, shine: 0.2 }, brass: { patch: 0.05, stray: 0.14 } };
  const dress = look.finished(wear), p = pieces();
  /** A hand at the edge of the sheet: fingers behind it, the thumb on its face. */
  const arm = (s: 1 | -1) => {
    const side = s < 0 ? 'handR' : 'handL', g = new THREE.Group(), hand = p[side].toObject(dress), fore = p[s < 0 ? 'foreR' : 'foreL'].toObject(dress);
    fore.position.y = BODY.fore; g.add(hand, fore);
    for (let i = 0; i < 3; i++) { const f = hand.getObjectByName(`f${i}`)!; f.rotation.x = 0.1 - i * 0.03; f.getObjectByName('tip')!.rotation.x = -0.14; }
    held.add(g);
    return { g, thumb: hand.getObjectByName('thumb')!, tip: hand.getObjectByName('thumb')!.getObjectByName('tip')!, fore };
  };
  const right = arm(-1), left = arm(1);
  // On the screen his left hand is on the left: we look with his eyes.
  const place = (a: typeof right, s: 1 | -1, out: number, up: number, turn: number) => {
    a.g.position.set(s * (w / 2 + out), up, -0.021);
    a.g.rotation.set(0.06, 0, (-s * (90 + turn) * Math.PI) / 180);
  };

  const lamp = new THREE.SpotLight(night ? '#ffdcae' : '#ffe6c2', 0, 6, 0.36, 0.9, 1.2);
  lamp.position.set(0.05, 1.86, 0.55); lamp.target.position.set(0, 1.2, 0); lamp.castShadow = true; lamp.shadow.mapSize.set(1024, 1024); lamp.shadow.bias = -0.0006; lamp.shadow.camera.near = 0.1; ctx.soften(lamp, 0.03);
  root.add(lamp, lamp.target);

  return {
    update(t) {
      const sway = Math.sin(t * 1.3) * 0.006, open = night ? smooth(-0.15, 0.75, t) : 1;
      held.rotation.set(-0.86 + 0.012 * Math.sin(t * 0.9), 0, 0.018 + sway * 0.8); held.position.y = 1.22 + 0.0016 * Math.sin(t * 1.9) - 0.035 * (1 - open);
      if (night) held.rotation.x -= 0.42 * (1 - open);
      place(right, 1, 0.054, -0.088 - 0.002 * Math.sin(t), 34); place(left, -1, 0.054, -0.094, 34);
      // The thumb goes over the place where the name was, as it always does.
      const rub = night ? 0 : ramp(t, [0.9, 0], [1.6, 1], [2.3, 0.35], [2.9, 1]);
      for (const [a, s] of [[right, 1], [left, -1]] as const) { a.thumb.rotation.set(-0.62, 0, s * (0.12 + (s > 0 ? 0.3 * rub : 0))); a.tip.rotation.x = 0.42; }
      lamp.position.x = 0.05 + 0.05 * Math.sin(t * 0.8); lamp.target.position.x = 0.02 * Math.sin(t * 0.8 + 0.4);
      lamp.intensity = night ? 0.5 + 0.85 * smooth(0.2, 3.6, t) + 0.03 * Math.sin(t * 9) : 0.3;
    },
    camera: (t) => {
      const near = night ? 0.6 - 0.026 * t : 0.53 - 0.018 * t, a = 0.86, x = night ? 0 : 0.012 - 0.006 * t;
      return { position: [x, 1.22 + Math.sin(a) * near + 0.004, Math.cos(a) * near], target: [x * 0.6, 1.216, 0], fov: 32, aperture: 0.009, roll: night ? 0.4 : -1.2 + 0.3 * t };
    },
    look: () => ({ exposure: night ? 0.12 : 0, glow: 0.04 }),
  };
});

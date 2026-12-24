// Shots 1 and 2: the road, the bus with a tree in it, a light a long way off; and then the one who carries it.
import * as THREE from 'three';
import { form, normals, random, type Vec3 } from 'kinelume/kiln';
import { defineWorld } from 'kinelume/world';
import { createBertil } from '../look/actor';
import { bush, fir, flowers, grass, land, leaves, plant, ridge, tree } from '../look/nature';
import { HOURS, createLook, mix, smooth } from '../look/paint';
import { gait, lie, put, ramp, shafts, worn } from '../look/stage';
import { POLE, bus, pole } from '../models/things';
import { STEPS } from '../story';

/** The middle of the road at a distance. */
const roadX = (z: number) => 0.35 + 0.75 * Math.sin(z * 0.075 + 0.35);
const BUS: Vec3 = [-4.75, -0.3, -4.6], TURN = -24;

export default defineWorld<{ shot: 'road' | 'meet' }>(async (ctx, { shot }) => {
  const look = createLook(ctx, { reach: shot === 'road' ? 13 : 8 }), far = shot === 'road';
  look.hour(HOURS.morning, HOURS.morning, 0, far ? [-1, 0, -3] : [0, 0, -2.5]);
  look.dome();
  const way = (x: number, z: number) => Math.abs(x - roadX(z)), height = lie(way, 0.16);
  land(look, 70, 90, (x, z) => height(x, z), '#77804a', { ...worn('abs(abs(p.x - (0.35 + 0.75 * sin(p.y * 0.075 + 0.35))) - 0.52)', '#a6946c', 0.2), cells: [120, 150], at: [0, -28] });

  // Grass: tall in front of the lens, shorter on the crown of the road, none in the ruts.
  const rut = (x: number, z: number) => Math.abs(way(x, z) - 0.52);
  grass(look, { count: far ? 82000 : 60000, seeds: 0.14, ground: height, dark: '#4c5d31', light: '#a0a65a', place: (r) => {
    const z = far ? 8.4 - r() ** 1.55 * 30 : 2.4 - r() ** 1.4 * 20, w = far ? 5 + (8.4 - z) * 0.42 : 4 + (2.4 - z) * 0.4, x = r.range(-w, w) + 0.2, d = rut(x, z);
    if (d < 0.17 && r() < 0.93) return null;
    return [x, z, way(x, z) < 0.5 ? 0.17 : (0.34 + 0.3 * r()) * (z > 5.5 ? 1.2 : 1)];
  } });
  const verge = (from: number, to: number, h: number) => (r: ReturnType<typeof random>): [number, number, number] | null => { const z = r.range(from, to), x = roadX(z) + (r() < 0.5 ? -1 : 1) * r.range(1.15, 4.6); return [x, z, h * r.range(0.8, 1.2)]; };
  flowers(look, { kind: 'daisy', count: 260, ground: height, place: verge(-9, 7, 0.52) }); flowers(look, { kind: 'cornflower', count: 200, seed: 21, ground: height, place: verge(-10, 7, 0.56) });
  flowers(look, { kind: 'poppy', count: 120, seed: 31, ground: height, place: verge(-12, 6, 0.6) }); flowers(look, { kind: 'dandelion', count: 60, seed: 41, ground: height, place: verge(-6, 7, 0.5) });

  // The bus, and what grew in it.
  put(look, bus(0.5), BUS, [1.6, TURN, 2.2]);
  const a = (TURN * Math.PI) / 180, trunk: Vec3 = [BUS[0] + 0.5 * Math.cos(a), -0.2, BUS[2] - 0.5 * Math.sin(a)];
  const oak = tree({ seed: 14, height: 8.2, girth: 0.4, spread: 3.3, tufts: 17, fork: 0.44, crown: 1.45, lean: 0.03 }), wood = new THREE.Mesh(normals(oak.wood.geometry, 60), look.paint('#66523e', { patch: 0.3, stray: 0.26 }));
  wood.castShadow = wood.receiveShadow = true;
  const crown = leaves(look, oak.tufts, { seed: 6, density: 24, size: 0.24, dark: '#50643a', light: '#a3ab58' });
  for (const m of [wood, crown]) { m.position.set(...trunk); ctx.root.add(m); }
  // A branch has found a window.
  const out = leaves(look, [{ at: [-1.2, 1.9, 1.35], r: 0.42 }, { at: [-1.55, 1.65, 1.6], r: 0.3 }, { at: [2.0, 2.0, 1.3], r: 0.34 }], { seed: 9, density: 60, size: 0.13, dark: '#465a30', light: '#9aa653' });
  out.position.set(...BUS); out.rotation.y = a; ctx.root.add(out);
  bush(look, [-2.2, 0, -1.6], 0.62, { seed: 3, size: 0.13, density: 60 }); bush(look, [-6.9, 0, -1.9], 0.85, { seed: 5, size: 0.13, density: 50 });

  // Poles, each with its own idea of upright, and the wires that are left.
  const POLES: [z: number, lean: number, tip: number][] = [[4.4, 7.5, 2], [-4.2, -6, -5], [-13, 10, 3], [-22, -4, 2], [-31, 8, -3], [-40, 3, 0]];
  const pins = POLES.map(([z, lean, tip]) => {
    const g = put(look, pole(), [roadX(z) + 3.35, 0, z], [tip, 4, -lean]);
    g.updateMatrixWorld(true);
    return POLE.arms.flatMap((y) => POLE.pins.map((x) => new THREE.Vector3(x, y + 0.17, 0.09).applyMatrix4(g.matrixWorld)));
  });
  const wire = look.paint('#4a4640', { stray: 0 }), strands = pins.slice(1).flatMap((to, i) => to.flatMap((b, k) => {
    const from = pins[i]![k]!;
    if ((i === 0 && (k === 2 || k === 5)) || (i === 1 && k === 6)) { const end = from.clone().lerp(b, 0.16); return [form.tube([from.toArray() as Vec3, [mix(from.x, end.x, 0.5), from.y - 1.1, mix(from.z, end.z, 0.6)], [end.x + 0.1, 0.5, end.z]], 0.008, { sides: 5 })]; }
    const sag = 0.55 + 0.2 * ((k * 7) % 5) / 5;
    return [form.tube(Array.from({ length: 13 }, (_, j): Vec3 => { const t = j / 12, p = from.clone().lerp(b, t); return [p.x, p.y - sag * 4 * t * (1 - t), p.z]; }), 0.008, { sides: 5 })];
  }));
  const wires = new THREE.Mesh(form.sphere(0.001).merge(...strands).geometry, wire); wires.userData.ink = false; ctx.root.add(wires);

  // Further off, paler and paler.
  plant(look, { at: [7.6, 0, -9.5], seed: 22, height: 6, girth: 0.22, spread: 2, light: '#a9ad5e' }); plant(look, { at: [10.5, 0, -19], seed: 25, height: 7, girth: 0.24, spread: 2.4, far: true }); plant(look, { at: [-9.5, 0, -17], seed: 28, height: 7.5, girth: 0.26, spread: 2.5, far: true });
  plant(look, { at: [-4.2, 0, -27], seed: 33, height: 7, girth: 0.24, spread: 2.5, far: true }); fir(look, { at: [6.5, 0, -30], height: 9, far: true }); fir(look, { at: [8.6, 0, -34], height: 11, seed: 7, far: true });
  // The road comes out of a wood, so that his light has something dark to swing in front of.
  for (const [x, z, h, seed] of [[-2.4, -33, 9.5, 61], [-4.6, -36, 12, 62], [2.2, -34.5, 10.5, 63], [4.2, -38, 13, 64], [-0.6, -43, 12.5, 65], [1.0, -45, 14, 66], [-7.2, -40, 13, 67]] as const) fir(look, { at: [x, 0, z], height: h, seed, far: true });
  ridge(look, { z: -46, width: 130, height: 2.4, color: '#71805f', seed: 3, trees: 4 }); ridge(look, { z: -78, width: 220, height: 9, color: '#7f907c', seed: 6, trees: 2 });
  const rays = shafts(look, { at: [-1.2, 3.4, -7.5], count: 6, width: 1.3, length: 9, spread: 3.6, power: 0.085, color: '#ffe6ae', lean: -34 });

  const bertil = createBertil(look, { beam: far ? 1.5 : 0.8, shadows: 0 });
  const move = gait(STEPS[shot]!, STEPS[shot]![0]!.s - 0.3, { heading: 0, place: (s) => [roadX(s) - 0.05, s] });
  return {
    update(t) {
      const p = move(t), r = p.rock;
      // The light swings with every step: that is how one knows him from far away.
      bertil.set({ ...p, heading: far ? 0 : 3, neck: [(far ? 0.15 : 0.055) * r, 0.25 - (far ? 0.035 : 0.012) * Math.abs(r), 0.2], head: [far ? 1 : 5, (far ? 20 : 9) * r + (far ? 0 : 3), (far ? -14 : -7) * r], roll: (far ? 4.5 : 1.8) * r, lamp: far ? 1.0 : 0.62, twist: 6 * r });
      if (far) (bertil.glare.material as THREE.ShaderMaterial).uniforms.uSize!.value = 1.5;
      rays.uPower.value = 0.085;
    },
    camera: (t) => far
      ? { position: [1.0 - 0.1 * t, 0.86 + 0.045 * t, 9.4 - 0.22 * t], target: [-0.35, 2.12, -6], fov: 35, aperture: 0.028, focus: 13 }
      : { position: [0.62, 1.12 + 0.03 * t, 3.05 - 0.12 * t], target: [0.12, mix(1.42, 1.5, t / 2.5), -2.6], fov: 33, aperture: 0.045, focus: ramp(t, [0, 6.6], [2.5, 4.7]) },
    // The film opens as a drawing; the paint comes after it.
    look: (t) => ({ glow: far ? 0.1 : 0.07, wash: far ? ramp(t, [0.2, 0], [3.1, 1]) : 1 }),
  };
});
void smooth;

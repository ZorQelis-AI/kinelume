// Shot 5: a year, in one sideways walk. The seasons come from the right as ragged fronts and pass over him; he loses a belt
// and a shoulder on the way, and goes on with a bicycle's chain and the lid of a kettle.
import * as THREE from 'three';
import { form, noise, normals, random, type Vec3 } from 'kinelume/kiln';
import { curve, defineWorld, evaluate } from 'kinelume/world';
import { createBertil, route, type HandPose, type V } from '../look/actor';
import { bush, fir, flowers, grass, land, leaves, plant, ridge, tree } from '../look/nature';
import { HOURS, createLook, mix, smooth } from '../look/paint';
import { caught, drift, gait, lie, put, ramp, ramp3, settle, snowed, worn } from '../look/stage';
import { looseLid } from '../models/bertil';
import { BIKE, KETTLE, bicycle, fence, kettle, slackChain } from '../models/things';
import { MOMENTS, STEPS } from '../story';

const M = MOMENTS.seasons, BIKE_AT: Vec3 = [3.92, 0, -0.62], KETTLE_AT: Vec3 = [5.52, -0.02, -0.5], SNOW = 0.57;

export default defineWorld(async (ctx) => {
  const look = createLook(ctx, { reach: 8 }), { root } = ctx;
  look.dome();
  const height = lie((_, z) => Math.abs(z), 0.1), path = worn('abs(p.y)', '#a08a62', 0.2);
  land(look, 70, 60, height, '#7a8350', { ...path, cells: [150, 120], at: [4, -16], extra: `${path.extra} diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.33, 0.22) * (0.8 + 0.5 * blotch), season.w * 0.45);` });
  grass(look, { count: 104000, seeds: 0.12, ground: height, dark: '#4c5d31', light: '#a3a85c', place: (r) => {
    const z = 3.6 - r() ** 1.3 * 15, w = 8.5 + (3.6 - z) * 0.5, x = 4 + r.range(-w, w), d = Math.abs(z);
    if (d < 0.2 && r() < 0.9) return null;
    return [x, z, z > 1.5 ? 0.62 : d < 0.42 ? 0.24 : 0.5];
  } });
  const bed = (r: ReturnType<typeof random>, h: number): [number, number, number] | null => { const x = r.range(-4, 13), z = r.range(-5.5, 2.2); return Math.abs(z) < 0.5 ? null : [x, z, h]; };
  flowers(look, { kind: 'daisy', count: 260, ground: height, place: (r) => bed(r, 0.6) }); flowers(look, { kind: 'cornflower', count: 170, seed: 5, ground: height, place: (r) => bed(r, 0.62) }); flowers(look, { kind: 'buttercup', count: 260, seed: 15, ground: height, place: (r) => bed(r, 0.52) }); flowers(look, { kind: 'poppy', count: 70, seed: 25, ground: height, place: (r) => bed(r, 0.64) });

  // Woods, a fence, and trunks that pass close to the lens.
  const rng = random(77);
  for (let i = 0; i < 9; i++) plant(look, { at: [-5 + i * 2.35 + rng.range(-0.4, 0.4), 0, -4.4 - rng() * 3.4], seed: 60 + i * 3, height: rng.range(4.6, 6.2), girth: rng.range(0.15, 0.23), spread: rng.range(1.4, 2.0), density: 24, tufts: 9 });
  for (let i = 0; i < 6; i++) plant(look, { at: [-6 + i * 4.1, 0, -11 - rng() * 3], seed: 90 + i, height: rng.range(6, 7.6), girth: 0.24, spread: 2.3, density: 14, size: 0.24, tufts: 8, far: true });
  for (const [x, z, h] of [[-3, -15, 9], [3.4, -17, 11], [7.2, -14.5, 8.6], [11.5, -16, 10]] as const) fir(look, { at: [x, 0, z], height: h, seed: Math.round(x * 3 + 20), far: true });
  ridge(look, { z: -30, width: 110, height: 2.4, color: '#74845f', seed: 23, trees: 3.4, x: 4 }); ridge(look, { z: -56, width: 190, height: 8, color: '#82937e', seed: 26, trees: 2, x: 4 });
  put(look, fence(17, 15), [4.4, 0, -1.25], [0, 0, 0]);
  bush(look, [-1.3, 0, -2.2], 0.55, { seed: 23, size: 0.12, density: 60 }); bush(look, [7.7, 0, -2.3], 0.6, { seed: 27, size: 0.12, density: 60 });
  for (const [x, z, seed] of [[1.05, 3.5, 5], [6.35, 3.55, 9]] as const) {
    const near = tree({ seed, height: 5.4, girth: 0.125, spread: 1.7, fork: 0.55, tufts: 8 }), wood = new THREE.Mesh(normals(near.wood.geometry, 60), look.paint('#5d4c3b', { patch: 0.14, stray: 0.3 })), crown = leaves(look, near.tufts, { seed, density: 24, far: true });
    for (const m of [wood, crown]) { m.position.set(x, 0, z); root.add(m); }
    wood.castShadow = false;
  }

  // Snow lies where winter is: a white quilt that rises out of the ground with the front and sinks behind it.
  const quilt = new THREE.Mesh(normals(form.grid(34, 30, { cells: [260, 150], height: (x, z) => 0.05 * (noise(x * 0.6, 1, z * 0.6) - 0.5) + 0.03 * (noise(x * 2.2, 5, z * 2.2) - 0.5) }).geometry, 180), look.paint('#ccd6dc', { patch: 1.1, stray: 0.07, snow: false, key: 'quilt',
    move: `{ vec3 w = (modelMatrix * vec4(position, 1.0)).xyz; float rag = w.x + (kNoise(vec3(w.xz * 0.55, 4.0)) - 0.5) * 2.6 - w.z * 0.12; float deep = smoothstep(uFronts.y - 0.6, uFronts.y + 0.8, rag) * (1.0 - smoothstep(uFronts.z - 0.8, uFronts.z + 0.6, rag));
      transformed.y += mix(-0.42, ${SNOW.toFixed(2)} - 0.06 * exp(-w.z * w.z * 9.0), deep); }` }));
  quilt.position.set(4, 0, -9); quilt.receiveShadow = true; quilt.userData.ink = false; root.add(quilt);

  const bike = put(look, bicycle(), [...BIKE_AT], [-9, 4, 2]), bikeChain = bike.getObjectByName('chain')!;
  bikeChain.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = look.paint('#d3a24a', { patch: 0.05, stray: 0.14, metal: true, shine: 0.3 }); });
  const pot = put(look, kettle(), [...KETTLE_AT], [0, -28, 0]), potLid = pot.getObjectByName('lid')!;
  const air = [
    drift(look, { kind: 'seed', count: 90, size: 0.017, box: [11, 3.2, 6], colors: ['#f6f0dc', '#efe6c8'], fall: -0.05, wind: 0.5, when: 'season.x * 0.9', seed: 3 }),
    drift(look, { kind: 'leaf', count: 420, size: 0.06, box: [12, 5, 7], colors: ['#c4742c', '#d39a35', '#a8472a', '#b5602c', '#d9ac4a'], fall: 0.85, wind: 1.1, when: 'season.y', seed: 4 }),
    drift(look, { kind: 'snow', count: 1500, size: 0.02, box: [12, 5, 8], colors: ['#f4f6f6', '#e9eef0'], fall: 0.75, wind: 0.75, when: 'season.z', seed: 5 }),
    drift(look, { kind: 'petal', count: 170, size: 0.026, box: [12, 4.4, 7], colors: ['#f0d3cd', '#f6e6df', '#e9bfba'], fall: 0.4, wind: 0.8, when: 'season.w', seed: 6 }),
  ];

  const bertil = createBertil(look, { beam: 1.1 }), move = gait(STEPS.seasons!, -2.35, { heading: 90, place: (s) => [s, 0], swing: 0.6 }), leavesOn = caught(look, bertil), snowOn = snowed(look, bertil);
  // What falls off, and what he picks up.
  const { belt, guard } = { belt: bertil.parts.thighR.getObjectByName('belt')!.clone() as THREE.Mesh, guard: bertil.parts.upperR.getObjectByName('guard')!.clone() as THREE.Mesh };
  const dropped = new THREE.Group().add(belt), lost = new THREE.Group().add(guard), carried = new THREE.Group(), lid = looseLid().toObject(look.finished({ lid: { patch: 0.09, stray: 0.06, shine: 0.4 } })), slack = slackChain().toObject(look.finished());
  carried.add(slack); root.add(dropped, lost, carried, lid);

  const front = (t: number, at: number) => ramp(t, [at - 0.4, 0], [at + 2.1, 1]);
  return {
    update(t) {
      const p = move(t), r = p.rock, camX = follow(t);
      // Each front crosses the picture in about two seconds; its sky comes with it.
      const [a, w, s] = [front(t, M.autumn), front(t, M.winter), front(t, M.thaw)], sweep = (k: number) => camX + mix(7.6, -9.5, k);
      look.fronts(k0(a) ? sweep(a) : 1e4, k0(w) ? sweep(w) : 1e4, k0(s) ? sweep(s) : 1e4);
      const focus: Vec3 = [camX, 0, 0], day = { ...HOURS.noon, sun: [-0.5, 0.52, 0.52] as Vec3 };
      if (s > 0) look.hour(HOURS.winter, HOURS.thaw, s, focus); else if (w > 0) look.hour(HOURS.autumn, HOURS.winter, w, focus); else look.hour(day, HOURS.autumn, a, focus);
      for (const d of air) d.follow(camX, 2.1, 0.2);

      const deep = smooth(0.35, 0.75, w) * (1 - smooth(0.35, 0.8, s)), limp = ramp(t, [M.snap, 0], [M.snap + 0.2, 1], [M.fitted, 1], [M.fitted + 0.4, 0]);
      // The chain: down to the hub, a pull, and on to the leg. Then the lid: from the kettle to the shoulder.
      const stoop = ramp(t, [3.95, 0], [M.chain - 0.05, 1], [M.chain + 0.2, 1], [5.35, 0.62], [M.fitted + 0.1, 0.62], [6.25, 0]), reach = ramp(t, [8.45, 0], [M.lid - 0.05, 1], [M.lid + 0.15, 1], [M.clap - 0.05, 0], [M.clap + 0.1, 0]);
      const swing: HandPose = { swing: 6 + 15 * r };
      const hub: V = [-0.60, 0.44, BIKE_AT[0] + BIKE.crank[0] - p.x], knee: V = [-0.25, 0.66, 0.2], pan: V = [-KETTLE_AT[2] * -1 + 0.03, KETTLE.lid + 0.11, KETTLE_AT[0] - p.x], shoulder: V = [-0.42, 1.62, 0.16];
      hub[0] = 0.56; pan[0] = 0.47;                                                       // both stand on his left, away from us
      const L = route(t, [3.95, { swing: 6 - 15 * r }], [M.chain - 0.05, { at: hub, curl: 0.4, fingers: [0.5, -0.8, 0.4], palm: [0, -0.4, -1], elbow: [1, 0.3, -0.6] }], [M.chain + 0.18, { at: hub, curl: 0.85, fingers: [0.5, -0.8, 0.4], palm: [0, -0.4, -1], elbow: [1, 0.3, -0.6] }], [5.35, { at: [0.02, 0.78, 0.34], curl: 0.85 }], [M.fitted, { at: [-0.1, 0.72, 0.28], curl: 0.6 }], [6.25, { swing: 6 - 15 * r }],
        [8.45, { swing: 6 - 15 * r }], [M.lid - 0.05, { at: pan, curl: 0.55, fingers: [0.35, -0.9, 0.3], palm: [0, -0.5, -1], elbow: [1, 0.4, -0.5] }], [M.lid + 0.15, { at: pan, curl: 0.75, fingers: [0.35, -0.9, 0.3], palm: [0, -0.5, -1], elbow: [1, 0.4, -0.5] }], [9.5, { at: [0.0, 1.42, 0.5], curl: 0.75, fingers: [-0.7, 0.1, 0.6] }], [M.clap, { at: [-0.3, 1.52, 0.3], curl: 0.5, fingers: [-0.9, 0.3, -0.2], palm: [-0.4, 0, -1] }], [10.15, { at: [-0.3, 1.5, 0.32], curl: 0.4, fingers: [-0.9, 0.3, -0.2], palm: [-0.4, 0, -1] }], [10.75, { swing: 6 - 15 * r }]);
      const R = route(t, [4.95, swing], [5.4, { at: knee, curl: 0.5, fingers: [0.2, -0.9, 0.2] }], [M.fitted, { at: [-0.27, 0.72, 0.16], curl: 0.4, fingers: [0.2, -0.9, 0.1] }], [6.25, swing]);
      const clap = settle(t - M.clap, 5, 16), jolt = settle(t - M.snap, 7, 12);
      const neck = ramp3(t, [3.95, [0, 0.25, 0.22]], [M.chain, [0.1, 0.13, 0.33]], [5.35, [-0.1, 0.15, 0.3]], [M.fitted, [-0.1, 0.15, 0.3]], [6.3, [0, 0.25, 0.22]], [8.45, [0, 0.25, 0.22]], [M.lid, [0.07, 0.21, 0.3]], [9.6, [-0.06, 0.24, 0.24]], [10.4, [0, 0.27, 0.2]], [13.3, [0, 0.28, 0.2]]);
      bertil.set({
        ...p, lean: p.lean! + 34 * stoop + 9 * reach * smooth(8.45, 9, t) + 4 * deep - 4 * smooth(11, 12.4, t) + jolt * 0.6, roll: p.roll! + 4 * limp * (r < 0 ? -r : 0) - clap * 0.5, back: p.back! - 0.17 * stoop, drop: p.drop! + 0.12 * stoop + 0.02 * limp, neck,
        head: [7 + 17 * stoop + 12 * reach + 3 * deep + clap - 5 * smooth(11, 12.4, t), ramp(t, [3.95, 0], [M.chain, 30], [5.2, -28], [M.fitted, -30], [6.2, 0], [8.4, 0], [M.lid, 30], [9.6, -42], [10.05, -44], [10.6, 0]) + 5 * r, -2.5 * r + jolt],
        hands: { R, L }, bag: { swing: 5 * r + 10 * stoop }, lamp: mix(0.42, 0.95, deep) + 0.12 * stoop,
      });
      bertil.mend({ belt: t < M.snap, chain: t > M.fitted - 0.06, guard: t < M.lost, lid: t > M.clap - 0.02 });
      leavesOn(ramp(t, [2.3, 0], [4.6, 1], [6.3, 1], [7.1, 0]));

      snowOn(ramp(t, [M.winter + 1.0, 0], [M.winter + 3.4, 1], [M.thaw + 0.5, 1], [M.thaw + 1.5, 0]));

      // The belt whips off and lies in the grass.
      const b = t - M.snap;
      dropped.visible = b >= 0 && b < 3.2;
      if (dropped.visible) { const k = Math.min(b, 0.55); dropped.position.set(2.8 - 0.5 * k, 1.07 + 1.1 * k - 5.2 * k * k, 0.12 + 0.35 * k); dropped.rotation.set(0.6 * k, Math.PI / 2, -3.2 * k); }
      // The shoulder drops into the snow.
      const g = t - M.lost;
      lost.visible = g >= 0 && t < 12;
      if (lost.visible) { const k = Math.min(g, 0.5); lost.position.set(4.2 + 0.3 * k, 1.84 + 0.2 * k - 5.1 * k * k, 0.24 + 0.55 * k); lost.rotation.set(2.2 * k, Math.PI / 2, 1.6 * k); if (g > 0.5) lost.position.y -= 0.07 + 0.5 * smooth(M.thaw + 0.35, M.thaw + 0.95, t); }
      // The chain in his hand, and the lid.
      bikeChain.visible = t < M.chain + 0.1; carried.visible = t >= M.chain + 0.1 && t < M.fitted - 0.06;
      root.updateMatrixWorld(true);
      if (carried.visible) { bertil.parts.handL.getWorldPosition(carried.position); carried.position.y -= 0.07; carried.position.z += 0.06; carried.rotation.set(0, 0.25, 0.28 * Math.sin(t * 7.5) * Math.exp(-(t - M.chain) * 1.2)); }
      potLid.visible = t < M.lid + 0.05; lid.visible = t >= M.lid + 0.05 && t < M.clap - 0.02;
      if (lid.visible) { bertil.parts.handL.getWorldPosition(lid.position); const k = smooth(M.lid + 0.1, M.clap - 0.1, t); lid.position.x += mix(0.06, -0.02, k); lid.position.y += mix(-0.2, 0.0, k); lid.position.z += mix(0, 0.1, k); lid.rotation.set((Math.PI / 2) * k, 0, 0.3 * Math.sin(k * 3)); }
    },
    camera: (t) => { const x = follow(t); return { position: [x + 0.15, 1.42, 6.5], target: [x + 0.1, 1.3, 0], fov: 28, aperture: 0.045 }; },
    look: (t) => ({ exposure: 0.2 - 0.16 * ramp(t, [M.winter, 0], [M.winter + 1.2, 1], [M.thaw + 0.8, 1], [M.thaw + 2, 0]) }),
  };
});
const k0 = (k: number) => k > 0;
/** The lens goes with him, a little ahead, and does not hurry when he stops. */
const LENS = curve([-0.5, -2.0], [0, -1.55], [1, -0.55], [2, 0.5], [3, 1.9], [3.8, 2.85], [4.6, 3.3], [6, 3.45], [7, 3.85], [8, 4.75], [9, 5.15], [10.2, 5.25], [11, 5.55], [12, 6.35], [13.4, 7.6]);
const follow = (t: number) => evaluate(LENS, t, 0) + 0.25;

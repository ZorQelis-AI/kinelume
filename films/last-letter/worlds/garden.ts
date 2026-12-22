// Shots 6, 7, 8 and 10: number 12. The gate, the full mailbox, the long wait while the day goes by, and the step where he
// sits down.
import * as THREE from 'three';
import { random, type Vec3 } from 'kinelume/kiln';
import { defineWorld, particles } from 'kinelume/world';
import { between, createBertil, route, type HandPose, type V } from '../look/actor';
import { bush, fir, flowers, grass, land, leaves, plant, ridge } from '../look/nature';
import { HOURS, createLook, mix, smooth, type Hour } from '../look/paint';
import { gait, grip, lie, put, ramp, ramp3, settle, shafts, sheet, worn } from '../look/stage';
import { HOUSE, MAILBOX, house, mailbox, nest, pickets, pile, tit } from '../models/things';
import { MOMENTS, STEPS } from '../story';

const RAD = Math.PI / 180, HOME: Vec3 = [1.9, 0, -7.2], BOX: Vec3 = [0.16, 0, 0], GATE = -0.95;
/** The garden path runs from the gate to the step. */
const PATH = `min(max(abs(p.x - ${HOME[0].toFixed(2)}), p.y + 0.3), abs(p.y))`;

export default defineWorld<{ shot: 'gate' | 'nest' | 'stuck' | 'step' }>(async (ctx, { shot }) => {
  const last = shot === 'step', { root } = ctx, look = createLook(ctx, { reach: last ? 8 : 7 });
  look.dome();
  const lane = (x: number, z: number) => Math.abs(z), walkway = (x: number, z: number) => (z < 0.2 && z > HOME[2] ? Math.abs(x - HOME[0]) : 9), near = (x: number, z: number) => Math.min(lane(x, z), walkway(x, z)), height = lie(near, 0.08);
  land(look, 60, 60, height, '#76834d', { ...worn(PATH, '#b09c72', 0.26), cells: [130, 130], at: [1, -14] });
  grass(look, { count: last ? 90000 : 72000, seeds: 0.1, ground: height, dark: '#4a5e31', light: '#a0a95a', place: (r) => {
    const z = last ? 1.6 - r() * 9.2 : 3.6 - r() ** 1.3 * 15, w = 5 + (3.6 - z) * 0.5, x = 1 + r.range(-w, w), d = near(x, z);
    if (d < 0.3 && r() < 0.93) return null;
    if (z < HOME[2] + 0.05 && Math.abs(x - HOME[0]) < HOUSE.w / 2 + 0.1) return null;
    if (Math.abs(x - HOME[0]) < 1.05 && z < HOME[2] + 1.4) return null;
    return [x, z, z > 1.6 ? 0.5 : z < GATE ? 0.27 : 0.4];
  } });
  // Beds on both sides of the path. They can turn to a light.
  const turn = { value: new THREE.Vector4(HOME[0], 1.45, HOME[2] + 1.1, 0) };
  const bed = (r: ReturnType<typeof random>, h: number, close = 0.55): [number, number, number] | null => { const x = HOME[0] + (r() < 0.5 ? -1 : 1) * (close + r() ** 1.5 * 4), z = r.range(HOME[2] + 1.5, GATE - 0.1); return near(x, z) < 0.45 ? null : [x, z, h * r.range(0.8, 1.25)]; };
  const face: Vec3 = last ? [0.5, -0.25, 0.9] : [0, 0, 0.6];
  flowers(look, { kind: 'daisy', count: 330, ground: height, turn, face, place: (r) => bed(r, 0.44) }); flowers(look, { kind: 'cornflower', count: 220, seed: 5, ground: height, turn, face, place: (r) => bed(r, 0.52) }); flowers(look, { kind: 'poppy', count: 130, seed: 25, ground: height, turn, face, place: (r) => bed(r, 0.56) }); flowers(look, { kind: 'buttercup', count: 200, seed: 15, ground: height, turn, face, place: (r) => bed(r, 0.4) });
  const sunflowers = (n: number, seed: number, x0: number, x1: number, z0: number, z1: number, h: number) => flowers(look, { kind: 'sunflower', count: n, seed, ground: height, turn, face, place: (r) => [r.range(x0, x1), r.range(z0, z1), h] });
  sunflowers(11, 6, HOME[0] - 3.6, HOME[0] - 1.35, HOME[2] + 0.45, HOME[2] + 1.1, 1.55); sunflowers(9, 9, HOME[0] + 1.35, HOME[0] + 3.6, HOME[2] + 0.45, HOME[2] + 1.1, 1.5);

  // The cottage under its ivy.
  const cottage = put(look, house(), HOME, [0, 0, 0]);
  const ivy = leaves(look, [...Array.from({ length: 9 }, (_, i) => ({ at: [-3.55 + 0.28 * (i % 3), 0.5 + i * 0.27, 0.02] as Vec3, r: 0.3 })), ...Array.from({ length: 5 }, (_, i) => ({ at: [-3.1 + i * 0.42, 2.82 + 0.06 * (i % 2), 0.1] as Vec3, r: 0.24 })), ...Array.from({ length: 8 }, (_, i) => ({ at: [0.87, 0.5 + i * 0.28, 0.98] as Vec3, r: 0.11 + 0.02 * (i % 3) })), { at: [0.6, 2.78, 0.98] as Vec3, r: 0.2 }, { at: [0.25, 2.98, 1.0] as Vec3, r: 0.17 }], { seed: 31, density: 130, size: 0.085, dark: '#4c6238', light: '#8fa050' });
  cottage.add(ivy);
  const fenceAt = put(look, pickets(11, 7, [HOME[0] - 0.62, HOME[0] + 0.62]), [0, 0, GATE], [0, 0, 0]);
  fenceAt.visible = !last;
  plant(look, { at: [-3.6, 0, -8.4], seed: 71, height: 6.2, girth: 0.24, spread: 2.2 }); plant(look, { at: [7.4, 0, -6.9], seed: 74, height: 5.6, girth: 0.2, spread: 1.9 }); plant(look, { at: [-7.6, 0, -14], seed: 77, height: 7, girth: 0.25, spread: 2.4, far: true }); plant(look, { at: [9.6, 0, -14.5], seed: 79, height: 7.6, girth: 0.25, spread: 2.5, far: true });
  for (const [x, z, h] of [[-5.4, -17, 10], [-2.6, -19, 12], [5.6, -18, 11], [8.0, -20, 13]] as const) fir(look, { at: [x, 0, z], height: h, seed: Math.round(20 + x), far: true });
  bush(look, [-2.4, 0, -5.9], 0.75, { seed: 33, size: 0.12, density: 60 }); bush(look, [6.1, 0, -5.6], 0.8, { seed: 37, size: 0.12, density: 60 });
  ridge(look, { z: -34, width: 110, height: 2.8, color: '#74845f', seed: 33, trees: 3.6 }); ridge(look, { z: -60, width: 190, height: 9, color: '#82937e', seed: 36, trees: 2 });

  if (shot === 'nest') { for (const [x, z, seed] of [[9, 1.2, 81], [13, -1.6, 84], [12, 3.4, 87]] as const) plant(look, { at: [x, 0, z], seed, height: 6, girth: 0.22, spread: 2.1, far: true }); ridge(look, { z: 0, x: 24, turn: -90, width: 70, height: 2.4, color: '#74845f', seed: 43, trees: 3 }); }

  // Number 12: the box, and who lives in it.
  const box = put(look, await mailbox('12'), BOX, [0.6, 0, -1.6]), door = box.getObjectByName('door')!, flag = box.getObjectByName('flag')!;
  const inside = new THREE.Group(), y = MAILBOX.bottom + 0.016;
  inside.position.set(-0.02, y, 0); box.add(inside);
  const letters = put(look, pile(0.4, 0.225, 0.088, 4), [0.02, 0, 0]), home = put(look, nest(0.112, 0.066), [-0.09, 0.09, 0]), bird = put(look, tit(), [-0.085, 0.118, 0], [0, 0, 0]);
  inside.add(letters, home); (shot === 'step' ? root : inside).add(bird);
  // Some of them stand on edge at the sides, and one has slid out onto the door.
  for (const [i, s] of [[0, -1], [1, 1], [2, 1]] as const) inside.add(put(look, pile(0.24, 0.012, 0.11, 10 + i), [0.0 + i * 0.05, 0.06, s * (0.128 - 0.01 * i)], [s * -5, 2 * i, 4]));
  const birdHead = bird.getObjectByName('head')!, wings = bird.getObjectByName('wings')!;
  box.visible = !last;

  const walks = gait(STEPS.gate!, -3.2, { heading: 90, place: (s) => [s, 0] });
  const bertil = createBertil(look, { beam: last ? 1.6 : shot === 'stuck' ? 0.55 : 0.7, shadows: 1024 });
  bertil.mend({ belt: false, chain: true, guard: false, lid: true });
  const envelope = last ? null : sheet(look, ctx, 'envelope', 0.235, 0.162, { curl: 0.006 }), drawing = shot === 'gate' || shot === 'nest' ? null : sheet(look, ctx, 'drawing', 0.29, 0.205, { curl: 0.012 });
  if (envelope) bertil.root.add(envelope);
  if (drawing) bertil.root.add(drawing);
  // For the close view into the box: his light alone, without him in the way.
  if (shot === 'nest') { bertil.root.visible = false; }
  const own = new THREE.SpotLight('#ffcd84', 0, 5, 0.42, 0.8, 1.2);
  own.position.set(-0.95, 1.62, 0.16); own.target.position.set(0.05, 1.14, 0); own.castShadow = true; own.shadow.mapSize.set(1024, 1024); own.shadow.bias = -0.001; own.shadow.camera.near = 0.2; ctx.soften(own, 0.03);
  if (shot === 'nest') root.add(own, own.target);

  const day: Hour = { ...HOURS.thaw, sun: [-0.58, 0.46, 0.66], light: '#ffe2aa', power: 4.1, thick: 0.02, haze: '#d6dabb', low: '#ebe2bd' }, late: Hour = { ...HOURS.gold, sun: [-0.76, 0.26, 0.56] }, dusk: Hour = HOURS.dusk;
  const rays = shafts(look, { at: [-1.8, 3.2, -4.2], count: 5, width: 1.1, length: 8, spread: 3.2, power: 0.05, color: '#ffe6ae', lean: -30 });
  // Glow-worms over the garden, once it is dark enough.
  const sparks = particles(ctx, { count: last ? 46 : 26, seed: 8, shape: 'glow', uniforms: { uNight: { value: 0 } }, motion: `uniform float uNight;
    void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
      p = vec3(${HOME[0].toFixed(2)} + (a.x - 0.5) * 8.0, 0.35 + a.y * 1.5, mix(${(HOME[2] + 1.3).toFixed(2)}, ${last ? '-3.2' : '-0.8'}, a.z)) + (kCurl(a.xyz * 9.0 + t * 0.13) + vec3(0.0, 0.3, 0.0)) * 0.5;
      size = 0.018 + 0.012 * b.x; float on = pow(0.5 + 0.5 * sin(t * (0.9 + b.y) + b.z * 6.28), 3.0); color = vec4(vec3(1.0, 0.86, 0.36) * 2.2, on * uNight * step(b.w, uNight)); angle = 0.0; }` });
  root.add(sparks);
  const dark = (sparks.material as THREE.ShaderMaterial).uniforms.uNight as { value: number };

  /** The hours that pass while he does not move: day, gold, dusk. */
  const clock = (k: number, focus: Vec3) => { if (k < 0.5) look.hour(day, late, k * 2, focus); else look.hour(late, dusk, k * 2 - 1, focus); rays.uPower.value = 0.05 * (1 - Math.min(1, k * 1.4)); dark.value = smooth(0.8, 1, k); };
  const stand = STEPS.gate!.at(-1)!.at + 1;

  return {
    update(t) {
      flag.rotation.z = 0;
      const breathe = Math.sin(t * 1.9);
      // The bird: quick, then quite still.
      const M = MOMENTS.nest, look1 = ramp(t, [0.45, 0], [0.55, 1], [1.3, 1], [1.38, 0.2], [1.75, 0.2], [1.83, 1]), tilt = ramp(t, [0.6, 0], [0.68, 1], [1.5, 1], [1.58, -0.7], [2.3, -0.7], [2.38, 0.4]);
      const chirp = Math.max(settle(t - M.chirp, 1, 30), settle(t - M.again, 1, 30), 0);
      birdHead.rotation.set(tilt * 0.38, (shot === 'nest' ? mix(1.0, 0.42, look1) : 0.3 * Math.sin(Math.floor(t * 1.7) * 2.4)), (shot === 'nest' ? 0.16 * look1 - 0.3 * chirp : 0));
      bird.scale.set(1.12, 1.12 * (1 + 0.012 * Math.sin(t * 7)), 1.12);

      if (shot === 'gate') {
        const G = MOMENTS.gate, p = walks(t), r = p.rock;
        clock(0.06, [0, 0, -1.5]);
        const peer = ramp(t, [1.0, 0], [1.6, 1], [2.3, 1], [3.0, 0.8]), open = ramp(t, [G.open - 0.1, 0], [G.open + 0.32, 1]) + settle(t - G.open - 0.32, 0.07, 14);
        door.rotation.z = 97 * RAD * open;
        const knob: V = [0.02, MAILBOX.bottom + 0.3, BOX[0] - MAILBOX.d / 2 - 0.06 - p.x], pull: V = [0.02, MAILBOX.bottom + 0.3 - 0.16 * open, knob[2] - 0.2 * open], rest: HandPose = { swing: 6 + 17 * r };
        const R = route(t, [G.look + 0.1, rest], [G.hand + 0.25, { at: knob, fingers: [0.1, 0, 1], palm: [0.4, -0.8, 0], curl: 0.35 }], [G.open + 0.05, { at: pull, fingers: [0.1, -0.1, 1], palm: [0.3, -0.9, 0], curl: 0.6 }], [G.open + 0.5, { at: [-0.05, 1.16, knob[2] - 0.3], fingers: [0.1, -0.2, 1], palm: [0.6, -0.7, 0], curl: 0.25 }]);
        // The left hand has had the letter ready since the corner of the lane.
        const L: HandPose = between({ swing: 14 - 12 * r, bent: 0.12, curl: 0.5 }, { at: [0.2, 1.2, 0.34], curl: 0.5, thumb: 0.5, palm: [-1, 0, 0.1], fingers: [-0.2, 0.1, 1] }, smooth(0.9, 1.7, t));
        bertil.set({ ...p, lean: p.lean! + 6 * peer - 3 * open, neck: ramp3(t, [1.0, [0, 0.25, 0.22]], [1.6, [-0.05, 0.19, 0.32]], [2.45, [-0.03, 0.18, 0.33]], [2.95, [0, 0.29, 0.17]]), head: [7 + 11 * peer - 6 * smooth(2.6, 3.0, t), -9 * ramp(t, [1.0, 0], [1.5, 1], [2.2, 1], [2.5, 0]) + 4 * r, -2.5 * r - 5 * smooth(2.6, 3.0, t)], hands: { R, L }, bag: { swing: 5 * r + settle(t - 1.45, 5, 7) }, lamp: 0.55 + 0.35 * peer });
        hold(envelope!, 'handL', [-0.012, -0.1, 0.02], [0, -90, 0]);
      } else if (shot === 'nest') {
        clock(0.06, [0, 0, -1]);
        door.rotation.z = 97 * RAD; own.intensity = 1.5 + 0.7 * smooth(0, 0.5, t); own.position.y = 1.62 + 0.02 * Math.sin(t * 1.7); own.position.z = 0.16 + 0.04 * Math.sin(t * 1.1);
      } else if (shot === 'stuck') {
        const S = MOMENTS.stuck, p = walks(stand);
        clock(ramp(t, [0.15, 0.04], [1.25, 0.5], [2.85, 1]), [-0.5, 0, 0]);
        door.rotation.z = 97 * RAD;
        const sink = smooth(0.3, 2.0, t), see = smooth(S.look, S.look + 0.65, t), open = smooth(S.open, S.open + 0.95, t), raise = smooth(S.look - 0.2, S.look + 0.75, t);
        const hands: Record<'R' | 'L', HandPose> = {
          R: between({ at: [-0.13, 1.2, 0.5], curl: 0.42, thumb: 0.5, palm: [0.9, 0.2, 0], fingers: [0.1, 0.1, 1] }, grip('R', [-0.125, mix(1.24, 1.44, raise) + 0.04 * open, 0.6 + 0.02 * open]), smooth(0.4, 2.2, t) * 0.4 + 0.6 * raise),
          L: between({ swing: 9, bent: 0.09 }, grip('L', [0.125 + 0.03 * open, mix(1.24, 1.44, raise) + 0.24 * open * (1 - open), 0.6]), raise),
        };
        bertil.set({ ...p, lean: 14 + 6 * sink - 3 * see, neck: ramp3(t, [0.2, [0, 0.26, 0.2]], [2.1, [0, 0.2, 0.24]], [S.look + 0.7, [0, 0.235, 0.13]], [S.open + 1, [0, 0.25, 0.12]]), head: [8 + 16 * sink + 29 * see - 5 * open + 0.6 * breathe, -4 * see, 4 * see * Math.sin(t * 1.3)], hands, lamp: mix(0.6, 0.05, smooth(S.dim, S.still, t)) + 0.05 * (Math.sin(t * 31) > 0.6 ? 1 : 0) * smooth(S.dim, 1.4, t) * (1 - smooth(1.5, S.still, t)) + 0.38 * smooth(S.glow, S.glow + 0.8, t) });
        // Both hands on the envelope; then the drawing comes out of it.
        const mid = middle('handR', 'handL'), both = raise;
        place(envelope!, both > 0.02 ? new THREE.Vector3(mix(-0.05, mid.x, both), mix(1.25, mid.y + 0.05, both), mix(0.6, mid.z + 0.085, both)) : new THREE.Vector3(-0.05, 1.25, 0.6), [mix(-6, -38, both), mix(-90, -146, both), 0]);
        drawing!.visible = open > 0.02;
        place(drawing!, new THREE.Vector3(mid.x, mid.y + 0.03 + 0.17 * open, mid.z + 0.08 - 0.02 * open), [-34, 146, 3 * (1 - open)]); drawing!.scale.setScalar(0.78 + 0.14 * open); drawing!.shine(0.22 * open);
      } else {
        // The step. He turns round, sits, and looks at it; then the light.
        const S = MOMENTS.step, down = smooth(S.sit, S.sat, t), glow = smooth(S.rise, S.full, t), sx = HOME[0], sz = HOME[2] + HOUSE.porch;
        clock(1, [sx, 0, sz + 1.5]);
        turn.value.w = smooth(S.rise + 0.5, S.full + 1.9, t); turn.value.y = 1.55;
        const hips = mix(1.16, HOUSE.step + 0.075, down) - 0.03 * Math.sin(Math.PI * smooth(S.sat, S.sat + 0.4, t)), back = mix(-0.12, -0.42, down);
        const feet = { R: { at: [sx - 0.15, 0.085 + 0.02, sz + 0.52] as V, yaw: -9 }, L: { at: [sx + 0.14, 0.085 + 0.02, sz + 0.47] as V, yaw: 9 } };
        const lift = smooth(S.rise + 0.2, S.full, t), sheetY = hips + mix(0.32, 0.29, down), hands = { R: grip('R', [-0.15, sheetY, back + 0.47], { fingers: [0.5, 0.1, 0.9] }), L: grip('L', [0.15, sheetY, back + 0.47], { fingers: [-0.5, 0.1, 0.9] }) };
        bertil.set({ x: sx, z: sz + 0.2, heading: 0, hips, back, lean: mix(20, 13, down) + 13 * Math.sin(Math.PI * down) - 6 * lift + 0.5 * breathe, neck: ramp3(t, [0.2, [0, 0.2, 0.26]], [S.sat, [0, 0.16, 0.27]], [S.rise + 0.3, [0, 0.16, 0.27]], [S.full, [0, 0.28, 0.16]]), head: [mix(31, 6, lift) + 0.6 * breathe, 2 * Math.sin(t * 0.7) * lift, mix(4, -7, lift)], feet, hands, bag: { swing: 0 }, lamp: 0.42 - 0.2 * down * (1 - glow) + 1.65 * glow });
        const mid = middle('handR', 'handL');
        place(drawing!, new THREE.Vector3(mid.x, mid.y + 0.055, mid.z + 0.07), [-38, 180, 0]); drawing!.scale.setScalar(1); drawing!.shine(0.08 + 0.42 * glow);
        // The bird has followed. It comes down on his cap.
        const fly = smooth(S.bird - 1.3, S.bird, t), cap = bertil.parts.cap.getWorldPosition(new THREE.Vector3()), away = 1 - fly;
        bird.visible = t > S.bird - 1.35; bird.position.set(cap.x + 0.02 + 3.0 * away ** 1.2, cap.y + 0.128 + 1.5 * away - 1.0 * away * away + 0.05 * Math.sin(t * 9) * away, cap.z - 0.01 + 1.2 * away); bird.rotation.y = mix(0.2, 1.15, fly); bird.scale.setScalar(1.25);
        wings.rotation.x = 0; wings.scale.z = 1 + away * (away > 0 && away < 1 ? 2.2 * Math.abs(Math.sin(t * 34)) : 0);
        birdHead.rotation.set(0.25 * Math.sin(Math.floor(t * 2.1) * 1.9), 0.5 * Math.sin(Math.floor(t * 1.4) * 2.7), 0);
      }
      function middle(a: 'handR', b: 'handL') { return bertil.parts[a].position.clone().add(bertil.parts[b].position).multiplyScalar(0.5); }
      function place(s: THREE.Object3D, at: THREE.Vector3, turned: V) { s.position.copy(at); s.rotation.set(turned[0] * RAD, turned[1] * RAD, turned[2] * RAD, 'YXZ'); }
      function hold(s: THREE.Object3D, hand: 'handR' | 'handL', at: V, turned: V) { const h = bertil.parts[hand]; s.position.copy(new THREE.Vector3(...at).applyQuaternion(h.quaternion).add(h.position)); s.rotation.set(turned[0] * RAD, turned[1] * RAD, turned[2] * RAD, 'YXZ'); }
    },
    camera(t) {
      if (shot === 'gate') return { position: [-0.58 + 0.07 * t, 1.5, 5.3 - 0.09 * t], target: [-0.36 + 0.06 * t, 1.34, 0], fov: 30, aperture: 0.05 };
      if (shot === 'nest') return { position: [-0.66 + 0.03 * t, 1.3, 0.1], target: [0.06, 1.185, -0.008], fov: 33, aperture: 0.009, focus: 0.7 - 0.03 * t };
      if (shot === 'stuck') return { position: [-0.46 + 0.02 * t, 1.7, 3.5 - 0.1 * t], target: [-0.4 + 0.01 * t, 1.63, 0], fov: 31, aperture: 0.035 };
      const k = smooth(0.8, 8.4, t);
      return { position: [HOME[0] - 0.35 + 0.3 * k, mix(1.3, 1.75, k), HOME[2] + HOUSE.porch + mix(5.0, 6.9, k)], target: [HOME[0], ramp(t, [0, 1.42], [1.7, 1.14], [8.4, 1.32]), HOME[2] + HOUSE.porch], fov: 31, aperture: 0.03 };
    },
    look: (t) => ({ exposure: shot === 'stuck' ? 0.28 * smooth(1.5, 2.8, t) : last ? 0.3 - 0.24 * smooth(2.6, 5.6, t) : 0, glow: last ? 0.07 + 0.05 * smooth(2.3, 5.2, t) : 0.06 }),
  };
});

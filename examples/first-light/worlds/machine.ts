// "Then something moves": the clockwork starts ticking, and film runs through the projector.
import * as THREE from 'three';
import { beam, curve, defineWorld, evaluate, particles, studio } from 'kinelume/world';
import { ember } from './bulb';
import { glassy, metals, shelf } from './parts';
import { machine } from '../assets/machine';

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;

/** The escapement lets the train move once per eighth note (120 beats a minute): a jump, a small recoil, a rest. */
const TICK = 0.25;
function ticks(t: number) {
  const n = Math.floor(t / TICK);
  const p = clamp((t - n * TICK) / (TICK * 0.42));
  return n + 1 - Math.exp(-6 * p) * Math.cos(8 * p) * (1 - p);
}

/** The angle of gear b so that its gaps meet gear a's teeth on the line between them. */
const meshed = (a: number, teethA: number, teethB: number, line: number) =>
  line + Math.PI - Math.PI / teethB + ((line - a) * teethA) / teethB;

const PITCH = (TAU * 0.48) / 16; // the film has one pair of holes, and one picture, per sprocket tooth
const SPEED = 1.35;

interface Wheel { x: number; y: number; r: number }
/** The film's line over a row of wheels that all turn clockwise: straight runs and arcs, as evenly spaced points. */
function thread(wheels: Wheel[]) {
  const runs = wheels.slice(1).map((b, i) => {
    const a = wheels[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const way = Math.atan2(b.y - a.y, b.x - a.x) - Math.asin((a.r - b.r) / length);
    const left = way + Math.PI / 2;
    return { left, from: [a.x + a.r * Math.cos(left), a.y + a.r * Math.sin(left)], to: [b.x + b.r * Math.cos(left), b.y + b.r * Math.sin(left)] };
  });
  const points: { x: number; y: number; nx: number; ny: number; s: number }[] = [];
  const marks: { angle: number; s: number }[] = [];
  let s = 0;
  const put = (x: number, y: number, angle: number) => {
    const last = points[points.length - 1];
    if (last) s += Math.hypot(x - last.x, y - last.y);
    points.push({ x, y, nx: Math.cos(angle), ny: Math.sin(angle), s });
  };
  wheels.forEach((w, i) => {
    const into = runs[i - 1]?.left ?? runs[0]!.left + 2.2;
    let out = runs[i]?.left ?? runs[i - 1]!.left - 2.2;
    while (out > into) out -= TAU;
    const steps = Math.ceil(((into - out) * w.r) / 0.03);
    for (let k = 0; k <= steps; k++) {
      const a = into + ((out - into) * k) / steps;
      put(w.x + w.r * Math.cos(a), w.y + w.r * Math.sin(a), a);
      if (k === 0) marks.push({ angle: a, s });
    }
    const run = runs[i];
    if (run) {
      const n = Math.ceil(Math.hypot(run.to[0]! - run.from[0]!, run.to[1]! - run.from[1]!) / 0.05);
      for (let k = 1; k < n; k++) put(run.from[0]! + ((run.to[0]! - run.from[0]!) * k) / n, run.from[1]! + ((run.to[1]! - run.from[1]!) * k) / n, run.left);
    }
  });
  return { points, marks };
}

/** `shot` 0 follows the wheels, 1 the film; the second starts four seconds into the machine's run. */
export default defineWorld<{ shot: 0 | 1 }>(async (ctx, { shot }) => {
  const first = shot === 0;
  const { root, scene } = ctx;
  scene.background = new THREE.Color('#030304');
  await ctx.environment(studio([
    { size: [9, 2], intensity: 5, position: [0, 9, 5], color: '#ffd7a8' },
    { size: [1.4, 9], intensity: 10, position: [-10, 1, 5], color: '#86abff' },
    { size: [1, 9], intensity: 8, position: [11, 0, 4], color: '#ffc07a' },
    { size: [12, 0.5], intensity: 3, position: [0, -6, 8], color: '#9db8ff' },
  ], { ambient: '#040406' }), { intensity: 0.42 });
  const shine = metals();
  const wire = new THREE.MeshStandardMaterial({ color: '#000000', emissive: ember(1), emissiveIntensity: 46 });
  const part = shelf(await machine(), { ...shine, glass: glassy(), filament: wire });
  const put = (name: string, x: number, y: number, z = 0, size = 1) => {
    const p = part(name);
    p.position.set(x, y, z);
    p.scale.setScalar(size);
    root.add(p);
    return p;
  };

  // ---- back plate, with jewelled bearings ----
  const plate = new THREE.Mesh(new THREE.BoxGeometry(22, 13, 0.3), shine.enamel);
  plate.position.set(-1, 0, -1.15);
  plate.receiveShadow = true;
  root.add(plate);
  const bearing = (x: number, y: number) => { put('jewel_cup', x, y, -1.0, 1.7); put('jewel_stone', x, y, -0.96, 1.7); };

  // ---- the train ----
  const A = { x: -6.2, y: 0.6 };
  const from = (o: { x: number; y: number }, degrees: number, teeth: number) => {
    const line = (degrees * Math.PI) / 180;
    return { x: o.x + Math.cos(line) * teeth * 0.05, y: o.y + Math.sin(line) * teeth * 0.05, line };
  };
  const B = from(A, -35, 48 + 24);
  const C = from(B, 24, 24 + 18);
  const D = from(A, 58, 48 + 36);
  const E = from(B, -82, 24 + 12);
  const F = from(D, -8, 36 + 18);
  const gearA = put('gear48', A.x, A.y);
  const gearB = put('gear24', B.x, B.y);
  const gearC = put('gear18', C.x, C.y);
  const gearD = put('gear36', D.x, D.y);
  const gearE = put('gear12', E.x, E.y);
  const gearF = put('gear18', F.x, F.y);
  const great = put('gear72', A.x, A.y, -0.55);
  for (const g of [A, B, C, D, E, F]) bearing(g.x, g.y);
  const escape = put('escape', E.x, E.y, 0.42, 0.95);
  const anchor = put('anchor', E.x, E.y, 0.42, 0.95);
  const pivot = new THREE.Vector3(0, 1.14 * 0.95, 0);
  const balance = put('balance', -5.5, -2.95, 0.35, 1.25);
  const spring = put('hairspring', -5.5, -2.95, 0.42, 1.25);
  for (const [x, y] of [[-8.6, 3.6], [-1.6, 3.4], [-8.4, -4.4], [0.1, -1.9], [-3.4, 1.9]] as const) {
    put('pillar', x, y, -0.5, 1);
    put('screw', x, y, 0.02, 0.9);
  }

  // ---- the film path ----
  const reelTop = { x: 1.35, y: 3.75, r: 1.12 };
  const reelEnd = { x: 1.35, y: -3.75, r: 0.82 };
  const pull = { x: 3.2, y: 1.3, r: 0.48 };
  const hold = { x: 3.2, y: -1.3, r: 0.48 };
  const reelA = put('reel', reelTop.x, reelTop.y);
  const reelB = put('reel', reelEnd.x, reelEnd.y);
  const sprocketA = put('sprocket', pull.x, pull.y);
  const sprocketB = put('sprocket', hold.x, hold.y);
  for (const w of [reelTop, reelEnd, pull, hold]) bearing(w.x, w.y);
  const { points, marks } = thread([reelTop, pull, hold, reelEnd]);
  const strip = new THREE.BufferGeometry();
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  points.forEach((p, i) => {
    for (const side of [-1, 1]) {
      position.push(p.x + p.nx * 0.004, p.y + p.ny * 0.004, side * 0.25);
      normal.push(p.nx, p.ny, 0);
      uv.push(side * 0.25, p.s);
    }
    if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  });
  strip.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  strip.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  strip.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  strip.setIndex(index);
  const pictures = await ctx.texture('assets/strip.jpg', { repeat: 1 });
  const uMoved = { value: 0 };
  const uGate = { value: 1 };
  const celluloid = new THREE.MeshPhysicalMaterial({ color: '#191311', roughness: 0.22, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08, side: THREE.DoubleSide });
  celluloid.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uMoved, uGate, uPictures: { value: pictures } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vStrip; varying vec3 vPlace;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStrip = uv; vPlace = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vStrip; varying vec3 vPlace; uniform float uMoved, uGate; uniform sampler2D uPictures;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float along = (vStrip.y - uMoved) / ${PITCH.toFixed(6)};
        vec2 hole = abs(vec2(abs(vStrip.x) - 0.175, (fract(along + 0.5) - 0.5) * ${PITCH.toFixed(6)})) - vec2(0.018, 0.026);
        if (length(max(hole, 0.0)) + min(max(hole.x, hole.y), 0.0) < 0.01) discard;
        vec2 frame = vec2(vStrip.x / 0.255 + 0.5, fract(along) * 1.12 - 0.06);
        float inside = step(0.0, frame.x) * step(frame.x, 1.0) * step(0.0, frame.y) * step(frame.y, 1.0);
        vec3 picture = texture2D(uPictures, vec2(frame.x, (mod(floor(along), 12.0) + frame.y) / 12.0)).rgb * inside;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          // The lamp shines through the film: fully in the gate, a little everywhere near it.
          float lamp = 2.2 * uGate * exp(-pow(vPlace.y / 0.42, 4.0)) * step(3.4, vPlace.x) + 0.55 / (1.0 + 0.5 * dot(vPlace - vec3(1.9, 0.0, 0.0), vPlace - vec3(1.9, 0.0, 0.0)));
          totalEmissiveRadiance += picture * vec3(1.0, 0.9, 0.78) * lamp * 2.1 + vec3(0.1, 0.045, 0.015) * lamp * (1.0 - inside) * 0.5;
        }`);
  };
  const film = new THREE.Mesh(strip, celluloid);
  film.castShadow = true;
  root.add(film);

  // ---- gate, lamp and lens ----
  const block = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    b.castShadow = b.receiveShadow = true;
    root.add(b);
  };
  for (const side of [-1, 1]) {
    block(0.2, 1.5, 0.1, 3.78, 0, side * 0.3, shine.brass);
    block(0.16, 0.5, 0.5, 3.8, side * 0.5, 0, shine.steel_dark);
  }
  for (const [y, z] of [[0.62, 0.36], [-0.62, 0.36]] as const) {
    const s = put('screw', 3.78, y, z, 0.5);
    s.rotation.x = 0;
  }
  const lens = part('barrel');
  for (const name of ['lens_front', 'lens_back']) lens.add(part(name));
  lens.rotation.y = Math.PI / 2;
  lens.position.set(5.6, 0, 0);
  lens.scale.setScalar(0.92);
  root.add(lens);
  block(2.2, 0.16, 1.5, 5.2, -1.12, 0, shine.brass_dark);
  const bulb = new THREE.Group();
  for (const name of ['bulb_glass', 'bulb_base', 'bulb_stem', 'bulb_wires', 'bulb_filament']) bulb.add(part(name));
  bulb.rotation.x = -Math.PI / 2;
  bulb.position.set(1.75, -0.5, 0);
  bulb.scale.setScalar(0.72);
  root.add(bulb);

  // ---- light ----
  const lamp = new THREE.PointLight('#ffb468', 30, 26, 1.75);
  lamp.position.set(1.75, 0.08, 0.1);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(1024, 1024);
  lamp.shadow.camera.near = 0.5;
  lamp.shadow.bias = -0.003;
  ctx.soften(lamp, 0.1);
  const key = new THREE.SpotLight('#ffcf98', 420, 40, 0.5, 0.7, 2);
  key.position.set(2, 5.5, 10);
  key.target.position.set(-4.6, -0.6, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0005;
  ctx.soften(key, 0.5);
  const rim = new THREE.DirectionalLight('#6f95ff', 1.5);
  rim.position.set(-9, 3, 3);
  root.add(lamp, key, key.target, rim);
  const shaft = beam(ctx, { length: 13, from: 0.35, to: 2.6, color: '#ffbe78', intensity: 0.3, dust: 0.85, grain: 1.1, steps: 22 });
  shaft.position.set(1.0, 5.6, 2.6);
  shaft.lookAt(-6.4, -2.2, -0.2);
  const throwing = beam(ctx, { length: 16, from: 0.72, to: 3.6, color: '#ffe0b4', intensity: 0.5, dust: 0.7, grain: 1.3, steps: 26 });
  throwing.position.set(6.5, 0, 0);
  throwing.rotation.y = Math.PI / 2;
  const dust = particles(ctx, {
    count: 900, seed: 6, shape: 'glow',
    motion: /* glsl */ `
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        p = vec3(-9.0 + 18.0 * a.x, -4.5 + 9.0 * a.y, -0.5 + 4.5 * a.z) + 0.22 * vec3(sin(t * 0.5 + b.x * 6.28), sin(t * 0.4 + b.y * 6.28) + 0.2 * t, cos(t * 0.45 + b.z * 6.28));
        size = 0.006 + 0.008 * b.w; angle = 0.0; color = vec4(vec3(1.0, 0.74, 0.46) * (0.5 + 2.2 * b.x), 1.0);
      }`,
  });
  root.add(shaft, throwing, dust);

  // ---- two shots: along the train, then down the film to the lens ----
  const one = {
    x: curve([-0.1, -3.4], [1.4, -3.9], [3, -4.6], [4.1, -5.2]), y: curve([-0.1, -0.9], [1.4, -0.55], [3, -0.7], [4.1, -1.2]), z: curve([-0.1, 2.5], [1.4, 3.6], [3, 5.2], [4.1, 6.1]),
    tx: curve([-0.1, -4.15], [1.4, -4.3], [3, -4.6], [4.1, -4.75]), ty: curve([-0.1, -0.85], [1.4, -0.7], [3, -0.75], [4.1, -0.85]),
  };
  const two = {
    x: curve([3.9, 5.1], [5, 5.4], [6, 6.2], [7, 8.7], [8.1, 9.6]), y: curve([3.9, 2.2], [5, 1.25], [6, 0.45], [7, 0.12], [8.1, 0.0]), z: curve([3.9, 2.0], [5, 2.5], [6, 3.4], [7, 2.2], [8.1, 0.0]),
    tx: curve([3.9, 3.2], [5, 3.6], [6, 4.4], [7, 5.8], [8.1, 6.2]), ty: curve([3.9, 1.5], [5, 0.75], [6, 0.12], [7, 0.0], [8.1, 0.0]),
  };
  return {
    update(local) {
      const t = local + shot * 4;
      const n = ticks(t);
      const a = -n * (TAU / 48) * 0.5;
      gearA.rotation.z = a;
      great.rotation.z = a;
      const b = meshed(a, 48, 24, B.line);
      gearB.rotation.z = b;
      gearC.rotation.z = meshed(b, 24, 18, C.line);
      const d = meshed(a, 48, 36, D.line);
      gearD.rotation.z = d;
      gearF.rotation.z = meshed(d, 36, 18, F.line);
      const e = meshed(b, 24, 12, E.line);
      gearE.rotation.z = e;
      escape.rotation.z = e + 0.1;
      // The anchor rocks about its own axle, once per tick.
      const rock = 0.075 * Math.cos((t / TICK) * Math.PI) * (1 - 0.25 * Math.cos((t / TICK) * TAU));
      anchor.position.set(E.x, E.y, 0.42).add(pivot).sub(pivot.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), rock));
      anchor.rotation.z = rock;
      const swing = 1.9 * Math.sin((t / TICK) * Math.PI * 0.5);
      balance.rotation.z = swing;
      spring.rotation.z = swing * 0.35;
      spring.scale.setScalar(1.25 * (1 + 0.02 * Math.sin((t / TICK) * Math.PI * 0.5)));

      const moved = SPEED * t;
      uMoved.value = moved;
      sprocketA.rotation.z = marks[1]!.angle + (marks[1]!.s - moved) / pull.r;
      sprocketB.rotation.z = marks[2]!.angle + (marks[2]!.s - moved) / hold.r;
      reelA.rotation.z = -moved / reelTop.r;
      reelB.rotation.z = -moved / reelEnd.r;
      const flicker = 0.9 + 0.1 * Math.sin((moved / PITCH) * TAU);
      uGate.value = flicker;
      throwing.material.uniforms.uPower!.value = 0.05 * flicker * smooth(6.2, 7.8, t);
      throwing.visible = !first;
      shaft.visible = first;
      key.intensity = first ? 1500 : 260;
      key.target.position.set(first ? -4.6 : 4, first ? -0.6 : 0.4, 0);
      rim.position.set(first ? -9 : 6, 3, first ? 3 : 8);
      rim.intensity = first ? 3.2 : 0.8;
    },
    camera(local) {
      const t = local + shot * 4;
      const p = first ? one : two;
      const position: [number, number, number] = [evaluate(p.x, t, 0), evaluate(p.y, t, 0), evaluate(p.z, t, 0)];
      const target: [number, number, number] = [evaluate(p.tx, t, 0), evaluate(p.ty, t, 0), first ? 0.1 : 0.12 * (1 - smooth(6, 7.5, t))];
      return { position, target, fov: first ? 36 : 38, aperture: first ? 0.055 : 0.05, roll: first ? 3 - 1.5 * t : 0 };
    },
    look: (local) => ({ exposure: 0.1 + 1.6 * smooth(7.3, 8, local + shot * 4) ** 2, glow: 0.09, flare: 0.1, streak: 0.14 }),
  };
});

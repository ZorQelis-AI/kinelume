// "Then something moves": the clockwork starts to tick.
import * as THREE from 'three';
import { beam, curve, defineWorld, evaluate, particles, studio } from 'kinelume/world';
import { ember } from './bulb';
import { glassy, metals, shelf } from './parts';
import { machine } from '../models/machine';

const clamp = (x: number) => Math.min(1, Math.max(0, x));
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

export default defineWorld(async (ctx) => {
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

  // ---- light ----
  const lamp = new THREE.PointLight('#ffb468', 30, 26, 1.75);
  lamp.position.set(1.75, 0.08, 0.1);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(1024, 1024);
  lamp.shadow.camera.near = 0.5;
  lamp.shadow.bias = -0.003;
  ctx.soften(lamp, 0.1);
  const key = new THREE.SpotLight('#ffcf98', 1500, 40, 0.5, 0.7, 2);
  key.position.set(2, 5.5, 10);
  key.target.position.set(-4.6, -0.6, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0005;
  ctx.soften(key, 0.5);
  const rim = new THREE.DirectionalLight('#6f95ff', 3.2);
  rim.position.set(-9, 3, 3);
  root.add(lamp, key, key.target, rim);
  const shaft = beam(ctx, { length: 13, from: 0.35, to: 2.6, color: '#ffbe78', intensity: 0.3, dust: 0.85, grain: 1.1, steps: 22 });
  shaft.position.set(1.0, 5.6, 2.6);
  shaft.lookAt(-6.4, -2.2, -0.2);
  const dust = particles(ctx, {
    count: 900, seed: 6, shape: 'glow',
    motion: /* glsl */ `
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        p = vec3(-9.0 + 18.0 * a.x, -4.5 + 9.0 * a.y, -0.5 + 4.5 * a.z) + 0.22 * vec3(sin(t * 0.5 + b.x * 6.28), sin(t * 0.4 + b.y * 6.28) + 0.2 * t, cos(t * 0.45 + b.z * 6.28));
        size = 0.006 + 0.008 * b.w; angle = 0.0; color = vec4(vec3(1.0, 0.74, 0.46) * (0.5 + 2.2 * b.x), 1.0);
      }`,
  });
  root.add(shaft, dust);

  // ---- the camera follows the train ----
  const path = {
    x: curve([-0.1, -3.4], [1.4, -3.9], [3, -4.6], [4.1, -5.2]), y: curve([-0.1, -0.9], [1.4, -0.55], [3, -0.7], [4.1, -1.2]), z: curve([-0.1, 2.5], [1.4, 3.6], [3, 5.2], [4.1, 6.1]),
    tx: curve([-0.1, -4.15], [1.4, -4.3], [3, -4.6], [4.1, -4.75]), ty: curve([-0.1, -0.85], [1.4, -0.7], [3, -0.75], [4.1, -0.85]),
  };
  return {
    update(t) {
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

    },
    camera(t) {
      return { position: [evaluate(path.x, t, 0), evaluate(path.y, t, 0), evaluate(path.z, t, 0)], target: [evaluate(path.tx, t, 0), evaluate(path.ty, t, 0), 0.1], fov: 36, aperture: 0.055, roll: 3 - 1.5 * t };
    },
    look: () => ({ exposure: 0.25, glow: 0.09, flare: 0.08, streak: 0.12 }),
  };
});

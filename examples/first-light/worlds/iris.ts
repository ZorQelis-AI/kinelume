// The iris opens stop by stop, and then all at once.
import * as THREE from 'three';
import { beam, defineWorld, evaluate, keys, particles, studio, wear } from 'kinelume/world';
import { glassy, metals, shelf } from './parts';
import { machine } from '../assets/machine';

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

const BLADES = 11;
const INNER = 0.66;
const OUTER = 1.12;
const PIVOT = (INNER + OUTER) / 2;
/** How far each blade swings in so that the hole has this radius: its inner edge is a circle that moves with it. */
const swing = (hole: number) => 2 * Math.asin(clamp((INNER - hole) / (2 * PIVOT)));

export default defineWorld(async (ctx) => {
  const { root, scene } = ctx;
  scene.background = new THREE.Color('#020203');
  await ctx.environment(studio([
    { size: [6, 1], intensity: 9, position: [0, 5, 4], color: '#ffd2a0' },
    { size: [1, 6], intensity: 10, position: [-5, 0, 4], color: '#8fb0ff' },
    { size: [1, 6], intensity: 6, position: [5, -1, 4], color: '#ffb676' },
  ], { ambient: '#050506' }), { intensity: 1.5 });
  const shine = metals();
  const part = shelf(await machine(), { ...shine, glass: glassy(0.3) });
  const barrel = part('barrel');
  barrel.scale.setScalar(1.12);
  barrel.position.z = 0.35;
  const front = part('lens_front');
  front.scale.setScalar(1.12);
  front.position.z = 0.35;
  // The barrel would shade its own blades from every light in front of it.
  barrel.traverse((o) => { o.castShadow = false; });
  root.add(barrel, front);

  // ---- blades: a ring cut into overlapping arcs, each turning about a pin at one end ----
  const outline = new THREE.Shape();
  const span = 2.35;
  outline.absarc(0, 0, OUTER, -0.12, span, false);
  outline.absarc(0, 0, INNER, span, -0.12, true);
  outline.closePath();
  const geometry = new THREE.ExtrudeGeometry(outline, { depth: 0.008, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.003, bevelSegments: 2, curveSegments: 64 });
  geometry.translate(-PIVOT, 0, 0);
  const steel = wear(new THREE.MeshPhysicalMaterial({ color: '#a9adb6', metalness: 1, roughness: 0.38, side: THREE.DoubleSide }), { scale: 0.35, smudge: 0.12, bump: 0.002, brushed: 6 });
  const blades = Array.from({ length: BLADES }, (_, i) => {
    const pin = new THREE.Group();
    const a = (i / BLADES) * Math.PI * 2;
    pin.position.set(Math.cos(a) * PIVOT, Math.sin(a) * PIVOT, -0.12);
    const blade = new THREE.Mesh(geometry, steel);
    blade.castShadow = blade.receiveShadow = true;
    // Each blade lies over the next: a slight tilt keeps them from cutting through each other.
    blade.rotation.set(0.05, -0.045, 0);
    pin.add(blade);
    root.add(pin);
    const rivet = part('screw');
    rivet.position.set(Math.cos(a) * PIVOT, Math.sin(a) * PIVOT, -0.07);
    rivet.scale.setScalar(0.22);
    root.add(rivet);
    return { pin, a };
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.99, 3, 128), shine.enamel);
  ring.position.z = -0.02;
  ring.receiveShadow = true;
  root.add(ring);

  const sunMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.8, 0.56).multiplyScalar(5) });
  const source = new THREE.Mesh(new THREE.CircleGeometry(1.4, 64), sunMaterial);
  source.position.z = -0.9;
  root.add(source);
  const key = new THREE.DirectionalLight('#ffc58a', 5);
  key.position.set(2.5, 3.5, 4);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -1.6, right: 1.6, top: 1.6, bottom: -1.6, near: 0.5, far: 12 });
  key.shadow.bias = -0.0006;
  ctx.soften(key, 0.35);
  const cool = new THREE.DirectionalLight('#7698ff', 1.4);
  cool.position.set(-4, -1, 3);
  root.add(key, cool);
  const ray = beam(ctx, { length: 9, from: 0.1, to: 0.4, color: '#ffd49c', intensity: 0, dust: 0.75, grain: 0.7, steps: 26 });
  ray.position.z = -0.1;
  const dust = particles(ctx, {
    count: 500, seed: 18, shape: 'glow',
    motion: /* glsl */ `
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        float w = a.x * 6.2832, r = 1.3 * sqrt(a.y); p = vec3(cos(w) * r, sin(w) * r, 0.2 + 2.3 * fract(a.z + t * (0.03 + 0.25 * t * b.x)));
        size = 0.003 + 0.004 * b.w; angle = 0.0; color = vec4(vec3(1.0, 0.8, 0.55) * 2.0 * b.y * b.y, 1.0);
      }`,
  });
  root.add(ray, dust);

  // A stop on every eighth note, then everything.
  const hole = keys([0, 0.0], [0.25, 0.0], [0.33, 0.07, 'outBack'], [0.5, 0.07], [0.58, 0.15, 'outBack'], [0.75, 0.15], [0.83, 0.24, 'outBack'], [1, 0.24],
    [1.08, 0.33, 'outBack'], [1.25, 0.33], [1.33, 0.42, 'outBack'], [1.5, 0.42], [2, 0.665, 'inCubic']);
  return {
    update(t) {
      const r = evaluate(hole, t, 0);
      for (const { pin, a } of blades) pin.rotation.z = a + swing(r);
      const u = ray.material.uniforms;
      u.uShape!.value.set(9, Math.max(0.01, r), 0.05 + r * 3.2);
      u.uPower!.value = 0.2 * smooth(0, 0.1, r) * (1 + 6 * smooth(1.5, 2, t));
    },
    camera: (t) => ({
      position: [0.28 * (1 - smooth(0, 2, t)), 0.16 * (1 - smooth(0, 2, t)), 4.5 - 0.5 * t - 3.1 * smooth(1.2, 2.15, t) ** 2],
      target: [0, 0, 0], fov: 33, roll: 9 - 8 * t, aperture: 0.05,
    }),
    look: (t) => ({ exposure: 0.15 + 4.5 * smooth(1.55, 2, t) ** 2, glow: 0.08 + 0.25 * smooth(1.5, 2, t), flare: 0.16, streak: 0.1 }),
  };
});

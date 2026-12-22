// The lamp, the reels and the lens at work: a beam crosses a dark room, and the camera goes with it into the picture.
import * as THREE from 'three';
import { standardMaterial } from 'kinelume/kiln';
import { beam, curve, defineWorld, evaluate, particles, studio, wear } from 'kinelume/world';
import { machine } from '../models/machine';
import { LENS, REEL, REELS, projector } from '../models/projector';
import { glassy, metals, shelf } from './parts';

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const SCREEN = 17, MIDDLE = 2.6;

export default defineWorld(async (ctx) => {
  const { root, scene } = ctx, shine = metals();
  scene.background = new THREE.Color('#020203');
  await ctx.environment(studio([
    { size: [7, 1.6], intensity: 7, position: [1, 9, 6], color: '#ffe0b8' }, { size: [1.6, 8], intensity: 7, position: [-10, 3, 4], color: '#86abff' }, { size: [10, 0.7], intensity: 3.5, position: [0, 5, 12], color: '#ffd2a0' },
  ], { ambient: '#07080b' }), { intensity: 0.8 });
  const cast = wear(new THREE.MeshPhysicalMaterial({ color: '#1f463d', roughness: 0.34, clearcoat: 0.7, clearcoatRoughness: 0.2 }), { smudge: 0.25, bump: 0.01, scale: 0.4 });
  const vent = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffa94e').multiplyScalar(4) });
  const own: Record<string, THREE.Material> = { ...shine, cast, vent };
  const body = projector().toObject((f) => own[f.name ?? ''] ?? standardMaterial(f));
  body.traverse((o) => { o.castShadow = o.receiveShadow = true; });
  root.add(body);
  const part = shelf(await machine(), { ...shine, glass: glassy() });
  const reels = REELS.map(([x, y, z]) => { const r = part('reel'); r.position.set(x, y, z); r.scale.setScalar(REEL); root.add(r); return r; });
  const lens = part('barrel');
  for (const name of ['lens_front', 'lens_back']) lens.add(part(name));
  lens.rotation.y = Math.PI / 2;
  lens.position.set(...LENS);
  lens.scale.setScalar(0.82);
  root.add(lens);
  const eye = new THREE.Mesh(new THREE.CircleGeometry(0.62, 48).rotateY(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#000' }));
  eye.position.set(LENS[0] + 0.22, LENS[1], 0);
  root.add(eye);

  // A wooden table, and the wall that the picture falls on.
  const wood = wear(new THREE.MeshPhysicalMaterial({ color: '#3a2114', roughness: 0.42, clearcoat: 0.25 }), { smudge: 0.4, bump: 0.015, scale: 0.6, brushed: true } as never);
  const table = new THREE.Mesh(new THREE.BoxGeometry(12, 0.4, 5.4), wood);
  table.position.set(-1.4, -0.29, 0); table.receiveShadow = true;
  root.add(table);
  const picture = await ctx.texture('assets/sea.jpg', { srgb: true });
  const uLight = { value: 0 }, uShake = { value: new THREE.Vector2() };
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(30, 18).rotateY(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { uPicture: { value: picture }, uLight, uShake }, vertexShader: 'varying vec2 vAt; void main() { vAt = position.zy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `uniform sampler2D uPicture; uniform float uLight; uniform vec2 uShake; varying vec2 vAt;
      void main() {
        vec2 p = vAt + uShake, uv = p / vec2(8.4, 4.725) + 0.5, edge = smoothstep(vec2(0.0), vec2(0.004), uv) * smoothstep(vec2(1.0), vec2(0.996), uv);
        float round_ = length(max(abs(p) - vec2(4.05, 2.21), 0.0)), inside = edge.x * edge.y * smoothstep(0.16, 0.13, round_);
        vec3 c = texture2D(uPicture, clamp(uv, 0.0, 1.0)).rgb * 1.25 * inside + vec3(0.16, 0.13, 0.11) * exp(-dot(p, p) * 0.018) * 0.12;
        gl_FragColor = vec4(c * uLight, 1.0);
      }` }));
  wall.position.set(SCREEN, MIDDLE, 0);
  root.add(wall);

  const key = new THREE.SpotLight('#ffdcae', 700, 30, 0.5, 0.8, 2);
  key.position.set(-1, 9.5, 7.5); key.target.position.set(-0.2, 2, 0); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0005; ctx.soften(key, 0.35);
  const rim = new THREE.DirectionalLight('#7f9fff', 2.2);
  rim.position.set(-8, 4, -6);
  const back = new THREE.PointLight('#cfe0ff', 0, 30, 1.2);
  back.position.set(SCREEN - 2, MIDDLE, 0);
  root.add(key, key.target, rim, back);
  const way = new THREE.Vector3(SCREEN - LENS[0], MIDDLE - LENS[1], 0), rays = beam(ctx, { length: way.length(), from: 0.42, to: 2.9, color: '#fff0d6', intensity: 0.5, dust: 0.75, grain: 1.2, steps: 30 });
  rays.position.set(LENS[0] + 0.5, LENS[1], 0);
  rays.lookAt(SCREEN, MIDDLE, 0);
  root.add(rays, particles(ctx, {
    count: 1100, seed: 6, shape: 'glow',
    motion: /* glsl */ `void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
      p = vec3(-3.0 + 19.0 * a.x, -0.5 + 6.5 * a.y, -3.0 + 6.0 * a.z) + 0.25 * vec3(sin(t * 0.5 + b.x * 6.28), sin(t * 0.4 + b.y * 6.28) + 0.2 * t, cos(t * 0.45 + b.z * 6.28));
      // Dust shines where the beam is.
      float along = clamp((p.x - 3.4) / 13.6, 0.0, 1.0), off = length(vec2(p.y - mix(1.55, 2.6, along), p.z)) / mix(0.42, 2.9, along), lit = step(3.4, p.x) * smoothstep(1.0, 0.75, off);
      size = 0.006 + 0.009 * b.w; angle = 0.0; color = vec4(vec3(1.0, 0.88, 0.7) * (0.12 + 5.0 * lit) * (0.3 + b.x) * (1.0 - smoothstep(4.4, 5.6, t)), 1.0);
    }`,
  }));
  const path = {
    x: curve([-0.1, -4.6], [2.0, -2.8], [3.6, 0.6], [4.8, 5.8], [5.8, 10.15], [6.1, 10.4]), y: curve([-0.1, 3.9], [2.0, 3.5], [3.6, 3.3], [4.8, 2.9], [6.1, 2.6]), z: curve([-0.1, 10.2], [2.0, 10.4], [3.6, 6.6], [4.8, 2.0], [6.1, 0.0]),
    tx: curve([-0.1, 0.4], [2.0, 1.2], [3.6, 6.5], [4.8, 13], [6.1, 17]), ty: curve([-0.1, 2.75], [2.0, 2.7], [3.6, 2.3], [4.8, 2.5], [6.1, 2.6]), tz: curve([-0.1, 0], [2.0, 0], [3.6, 0.1], [4.8, 0.05], [6.1, 0]),
  };
  return {
    update(t) {
      const on = smooth(0.55, 0.75, t), flicker = 0.93 + 0.07 * Math.sin(t * 75) * Math.sin(t * 31);
      reels[0]!.rotation.z = -t * 1.5 * on; reels[1]!.rotation.z = -t * 1.9 * on;
      uLight.value = on * flicker;
      uShake.value.set(0.012 * Math.sin(t * 23), 0.016 * Math.sin(t * 17 + 1)).multiplyScalar(1 - smooth(4.6, 5.8, t));
      (eye.material as THREE.MeshBasicMaterial).color.set('#ffe6c0').multiplyScalar(26 * on * flicker);
      vent.color.set('#ffa94e').multiplyScalar(0.05 + 3.2 * on * flicker);
      back.intensity = 26 * on * flicker;
      // On the way in, the light around the camera thins, so that the picture comes up clean.
      rays.material.uniforms.uPower!.value = 0.5 * on * flicker * (1 - 0.95 * smooth(3.9, 5.4, t));
    },
    camera: (t) => ({ position: [evaluate(path.x, t, 0), evaluate(path.y, t, 0), evaluate(path.z, t, 0)], target: [evaluate(path.tx, t, 0), evaluate(path.ty, t, 0), evaluate(path.tz, t, 0)], fov: 36, aperture: 0.03 * (1 - smooth(3.4, 5, t)) + 0.004 }),
    look: () => ({ exposure: 0.2, glow: 0.1, flare: 0.05, streak: 0.12 }),
  };
});

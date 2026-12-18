// The stars fall into place and become the name, in metal, on a wet black floor.
import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js';
import { beam, curve, defineWorld, evaluate, keys, mirror, particles, studio, wear } from 'kinelume/world';

interface Glyphs { advance: number; glyphs: { x: number; commands: { type: string; x?: number; y?: number; x1?: number; y1?: number; x2?: number; y2?: number }[] }[] }

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

const LANDS = 2; // the beat on which the letters become solid
const SIZE = 1.72;

export default defineWorld(async (ctx) => {
  const { root, scene } = ctx;
  scene.background = new THREE.Color('#030304');
  scene.fog = new THREE.FogExp2('#030304', 0.03);
  await ctx.environment(studio([
    { size: [16, 1.6], intensity: 7, position: [0, 7, 6], color: '#ffe2bd' },
    { size: [1.2, 9], intensity: 9, position: [-11, 2, 4], color: '#8fb2ff' },
    { size: [1.2, 9], intensity: 9, position: [11, 2, 4], color: '#ffbd7c' },
    { size: [20, 0.5], intensity: 6, position: [0, 1.2, 11], color: '#ffffff' },
    { size: [22, 5], intensity: 1.5, position: [0, 6, 11], color: '#cfd8ff' },
  ], { ambient: '#050507' }), { intensity: 0.75 });

  // ---- letters ----
  const { advance, glyphs } = await ctx.json<Glyphs>('models/letters.json');
  const steel = wear(new THREE.MeshPhysicalMaterial({ color: '#d7d3cc', metalness: 1, roughness: 0.2, clearcoat: 0.4, clearcoatRoughness: 0.1 }), { scale: 0.5, smudge: 0.09, bump: 0.0012, brushed: 9 });
  const gold = wear(new THREE.MeshPhysicalMaterial({ color: '#f0a13c', metalness: 1, roughness: 0.2, clearcoat: 0.4, clearcoatRoughness: 0.1 }), { scale: 0.5, smudge: 0.09, bump: 0.0012, brushed: 9 });
  const letters = new THREE.Group();
  root.add(letters);
  const pieces = glyphs.map(({ x, commands }, i) => {
    const path = new THREE.ShapePath();
    for (const c of commands) {
      if (c.type === 'M') path.moveTo(c.x!, -c.y!);
      else if (c.type === 'L') path.lineTo(c.x!, -c.y!);
      else if (c.type === 'Q') path.quadraticCurveTo(c.x1!, -c.y1!, c.x!, -c.y!);
      else if (c.type === 'C') path.bezierCurveTo(c.x1!, -c.y1!, c.x2!, -c.y2!, c.x!, -c.y!);
    }
    // The font's outer lines run clockwise once y points up; holes are the ones inside another line.
    const rings = path.subPaths.map((p) => ({ points: p.getPoints(12), area: 0 })).map((r) => ({ ...r, area: Math.abs(THREE.ShapeUtils.area(r.points)) })).sort((a, b) => b.area - a.area);
    const shapes: THREE.Shape[] = [];
    for (const r of rings) {
      const around = shapes.find((s) => inside(r.points[0]!, s.getPoints(1)));
      if (around) around.holes.push(new THREE.Path(r.points));
      else shapes.push(new THREE.Shape(r.points));
    }
    const geometry = new THREE.ExtrudeGeometry(shapes, { depth: 0.34, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.022, bevelSegments: 5, curveSegments: 12 });
    geometry.translate(x - advance / 2, 0, -0.17);
    geometry.scale(SIZE, SIZE, SIZE);
    const mesh = new THREE.Mesh(geometry, i < 4 ? steel : gold);
    mesh.castShadow = mesh.receiveShadow = true;
    letters.add(mesh);
    return mesh;
  });
  function inside(p: THREE.Vector2, ring: THREE.Vector2[]) {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]!, b = ring[j]!;
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
    }
    return hit;
  }

  // ---- stars that know their place on a letter ----
  const COUNT = 42000;
  const homes = new Float32Array(COUNT * 3);
  const rng = ctx.random(404);
  const samplers = pieces.map((mesh) => (new MeshSurfaceSampler(mesh) as MeshSurfaceSampler & { setRandomGenerator(rng: () => number): MeshSurfaceSampler }).setRandomGenerator(rng).build());
  const weights = pieces.map((mesh) => { mesh.geometry.computeBoundingBox(); const s = mesh.geometry.boundingBox!.getSize(new THREE.Vector3()); return s.x * s.y; });
  const total = weights.reduce((a, b) => a + b, 0);
  const point = new THREE.Vector3();
  for (let i = 0; i < COUNT; i++) {
    let pick = rng() * total;
    let k = 0;
    while (k < weights.length - 1 && pick > weights[k]!) pick -= weights[k++]!;
    samplers[k]!.sample(point);
    point.toArray(homes, i * 3);
  }
  const swarm = particles(ctx, {
    count: COUNT, seed: 9, shape: 'spark',
    motion: /* glsl */ `
      attribute vec3 home;
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        // Each arrives on a spiral from deep space, left to right, all of them by the beat.
        float late = 0.45 * a.x + 0.28 * smoothstep(-4.1, 4.1, home.x);
        float q = clamp((t + 0.12 - late) / 1.3, 0.0, 1.0);
        float e = 1.0 - pow(1.0 - q, 3.4);
        float w = a.y * 6.2832 + (1.0 - e) * (3.0 + 2.6 * b.x), r = (1.0 - e) * (3.0 + 8.0 * a.z);
        vec3 from = vec3(home.x * 0.35 + cos(w) * r, home.y * 0.4 + 0.9 + sin(w) * r * 0.7, home.z + (1.0 - e) * (-20.0 + 27.0 * b.y));
        p = mix(from, home, smoothstep(0.35, 1.0, q));
        if (e < 0.999) p += kCurl(home * 1.4 + vec3(0.0, 0.0, t * 0.7)) * (1.0 - e) * e;
        // On the beat some are knocked off as sparks; the rest sink into the metal.
        float after = t - ${LANDS.toFixed(1)};
        float loose = step(0.86, b.z);
        float k = 1.0;
        if (after > 0.0) {
          vec3 v = vec3((b.x - 0.5) * 3.4, 0.5 + 3.2 * b.y * b.y, 0.6 + 4.2 * a.w);
          p += loose * (v * (1.0 - exp(-2.2 * after)) / 2.2 + vec3(0.0, -1.5, 0.0) * after * after);
          if (p.y < 0.01) p.y = 0.01 + abs(p.y) * 0.3 * exp(-after * 2.0);
          k = mix(exp(-after * 9.0), exp(-after * (1.1 + 1.8 * a.w)), loose);
        }
        size = (0.007 + 0.009 * b.w) * mix(1.0, 1.5, loose * step(0.0, after)); angle = 0.0;
        vec3 hot = mix(vec3(0.66, 0.80, 1.0), vec3(1.0, 0.60, 0.24), smoothstep(-0.6, 0.9, home.x + (b.x - 0.5) * 0.6));
        color = vec4(hot * (5.0 + 12.0 * (1.0 - e) + 60.0 * exp(-abs(after) * 10.0)) * k, smoothstep(0.0, 0.12, q) * step(0.004, k));
      }`,
  });
  swarm.geometry.setAttribute('home', new THREE.InstancedBufferAttribute(homes, 3));
  root.add(swarm);

  // ---- floor, and the ring of light the landing sends across it ----
  const floor = mirror(ctx, { size: 80, color: '#050506', strength: 0.34, blur: 0.22, wet: 0.75, fadeAt: 30, fade: '#030304', scale: 0.5 });
  root.add(floor);
  const uSince = { value: -1 };
  const wave = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uSince },
    vertexShader: 'varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uSince; varying vec2 vAt;
      void main() {
        float d = length(max(abs(vAt) - vec2(4.0, 0.0), 0.0)), r = 9.0 * (1.0 - exp(-uSince * 1.5));
        float ring = exp(-pow((d - r) / (0.05 + 0.07 * uSince), 2.0)) + 0.16 * exp(-max(r - d, 0.0) * 1.8) * step(d, r);
        gl_FragColor = vec4(vec3(1.0, 0.66, 0.34) * ring * 7.0 * exp(-uSince * 3.4) * step(0.0, uSince), 1.0);
      }`,
  }));
  wave.position.y = 0.006;
  root.add(wave);

  // ---- light: two projectors behind the name, one that sweeps across its face ----
  const key = new THREE.SpotLight('#fff0dc', 0, 40, 0.5, 0.8, 2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0005;
  ctx.soften(key, 0.35);
  const left = new THREE.SpotLight('#7ea4ff', 0, 40, 0.7, 1, 2);
  left.position.set(-8, 4.5, -5);
  left.target.position.set(-1, 1, 0);
  const right = new THREE.SpotLight('#ffa552', 0, 40, 0.7, 1, 2);
  right.position.set(8, 4.5, -5);
  right.target.position.set(1, 1, 0);
  const pulse = new THREE.PointLight('#ffb066', 0, 18, 1.8);
  pulse.position.set(0, 1.4, 3.2);
  root.add(key, key.target, left, left.target, right, right.target, pulse);
  const rays = ([[-5.2, '#9ab8ff', 0.24], [0, '#ffe3bd', 0.3], [5.2, '#ffb774', 0.24]] as const).map(([x, color, power]) => {
    const ray = beam(ctx, { length: 22, from: 0.16, to: 3.4, color, intensity: 0, dust: 0.75, grain: 1.5, steps: 24 });
    ray.position.set(x * 1.25, 4.4, -9.5);
    root.add(ray);
    return { ray, x, power };
  });
  const dust = particles(ctx, {
    count: 700, seed: 33, shape: 'glow',
    motion: /* glsl */ `
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        p = vec3(-9.0 + 18.0 * a.x, 4.5 * a.y, -5.0 + 11.0 * a.z) + 0.3 * vec3(sin(t * 0.4 + b.x * 6.28), sin(t * 0.33 + b.y * 6.28) + 0.12 * t, cos(t * 0.37 + b.z * 6.28));
        size = 0.006 + 0.008 * b.w; angle = 0.0; color = vec4(mix(vec3(0.6, 0.75, 1.0), vec3(1.0, 0.72, 0.42), a.x) * (0.3 + 1.8 * b.x * b.x), smoothstep(0.8, 2.4, t));
      }`,
  });
  root.add(dust);

  const path = {
    x: curve([-0.1, -2.2], [2, -1.2], [5, 0.2], [10.1, 1.1]), y: curve([-0.1, 0.45], [2, 0.62], [5, 1.0], [10.1, 1.2]), z: curve([-0.1, 7.2], [2, 9.4], [5, 10.4], [10.1, 11.2]),
  };
  const sweep = curve([2, -9], [4, -2], [6.4, 4.5], [10, 8]);
  return {
    update(t) {
      const since = t - LANDS;
      letters.visible = since > -0.04;
      uSince.value = since;
      swarm.visible = since < 4;
      const hit = since > 0 ? Math.exp(-since * 5) : 0;
      const on = smooth(-0.04, 0.5, since);
      key.position.set(evaluate(sweep, t, 0), 5.5, 8.5);
      key.target.position.set(evaluate(sweep, t, 0) * 0.35, 0.9, 0);
      key.intensity = 520 * on;
      left.intensity = 900 * on;
      right.intensity = 900 * on;
      pulse.intensity = 46 * hit;
      rays.forEach(({ ray, x, power }, i) => {
        ray.lookAt(x * 0.5 + 0.9 * Math.sin(t * 0.32 + i * 2.1), 0.6, 2);
        ray.material.uniforms.uPower!.value = power * (smooth(0.0, 1.4, since) + 1.6 * hit);
      });
    },
    camera(t) {
      const since = t - LANDS;
      const jolt = since > 0 ? 0.035 * Math.exp(-since * 6) : 0;
      const position: [number, number, number] = [evaluate(path.x, t, 0) + jolt * Math.sin(t * 71), evaluate(path.y, t, 0) + jolt * Math.cos(t * 89), evaluate(path.z, t, 0)];
      return { position, target: [0, 0.55 + 0.1 * smooth(2, 6, t), 0], fov: 34, aperture: 0.05, focus: Math.hypot(position[0], position[1] - 0.9, position[2] - 0.2) };
    },
    look: (t) => ({
      exposure: evaluate(keys([0, 2.2], [0.5, 0.15, 'outQuad'], [1.9, 0.15], [2.02, 0.7, 'outQuad'], [2.7, 0.2, 'outQuad']), t, 0),
      glow: 0.08 + 0.08 * Math.exp(-Math.abs(t - LANDS) * 5), flare: 0.12 * Math.exp(-Math.abs(t - LANDS) * 4), streak: 0.14,
    }),
  };
});

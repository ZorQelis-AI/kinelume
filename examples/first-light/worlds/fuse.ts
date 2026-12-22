// "It starts with a spark": a burning fuse crosses a watchmaker's bench, lighting what it passes.
import * as THREE from 'three';
import { curve, defineWorld, evaluate, noiseGLSL, particles, studio, wear } from 'kinelume/world';
import { metals, shelf } from './parts';
import { machine } from '../models/machine';

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

const LIT = 0.5; // the moment the fuse catches
const FROM = -3.3;
const SPEED = 1.36;
/** How far along the cord the fire has come. */
const burnt = (t: number) => FROM + SPEED * Math.max(0, t - LIT) + 0.05 * Math.sin(Math.max(0, t - LIT) * 5);
const CORD = 0.062;
/** The middle of the cord at `s`. Same in GLSL below. */
const along = (s: number): [number, number, number] => [s, CORD + 0.1 * Math.max(0, Math.sin(s * 1.15 + 0.6)) ** 2, 0.3 * Math.sin(s * 0.9) + 0.12 * Math.sin(s * 2.3 + 1)];
const alongGLSL = /* glsl */ `
vec3 along(float s) { float k = max(0.0, sin(s * 1.15 + 0.6)); return vec3(s, ${CORD} + 0.1 * k * k, 0.3 * sin(s * 0.9) + 0.12 * sin(s * 2.3 + 1.0)); }
float burnt(float t) { float u = max(0.0, t - ${LIT}); return ${FROM.toFixed(2)} + ${SPEED} * u + 0.05 * sin(u * 5.0); }`;

export default defineWorld(async (ctx) => {
  const { root, scene } = ctx;
  scene.background = new THREE.Color('#010102');
  await ctx.environment(studio([
    { size: [7, 1.2], intensity: 3.2, position: [0, 5, -5], color: '#8fb4ff' },
    { size: [1, 4], intensity: 2.4, position: [-7, 2, -2], color: '#ff9a52' },
    { size: [3, 0.6], intensity: 2, position: [6, 3, 3], color: '#bcd0ff' },
  ], { ambient: '#020203' }), { intensity: 0.1 });
  const shine = metals();
  const part = shelf(await machine(), shine);

  // ---- the bench: dark, oiled, brushed steel ----
  const bench = new THREE.Mesh(new THREE.PlaneGeometry(30, 16).rotateX(-Math.PI / 2), wear(
    new THREE.MeshPhysicalMaterial({ color: '#2a2b30', metalness: 0.85, roughness: 0.42 }),
    { scale: 0.5, smudge: 0.5, bump: 0.012, amount: 0.5, dirt: '#0a0807', brushed: 7 },
  ));
  bench.receiveShadow = true;
  root.add(bench);

  // ---- parts waiting on the bench ----
  const lay = (name: string, x: number, z: number, { y = 0, turn = 0, tip = 0, size = 1 } = {}) => {
    const p = part(name);
    p.rotation.set(-Math.PI / 2 + tip, 0, turn, 'XYZ');
    p.position.set(x, y, z);
    p.scale.setScalar(size);
    root.add(p);
    return p;
  };
  /** A wheel standing on its rim, leaning back a little. */
  const prop = (name: string, x: number, z: number, radius: number, { size = 1, lean = 0.2, face = 0, turn = 0 } = {}) => {
    const p = part(name);
    p.rotation.set(-lean, face, turn, 'YXZ');
    p.position.set(x, radius * size * Math.cos(lean), z);
    p.scale.setScalar(size);
    root.add(p);
  };
  prop('gear48', -3.9, -2.5, 2.48, { size: 0.62, face: 0.35 });
  prop('gear24', -2.05, -1.45, 1.29, { size: 0.52, face: -0.25, turn: 0.1 });
  prop('escape', -0.75, -1.15, 1.0, { size: 0.5, face: 0.4, turn: 0.2 });
  prop('gear36', 0.35, -2.05, 1.89, { size: 0.7, face: -0.1 });
  prop('gear18', 1.5, -1.05, 0.99, { size: 0.5, face: 0.3, turn: 0.3 });
  prop('balance', 2.55, -1.35, 1.05, { size: 0.66, face: -0.35 });
  prop('gear72', 3.9, -3.1, 3.7, { size: 0.5, face: -0.3 });
  prop('reel', -0.9, -3.6, 1.62, { size: 0.95, face: 0.15 });
  lay('screw', -0.35, 0.62, { turn: 0.3, size: 0.8 });
  lay('screw', 0.2, 0.86, { turn: 1.1, size: 0.6 });
  lay('screw', 2.75, 0.72, { turn: 2.1, size: 0.7 });
  const stand = part('pillar');
  stand.rotation.x = -Math.PI / 2;
  stand.position.set(-1.35, 0.4, -2.1);
  stand.scale.setScalar(0.8);
  const socket = part('socket');
  socket.rotation.y = -Math.PI / 2 - 0.15;
  socket.scale.setScalar(0.52);
  socket.position.set(4.25, 0.28, 0.02);
  root.add(stand, socket);

  // ---- the cord: three twisted strands that know how far along they are ----
  const uTip = { value: FROM };
  const cloth = new THREE.MeshStandardMaterial({ color: '#b58a56', roughness: 0.95 });
  cloth.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTip, uTime: ctx.uniforms.uTime });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float run; varying float vRun; varying vec3 vAt; uniform float uTip; ${alongGLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRun = run; vAt = position;
        // Burnt cord shrivels to ash.
        transformed = mix(transformed, along(run), 0.42 * smoothstep(0.02, -0.35, run - uTip));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vRun; varying vec3 vAt; uniform float uTip, uTime; ${noiseGLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float ragged = kFbm(vAt * 26.0);
        float left = vRun - uTip + (ragged - 0.5) * 0.14;
        float threads = 0.72 + 0.5 * kNoise(vec3(vRun * 14.0, vAt.yz * 160.0));
        diffuseColor.rgb *= threads;
        diffuseColor.rgb = mix(vec3(0.018, 0.014, 0.012) + 0.05 * smoothstep(0.55, 0.75, ragged), diffuseColor.rgb, smoothstep(0.0, 0.22, left));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          float edge = exp(-pow((left + 0.02) / 0.035, 2.0));
          float veins = smoothstep(0.5, 0.66, ragged) * exp(min(0.0, left) * 3.2) * step(left, 0.02) * (0.6 + 0.4 * sin(uTime * 17.0 + vRun * 60.0));
          totalEmissiveRadiance += vec3(1.0, 0.34, 0.06) * (edge * 22.0 + veins * 5.0) * step(${LIT}, uTime);
        }`);
  };
  for (let k = 0; k < 3; k++) {
    const points: THREE.Vector3[] = [];
    const runs: number[] = [];
    for (let s = -8; s <= 4.3; s += 0.02) {
      const [x, y, z] = along(s);
      const a = s * 15 + (k * Math.PI * 2) / 3;
      points.push(new THREE.Vector3(x, y + Math.sin(a) * 0.031, z + Math.cos(a) * 0.031));
      runs.push(s);
    }
    const sides = 10;
    const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), points.length - 1, 0.036, sides);
    const run = new Float32Array(tube.getAttribute('position').count);
    for (let i = 0; i < points.length; i++) for (let j = 0; j <= sides; j++) run[i * (sides + 1) + j] = runs[i]!;
    tube.setAttribute('run', new THREE.BufferAttribute(run, 1));
    const strand = new THREE.Mesh(tube, cloth);
    strand.castShadow = strand.receiveShadow = true;
    root.add(strand);
  }

  // ---- fire ----
  const flame = new THREE.PointLight('#ff9d4d', 0, 12, 1.9);
  flame.castShadow = true;
  flame.shadow.mapSize.set(1024, 1024);
  flame.shadow.bias = -0.002;
  flame.shadow.camera.near = 0.04;
  ctx.soften(flame, 0.035);
  root.add(flame);
  const cold = new THREE.DirectionalLight('#7fa6ff', 0.22);
  cold.position.set(-3, 5, -6);
  root.add(cold);

  const heat = /* glsl */ `vec3 heat(float k) { return mix(vec3(1.0, 0.16, 0.02), mix(vec3(1.0, 0.5, 0.14), vec3(1.0, 0.86, 0.6), smoothstep(0.55, 1.0, k)), smoothstep(0.0, 0.55, k)); }`;
  const sparks = particles(ctx, {
    count: 2600, seed: 3, shape: 'spark',
    motion: /* glsl */ `
      ${alongGLSL} ${heat}
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        float life = 0.25 + 0.75 * b.x * b.x + 0.12;
        float age = mod(t + a.w * life, life), born = t - age;
        float k = 1.0 - age / life;
        vec3 v = normalize(vec3(-0.35 + 1.5 * (a.x - 0.5), 0.25 + 1.1 * a.y, 1.7 * (a.z - 0.5))) * (0.5 + 3.0 * b.y * b.y);
        float drag = (1.0 - exp(-3.2 * age)) / 3.2;
        p = along(burnt(born)) + vec3(0.02, 0.03, 0.0) + v * drag;
        p.y -= 2.6 * age * age;
        // Sparks skip off the bench.
        if (p.y < 0.008) p.y = 0.008 + abs(p.y) * 0.35 * k;
        p += (kCurl(vec3(a.xy * 9.0, t * 2.0)) - 0.0) * 0.05 * age;
        size = 0.0045 + 0.0065 * b.z; angle = 0.0;
        color = vec4(heat(k) * (5.0 + 52.0 * k * k), step(${LIT}, born) * smoothstep(0.0, 0.1, k));
      }`,
  });
  // The strike: a burst when the fuse catches.
  const strike = particles(ctx, {
    count: 900, seed: 14, shape: 'spark',
    motion: /* glsl */ `
      ${alongGLSL} ${heat}
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        float age = t - ${LIT} - 0.02 * a.w, life = 0.35 + 1.1 * b.x * b.x, k = 1.0 - age / life;
        float turn = a.x * 6.2832, up = a.y;
        vec3 v = vec3(cos(turn) * (1.0 - up * 0.6), 0.2 + up * 1.2, sin(turn) * (1.0 - up * 0.6)) * (0.8 + 5.2 * b.y * b.y);
        p = along(${FROM.toFixed(2)}) + v * (1.0 - exp(-3.4 * age)) / 3.4; p.y -= 2.4 * age * age;
        if (p.y < 0.008) p.y = 0.008 + abs(p.y) * 0.3 * max(k, 0.0);
        size = 0.005 + 0.008 * b.z; angle = 0.0;
        color = vec4(heat(k) * (8.0 + 80.0 * k * k), step(0.0, age) * step(0.0, k));
      }`,
  });
  const core = particles(ctx, {
    count: 3, seed: 2, shape: 'glow',
    motion: /* glsl */ `
      ${alongGLSL}
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        p = along(burnt(t)) + vec3(0.0, 0.015, 0.0); angle = 0.0;
        float flick = 0.75 + 0.5 * kNoise(vec3(t * 23.0, a.xy * 5.0)), on = smoothstep(${LIT} - 0.02, ${LIT} + 0.02, t);
        float burst = 1.0 + 5.0 * exp(-max(0.0, t - ${LIT}) * 9.0);
        size = (0.045 + 0.05 * a.x) * flick * sqrt(burst);
        color = vec4(vec3(1.0, 0.62, 0.28) * 20.0 * flick * burst, on);
      }`,
  });
  const uGlowAt = { value: new THREE.Vector3(0, 1, 0) };
  const smoke = particles(ctx, {
    count: 170, seed: 9, shape: 'smoke', soft: 0.08, light: { from: [0.4, -0.6, 0.2], color: '#ffa867', intensity: 1 }, uniforms: { uGlowAt },
    motion: /* glsl */ `
      ${alongGLSL} uniform vec3 uGlowAt;
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        float life = 2.6, age = mod(t + a.w * life, life), born = t - age, k = age / life;
        p = along(burnt(born) - 0.03) + vec3(-0.12 * k, 0.75 * k + 0.1 * k * k, 0.05 * (a.x - 0.5)) + kCurl(vec3(a.y * 2.0, born * 0.8, k * 1.2 + t * 0.15)) * 0.16 * k;
        size = 0.035 + 0.3 * k; angle = a.z * 6.28 + k * 1.5;
        float near = length(p - uGlowAt);
        color = vec4(vec3(1.0, 0.72, 0.5) * (0.05 + 0.9 / (1.0 + near * near * 14.0)), step(${LIT}, born) * 0.24 * smoothstep(0.0, 0.12, k) * pow(1.0 - k, 1.4));
      }`,
  });
  const dust = particles(ctx, {
    count: 420, seed: 31, shape: 'glow', uniforms: { uGlowAt },
    motion: /* glsl */ `
      uniform vec3 uGlowAt;
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        p = vec3(-5.0 + 11.0 * a.x, 0.05 + 1.7 * a.y, -2.4 + 4.6 * a.z) + 0.16 * vec3(sin(t * 0.5 + b.x * 6.28), sin(t * 0.37 + b.y * 6.28), cos(t * 0.43 + b.z * 6.28));
        vec3 d = p - uGlowAt; size = 0.004 + 0.004 * b.w; angle = 0.0;
        color = vec4(vec3(1.0, 0.7, 0.42) * 6.0 / (0.12 + dot(d, d) * 1.3), step(${LIT}, t));
      }`,
  });
  root.add(sparks, strike, core, smoke, dust);

  // ---- camera: tracks the fire, close and low, drifting around it ----
  const path = {
    x: curve([0, -2.7], [1.6, -1.9], [3.4, 0.5], [5, 2.5], [6.2, 3.5]),
    y: curve([0, 0.42], [1.6, 0.5], [3.4, 0.78], [5, 0.62], [6.2, 0.44]),
    z: curve([0, 1.35], [1.6, 1.75], [3.4, 2.05], [5, 1.75], [6.2, 1.2]),
    tx: curve([0, -3.2], [1.6, -1.65], [3.4, 0.55], [5, 2.95], [6.2, 4.1]),
  };
  return {
    update(t) {
      const s = burnt(t);
      uTip.value = s;
      const [x, y, z] = along(s);
      const flick = 0.78 + 0.16 * Math.sin(t * 41) + 0.12 * Math.sin(t * 67 + 1) + 0.08 * Math.sin(t * 23 + 2);
      flame.position.set(x + 0.02, y + 0.085, z + 0.03);
      const on = t < LIT ? 0 : 1;
      flame.intensity = on * (3.9 * flick + 22 * Math.exp(-(t - LIT) * 7) + 5 * smooth(5.2, 5.9, t));
      uGlowAt.value.copy(flame.position);
      cold.intensity = 0.05 + 0.2 * smooth(0.5, 2.5, t);
    },
    camera(t) {
      const shake = 0.012 * Math.exp(-Math.max(0, t - LIT) * 3) * (t > LIT ? 1 : 0);
      const tip = along(burnt(t));
      const position: [number, number, number] = [evaluate(path.x, t, 0) + shake * Math.sin(t * 70), evaluate(path.y, t, 0) + shake * Math.cos(t * 83), evaluate(path.z, t, 0)];
      const target: [number, number, number] = [evaluate(path.tx, t, 0), 0.16, tip[2] * 0.6 - 0.05];
      return { position, target, fov: 33, roll: -2 + 0.5 * t, aperture: 0.03, focus: Math.hypot(position[0] - tip[0], position[1] - tip[1], position[2] - tip[2]) };
    },
    look: (t) => ({ exposure: 0.25 + 1.2 * smooth(5.55, 6, t), glow: 0.09 + 0.1 * Math.exp(-Math.max(0, t - LIT) * 4), flare: 0.07, streak: 0.1 }),
  };
});

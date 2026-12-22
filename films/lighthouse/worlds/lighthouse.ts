// The lighthouse at sea: empty water, then the model part by part, then its light. One place and one run of time, like the
// bench: `from` is the film's second at which a scene begins.
import * as THREE from 'three';
import { standardMaterial, type Model } from 'kinelume/kiln';
import { beam, defineWorld, noiseGLSL, reflection, studio } from 'kinelume/world';
import lighthouse, { TOP, WINDOWS, cuttings, ground } from '../models/lighthouse';

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const settle = (a: number, b: number, x: number) => 1 - (1 - clamp((x - a) / (b - a))) ** 3;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const TAU = Math.PI * 2;

/** When each step of the building begins; the film's scenes begin at the same seconds. */
export const STEP = { land: 4, tower: 6, windows: 8, railing: 10, lens: 12, gulls: 14, path: 16, whole: 18, light: 22 } as const;

/** The evening sky, shared by the dome, the water and the haze. Embers in the west, ink overhead. */
const skyGLSL = /* glsl */ `
uniform float uNight;
vec3 skyAt(vec3 d) {
  float h = max(d.y, 0.0), west = 0.5 + 0.5 * dot(normalize(d.xz + 1e-5), normalize(vec2(-0.55, -1.0)));
  vec3 zenith = mix(vec3(0.014, 0.021, 0.038), vec3(0.0045, 0.0065, 0.012), uNight);
  vec3 low = mix(vec3(0.060, 0.060, 0.082), vec3(0.50, 0.125, 0.032), pow(west, 3.0));
  low = mix(low, mix(vec3(0.012, 0.017, 0.030), vec3(0.17, 0.045, 0.017), pow(west, 4.0)), uNight);
  vec3 band = mix(vec3(0.075, 0.046, 0.060), vec3(0.025, 0.017, 0.024), uNight);
  vec3 c = mix(low, band, 1.0 - exp(-h * 12.0));
  return mix(c, zenith, 1.0 - exp(-h * 6.0));
}`;

export default defineWorld<{ from: number; vertical: boolean }>(async (ctx, { from, vertical }) => {
  const { root, scene } = ctx;
  const uNight = { value: 0 }, uLand = { value: 1 };
  await ctx.environment(studio([
    { size: [14, 5], intensity: 1.1, position: [-6, 3.5, -12], color: '#ff9560' },
    { size: [10, 8], intensity: 0.85, position: [9, 9, 8], color: '#b9c6dd' },
    { size: [4, 10], intensity: 0.8, position: [-13, 5, 5], color: '#c4cfe2' },
  ], { ambient: '#23262e' }), { intensity: 0.75 });
  scene.background = new THREE.Color('#14171c');

  // ---- parts that arrive with a hot edge, as if they were being poured ----
  const HOT = new THREE.Color('#ff5a0a').multiplyScalar(1.5);
  /** One step of the building: its parts share a front, below which they are there. `round` sweeps about the tower instead. */
  const step = (round = false) => {
    const own = { uFront: { value: 1e3 }, uEdge: { value: 0.22 }, uRound: { value: round ? 1 : 0 }, uFlap: { value: 0 } };
    const made = new Map<string, THREE.Material>();
    const material = (look: Parameters<typeof standardMaterial>[0]) => {
      const key = look.name ?? '';
      let m = made.get(key);
      if (m) return m;
      m = standardMaterial(look);
      if (key === 'glass') m = new THREE.MeshPhysicalMaterial({ color: '#dfe8ee', roughness: 0.04, transparent: true, opacity: 0.22, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false });
      m.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, own, { uHot: { value: HOT } });
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace; uniform float uFlap;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y += uFlap * min(1.0, transformed.x * transformed.x * 1.6);')
          .replace('#include <project_vertex>', `#include <project_vertex>
            vec4 place = vec4(transformed, 1.0);
            #ifdef USE_INSTANCING
              place = instanceMatrix * place;
            #endif
            vPlace = (modelMatrix * place).xyz;`);
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace; uniform float uFront, uEdge, uRound; uniform vec3 uHot;')
          .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
            float along = uRound > 0.5 ? fract(atan(vPlace.x, vPlace.z) / 6.2831853 + 0.5) : vPlace.y;
            if (along > uFront) discard;`)
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uHot * exp(-(uFront - along) / uEdge * 3.0);');
      };
      m.customProgramCacheKey = () => `poured-${key === 'glass'}`;
      made.set(key, m);
      return m;
    };
    return { own, material, made };
  };

  const model = (await lighthouse({}, ctx as never)) as Model;
  const steps = { land: step(), tower: step(), railing: step(true), lens: step(), gulls: step(), path: step() };
  const belongs: Record<string, keyof typeof steps> = { land: 'land', grass: 'land', rocks: 'land', tower: 'tower', gallery: 'railing', lantern: 'lens', gulls: 'gulls', path: 'path', cottage: 'path', jetty: 'path', boat: 'path' };
  const things: Record<string, THREE.Object3D> = {};
  for (const [name, own] of Object.entries(belongs)) {
    const thing = model.toObject((look) => steps[own].material(look)).children.find((c) => c.name === name)!;
    things[name] = thing;
    root.add(thing);
    thing.traverse((o) => { if (((o as THREE.Mesh).material as THREE.Material | undefined)?.transparent) o.castShadow = o.receiveShadow = false; });
  }
  const glowing = (name: string) => Object.values(steps).flatMap((s) => (s.made.has(name) ? [s.made.get(name) as THREE.MeshStandardMaterial] : []));
  const windows = glowing('window'), lamps = glowing('lamp');

  // What is cut out of the tower: hot plugs that are pulled out one after another.
  const cut = new THREE.MeshBasicMaterial({ color: '#000000' });
  const plugs = from <= STEP.windows ? cuttings().toObject(() => cut) : new THREE.Group();
  root.add(plugs);

  // ---- light ----
  const sun = new THREE.DirectionalLight('#ff8a52', 2.6);
  sun.position.set(-13, 6, -16);
  const key = new THREE.DirectionalLight('#cdd8ea', 1.7);
  key.position.set(10, 15, 12);
  for (const l of [sun, key]) {
    l.castShadow = true;
    l.shadow.mapSize.set(2048, 2048);
    Object.assign(l.shadow.camera, { left: -8, right: 8, top: 10, bottom: -6, near: 2, far: 50 });
    l.shadow.bias = -0.0006;
    l.shadow.normalBias = 0.02;
    ctx.soften(l, 0.5);
    l.target.position.set(0, 2.5, 0);
    root.add(l, l.target);
  }
  const lamp = new THREE.PointLight('#ffe2b0', 0, 16, 1.4);
  lamp.position.set(0, TOP + 6, 0);
  root.add(lamp);
  const turning = new THREE.Group();
  turning.position.set(0, TOP + 6, 0);
  const rays = [0, Math.PI].map((turn) => { const b = beam(ctx, { length: 30, from: 0.24, to: 1.9, color: '#ffcf96', intensity: 0, dust: 0.45, grain: 2.6, steps: 28 }); b.rotation.y = turn; turning.add(b); return b; });
  root.add(turning);
  const flare = new THREE.Mesh(new THREE.SphereGeometry(0.2, 32, 16), new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  flare.position.set(0, TOP + 6, 0);
  root.add(flare);

  // ---- sky and sea ----
  const dome = new THREE.Mesh(new THREE.SphereGeometry(130, 64, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { ...ctx.uniforms, uNight },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec3 vDir; ${noiseGLSL} ${skyGLSL}
      void main() {
        vec3 d = normalize(vDir), c = skyAt(d);
        // Long, thin clouds that catch the last light from below.
        float cloud = smoothstep(0.52, 0.8, kFbm(vec3(d.x * 2.2, d.y * 15.0, d.z * 2.2) + vec3(uTime * 0.004, 0.0, 3.0))) * smoothstep(0.02, 0.1, d.y) * smoothstep(0.6, 0.18, d.y);
        c = mix(c, c * 0.62 + skyAt(normalize(vec3(d.x, 0.02, d.z))) * 0.42, cloud * 0.8);
        vec3 cell = floor(d * 190.0); float h = kHash(cell);
        vec3 mid = (cell + 0.5) / 190.0;
        float star = step(0.9975, h) * smoothstep(0.0022, 0.0, length(d - normalize(mid)) - 0.0002) * (0.4 + 1.8 * kHash(cell + 7.0));
        gl_FragColor = vec4(c + star * vec3(0.8, 0.86, 1.0) * smoothstep(0.24, 0.8, uNight) * smoothstep(0.03, 0.3, d.y) * (1.0 - cloud), 1.0);
      }`,
  }));
  dome.renderOrder = -10;
  root.add(dome);

  // Where the land meets the water, read from the same function that shapes it.
  const N = 160, heights = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) heights[j * N + i] = ground((i / (N - 1) - 0.5) * 16, (j / (N - 1) - 0.5) * 16);
  const shore = new THREE.DataTexture(heights, N, N, THREE.RedFormat, THREE.FloatType);
  shore.magFilter = shore.minFilter = THREE.LinearFilter;
  shore.needsUpdate = true;
  const sea = new THREE.Mesh(new THREE.CircleGeometry(128, 96).rotateX(-Math.PI / 2));
  const uSweep = { value: new THREE.Vector4() };
  sea.material = new THREE.ShaderMaterial({
    uniforms: { ...ctx.uniforms, ...reflection(ctx, sea, { scale: 0.5 }), uNight, uLand, uShore: { value: shore }, uSweep },
    vertexShader: /* glsl */ `uniform mat4 uMatrix; varying vec4 vAt; varying vec3 vWorld;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; vAt = uMatrix * w; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMirror, uShore; uniform float uTime, uLand; uniform vec4 uSweep; varying vec4 vAt; varying vec3 vWorld;
      ${noiseGLSL} ${skyGLSL}
      float wave(vec2 p) { return kNoise(vec3(p * vec2(0.55, 0.9), uTime * 0.35)) * 0.55 + kNoise(vec3(p * 1.7 + 9.0, uTime * 0.6)) * 0.28 + kNoise(vec3(p * 4.6 - 3.0, uTime * 0.9)) * 0.11; }
      void main() {
        vec3 eye = cameraPosition - vWorld; float far = length(eye); vec3 v = eye / far;
        float calm = 1.0 / (1.0 + far * 0.028);
        vec2 p = vWorld.xz; const float e = 0.05;
        vec2 slope = vec2(wave(p + vec2(e, 0.0)) - wave(p - vec2(e, 0.0)), wave(p + vec2(0.0, e)) - wave(p - vec2(0.0, e))) / (2.0 * e) * 0.32 * calm;
        vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
        float facing = clamp(dot(n, v), 0.0, 1.0), share = 0.03 + 0.97 * pow(1.0 - facing, 5.0);
        vec3 r = reflect(-v, n); r.y = abs(r.y);
        vec4 seen = texture2D(uMirror, vAt.xy / vAt.w + n.xz * vec2(0.09, 0.16));
        vec3 c = vec3(0.008, 0.013, 0.021) * (1.2 - uNight) + min(seen.rgb, vec3(3.0)) * clamp(share * 1.25, 0.0, 1.0);
        // The beam's light on the water, brightest along its middle.
        vec2 out_ = p / max(length(p), 0.01); float along = max(abs(dot(out_, uSweep.xy)), 0.0);
        c += vec3(1.0, 0.72, 0.42) * uSweep.z * smoothstep(0.985, 1.0, along) * (0.25 + 1.6 * pow(max(0.0, slope.x * out_.x + slope.y * out_.y) * 3.0, 1.5)) * smoothstep(3.0, 9.0, length(p)) * exp(-length(p) * 0.045);
        float deep = texture2D(uShore, p / 16.0 + 0.5).r; float close = (abs(p.x) < 8.0 && abs(p.y) < 8.0) ? 1.0 : 0.0;
        float lap = 0.05 * sin(uTime * 1.3 + kNoise(vec3(p * 1.4, 1.0)) * 9.0);
        float foam = smoothstep(-0.34 + lap, -0.06, deep) * smoothstep(0.42, 0.66, kFbm(vec3(p * 3.4, uTime * 0.22))) * close * uLand;
        c = mix(c, skyAt(vec3(0.1, 0.35, 0.2)) * 1.9 + vec3(0.05, 0.053, 0.06) * (1.1 - uNight), foam * 0.8);
        float haze = 1.0 - exp(-pow(far / 72.0, 2.0));
        gl_FragColor = vec4(mix(c, skyAt(normalize(vec3(-eye.x, 0.004, -eye.z))), haze), 1.0);
      }`,
  });
  root.add(sea);

  const pour = (T: number, at: number, a: number, b: number, seconds = 1.35) => (T < at ? -1e3 : T > at + seconds + 0.9 ? 1e3 : mix(a, b, smooth(at + 0.12, at + seconds, T)) + (T > at + seconds ? (T - at - seconds) * 2.5 : 0));
  return {
    update(t) {
      const T = from + t, story = T >= STEP.land;
      const done = !story || T >= STEP.whole;
      uNight.value = !story ? 0.72 : T < STEP.light ? 0.12 + 0.16 * smooth(STEP.whole, STEP.light, T) : mix(0.28, 0.92, smooth(STEP.light, STEP.light + 1.4, T));
      const night = uNight.value;
      sun.intensity = 2.8 * (1 - 0.93 * night);
      key.intensity = 1.9 * (1 - 0.74 * night);
      scene.environmentIntensity = 0.75 * (1 - 0.68 * night);

      const S = STEP;
      const fronts: Record<keyof typeof steps, [number, number, number]> = { land: [S.land, -0.7, 2.1], tower: [S.tower, TOP - 0.6, TOP + 5.3], railing: [S.railing, 0, 1.05], lens: [S.lens, TOP + 5.2, TOP + 7.9], gulls: [S.gulls, -1, 0], path: [S.path, -0.8, 3.4] };
      for (const [name, s] of Object.entries(steps)) {
        const [at, a, b] = fronts[name as keyof typeof steps];
        s.own.uFront.value = done || name === 'gulls' ? 1e3 : pour(T, at, a, b, name === 'land' ? 1.5 : 1.3);
        s.own.uEdge.value = name === 'railing' ? 0.07 : name === 'land' ? 0.3 : name === 'path' ? 0.16 : 0.4;
      }
      for (const [name, own] of Object.entries(belongs)) {
        const thing = things[name]!, there = done || T >= fronts[own][0];
        thing.visible = there;
        const grown = done || T > fronts[own][0] + 0.9;
        thing.traverse((o) => { if ((o as THREE.Mesh).isMesh && !((o as THREE.Mesh).material as THREE.Material).transparent) o.castShadow = grown; });
      }
      uLand.value = done ? 1 : smooth(S.land + 0.5, S.land + 1.6, T);

      // The cut: hot from the moment the tower stands, then out they come, one by one, and burn away.
      plugs.visible = T >= S.tower + 0.2 && T < S.railing;
      const heat = T < S.windows ? smooth(S.tower + 1.1, S.tower + 1.9, T) : 1;
      cut.color.set('#ff5a10').multiplyScalar(0.2 + 0.72 * heat);
      plugs.children.forEach((plug, i) => {
        const p = settle(S.windows + 0.35 + i * 0.16, S.windows + 1.25 + i * 0.16, T), turn = i ? (WINDOWS[i - 1]!.turn * Math.PI) / 180 : 0;
        plug.position.set(Math.sin(turn) * p * 1.3, 0, Math.cos(turn) * p * 1.3);
        // A plug is there once the wall around it is.
        const top = TOP + (i ? WINDOWS[i - 1]!.y + 0.4 : 0.9);
        plug.visible = steps.tower.own.uFront.value > top && p < 0.995 && T < S.windows + 1.35 + i * 0.16;
      });

      // Gulls: three slow circles, wings beating now and then.
      steps.gulls.own.uFlap.value = 0.16 * Math.sin(T * 7.2) * (0.45 + 0.55 * Math.sin(T * 0.9 + 1));
      things.gulls!.rotation.y = (T - S.gulls - 1) * 0.16;
      things.gulls!.position.y = 0.12 * Math.sin(T * 1.7);
      if (things.boat) { things.boat.position.y = 0.025 * Math.sin(T * 1.5); things.boat.rotation.z = 0.03 * Math.sin(T * 1.1 + 1); }

      // The light. It is lit in one beat, and turns once in nine seconds.
      const on = !story ? 1 : smooth(S.light + 1.85, S.light + 2.0, T);
      const kick = story ? 1 + 1.6 * Math.exp(-3.5 * Math.max(0, T - S.light - 2)) : 1;
      const warm = !story ? 1 : T < S.light ? 0.35 : mix(0.35, 1, smooth(S.light + 0.4, S.light + 1.2, T));
      for (const m of windows) m.emissiveIntensity = 1.5 * warm;
      for (const m of lamps) m.emissiveIntensity = 0.5 + 26 * on;
      lamp.intensity = 13 * on * kick;
      turning.rotation.y = turnAt(T);
      for (const r of rays) { r.visible = on > 0; r.material.uniforms.uPower!.value = 1.15 * on * kick; }
      uSweep.value.set(Math.sin(turning.rotation.y), Math.cos(turning.rotation.y), 0.5 * on * kick, 0);
      // Looking into the beam.
      const view_ = view(T, vertical), facing = Math.abs(Math.cos(turning.rotation.y - Math.atan2(view_.position[0], view_.position[2])));
      (flare.material as THREE.MeshBasicMaterial).color.set('#ffdcae').multiplyScalar(on * (3 + 60 * facing ** 60));
    },
    camera: (t) => view(from + t, vertical),
    look: (t) => { const T = from + t; return { glow: T < 4 || T > STEP.light ? 0.13 : 0.07, exposure: (T < 4 ? 0.5 : T < STEP.light ? 0.62 : 0.55) + 3.4 * smooth(27.45, 28, T) ** 2 }; },
  };
});

/** The beam's angle: in the last scene it comes round to the camera exactly at the cut (28 s). */
const turnAt = (T: number) => (T < 4 ? 0.55 + T * 0.7 : FACE - (28 - T) * 0.7);
const FACE = 0.42;

function view(T: number, vertical: boolean): { position: [number, number, number]; target: [number, number, number]; fov: number; aperture: number } {
  const p = (a: number, b: number) => clamp((T - a) / (b - a));
  /** Looks at a point; `azimuth` 0 is from the south (+z), `aside` and `down` move the point right of and below the middle. */
  const orbit = (at: [number, number, number], azimuth: number, height: number, radius: number, fov: number, aside = 0, down = 0, aperture = 0.03) => {
    const a = (azimuth * Math.PI) / 180, target: [number, number, number] = [at[0] - Math.cos(a) * aside, at[1] + down, at[2] + Math.sin(a) * aside];
    return { target, position: [target[0] + Math.sin(a) * radius, target[1] + height, target[2] + Math.cos(a) * radius] as [number, number, number], fov, aperture };
  };
  const V = vertical, S = STEP;
  if (T < 4) return V ? orbit([0, 3.4, 0], mix(20, 30, p(0, 4)), -1.6, mix(24, 22, p(0, 4)), 34, 0, 1.9) : orbit([0, 3.9, 0], mix(20, 31, p(0, 4)), -2.2, mix(17.5, 16, p(0, 4)), 32, 3.0, 0);
  if (T < S.tower) return V ? orbit([0, 0.6, 0], mix(38, 26, p(4, 6)), 3.4, mix(21, 18.5, p(4, 6)), 36, 0, 2.6) : orbit([0, 0.7, 0], mix(38, 26, p(4, 6)), 2.6, mix(14.5, 12.5, p(4, 6)), 32, 1.6, 0.8);
  if (T < S.windows) return V ? orbit([0, mix(3, 4.3, p(6, 7.6)), 0], mix(-24, -10, p(6, 8)), mix(-0.6, -0.2, p(6, 8)), 18, 34, 0, 1.4) : orbit([0, mix(3.0, 4.4, p(6, 7.6)), 0], mix(-24, -8, p(6, 8)), mix(-0.6, 0, p(6, 8)), 12, 33, 2.4, 0);
  if (T < S.railing) return V ? orbit([0, 3.1, 0.6], mix(18, 34, p(8, 10)), 0.4, 10.4, 34, 0, 1.0) : orbit([0, 3.0, 0.6], mix(16, 34, p(8, 10)), 0.35, 6.6, 33, 1.25, 0);
  if (T < S.lens) return V ? orbit([0, 7.0, 0], mix(-30, 14, p(10, 12)), mix(1.7, 1.3, p(10, 12)), 7.8, 34, 0, 0.7) : orbit([0, 6.95, 0], mix(-30, 14, p(10, 12)), mix(1.6, 1.2, p(10, 12)), 5.2, 33, 1.05, 0.1);
  if (T < S.gulls) return V ? orbit([0, 7.55, 0], mix(52, 34, p(12, 14)), mix(0.35, 0.1, p(12, 14)), mix(5.2, 4.6, p(12, 14)), 34, 0, 0.45) : orbit([0, 7.55, 0], mix(52, 34, p(12, 14)), mix(0.3, 0.05, p(12, 14)), mix(3.6, 3.1, p(12, 14)), 33, 0.8, 0.02);
  if (T < S.path) return V ? orbit([1.75, 6.15, 2.0], mix(112, 92, p(14, 16)), 0.35, 5.2, 32, 0, 0.35, 0.05) : orbit([1.75, 6.25, 2.0], mix(122, 104, p(14, 16)), 0.3, 2.9, 32, 0.12, 0.2, 0.05);
  if (T < S.whole) return V ? orbit([0.4, 1.5, 1.0], mix(8, 22, p(16, 18)), 3.0, 14.5, 35, 0, 1.5) : orbit([0.4, 1.7, 1.0], mix(8, 22, p(16, 18)), 2.7, 9.6, 33, 1.5, 0.35);
  if (T < S.light) return V ? orbit([0.2, 3.2, 0], mix(8, 44, smooth(18, 22.4, T)), mix(1.6, 0.6, p(18, 22)), mix(26, 27.5, p(18, 22)), 34, 0, 3.4) : orbit([0.2, 3.8, 0], mix(6, 44, smooth(18, 22.4, T)), mix(1.8, 0.4, p(18, 22)), mix(16, 17.5, p(18, 22)), 32, 3.0, 0);
  const near = smooth(24.6, 28, T) ** 1.5, a = mix(40, (FACE * 180) / Math.PI, smooth(22, 28, T));
  return V ? orbit([0, mix(3.2, 7.5, near), 0], a, mix(-1.4, -0.4, near), mix(25, 6.5, near), 34, 0, mix(2.4, 0, near), mix(0.03, 0.006, near)) : orbit([0, mix(3.9, 7.5, near), 0], a, mix(-2.4, -0.3, near), mix(18, 4.6, near), 32, mix(3.0, 0, near), 0, mix(0.03, 0.006, near));
}

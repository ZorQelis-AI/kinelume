// "And a world appears": an island grows out of the sea, a day passes, and the lighthouse is lit.
import * as THREE from 'three';
import { beam, curve, defineWorld, evaluate, keys, noiseGLSL, particles, reflection } from 'kinelume/world';
import { shelf } from './parts';

interface Placement { at: [number, number, number]; turn: number; kind: number; size: number }
interface Places {
  trees: Placement[]; houses: Placement[]; rocks: Placement[];
  spots: { lighthouse: [number, number, number]; mill: [number, number, number]; pier: { at: [number, number, number]; turn: number } };
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** The sky for a sun direction: shared by the dome, the water and the haze. */
const skyGLSL = /* glsl */ `
uniform vec3 uSun; uniform float uNight;
vec3 skyAt(vec3 d) {
  float s = uSun.y, h = max(d.y, 0.0), mu = max(dot(d, uSun), 0.0);
  float day = smoothstep(-0.1, 0.42, s), dusk = exp(-pow((s - 0.03) / (s > 0.03 ? 0.17 : 0.085), 2.0));
  vec3 zenith = mix(vec3(0.004, 0.011, 0.034), vec3(0.055, 0.20, 0.58), day);
  zenith = mix(zenith, vec3(0.075, 0.085, 0.24), dusk * 0.7);
  vec3 horizon = mix(vec3(0.014, 0.045, 0.095), vec3(0.50, 0.69, 0.90), day);
  float toward = 0.5 + 0.5 * dot(normalize(d.xz + 1e-5), normalize(uSun.xz));
  horizon = mix(horizon, mix(vec3(0.30, 0.17, 0.33), vec3(1.5, 0.48, 0.13), toward * toward), dusk * 0.92);
  vec3 c = mix(horizon, zenith, 1.0 - exp(-h * mix(4.6, 5.2, dusk)));
  float up = smoothstep(-0.16, 0.0, s);
  c += vec3(1.0, 0.55, 0.22) * (pow(mu, 6.0) * 0.16 + pow(mu, 40.0) * 0.5) * up;
  c += vec3(1.0, 0.72, 0.42) * pow(mu, 900.0) * 14.0 * up;
  return c;
}`;

/** When ground at a distance from the headland rises, and how far it has risen. Same formula in the land's shader. */
const risen = (t: number, x: number, z: number) => {
  const d = Math.hypot(x + 2.7, z + 0.9);
  const p = clamp((t - 0.35 - d * 0.16) / 1.25);
  return p <= 0 ? 0 : 1 - Math.exp(-5.5 * p) * Math.cos(6.2 * p) * (1 - p);
};
const SUNK = -1.75;
const lift = (t: number, x: number, y: number, z: number) => SUNK + (y - SUNK) * risen(t, x, z);

/** A pop with one overshoot, like something put down with conviction. */
const pop = (p: number) => (p <= 0 ? 0 : p >= 1 ? 1 : 1 - Math.exp(-6 * p) * Math.cos(9 * p));

export default defineWorld(async (ctx) => {
  const { root } = ctx;
  const places = await ctx.json<Places>('models/island.json');
  const uSun = { value: new THREE.Vector3(0, 1, 0) };
  const uNight = { value: 0 };
  const skyUniforms = { uSun, uNight };

  const standard = (color: string, roughness = 0.85, more: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...more });
  const palette: Record<string, THREE.MeshStandardMaterial> = {
    plaster: standard('#f6efe4', 0.7), red_paint: standard('#c9321f', 0.5), stone: standard('#857a6c', 0.95), wood: standard('#6a4529'),
    dark_metal: standard('#1c2026', 0.45, { metalness: 0.6 }), sail: standard('#fff7ea', 0.9, { side: THREE.DoubleSide }), hull: standard('#1d4a74', 0.5),
    roof_a: standard('#c2542c', 0.75), roof_b: standard('#46607a', 0.7), roof_c: standard('#9c3d2b', 0.75),
    wall_a: standard('#f5e8d2'), wall_b: standard('#eac08d'), wall_c: standard('#cfdedd'), wall_d: standard('#eba78f'),
    window: standard('#18222c', 0.15, { emissive: '#ffb45e', emissiveIntensity: 0 }),
    lamp: standard('#fff6e0', 0.3, { emissive: '#ffd9a0', emissiveIntensity: 0 }),
    pine: standard('#2c5c38', 0.95), leaf: standard('#6b9440', 0.95), cypress: standard('#3a6d42', 0.95),
  };
  // Leaves move in the wind, more at the top.
  for (const name of ['pine', 'leaf', 'cypress']) {
    palette[name]!.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = ctx.uniforms.uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          { vec3 home = instanceMatrix[3].xyz; float gust = sin(uTime * 2.1 + home.x * 1.3 + home.z * 0.9) + 0.5 * sin(uTime * 4.7 + home.x * 4.0);
            transformed.xz += vec2(0.045, 0.02) * gust * transformed.y * transformed.y * 1.6; }`);
    };
  }
  const part = await shelf(ctx, 'models/island.glb', palette);
  /** Parts of this file are used the way three.js stands them: y up. */
  const stand = (name: string, swap?: Record<string, THREE.Material>) => {
    const p = part(name, swap);
    p.children[0]!.rotation.set(0, 0, 0);
    return p;
  };

  // ---- land ----
  const land = standard('#7fa04f', 0.95);
  land.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = ctx.uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; varying vec3 vLand; varying vec3 vUpright;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLand = position; vUpright = normal;
        { float d = length(position.xz + vec2(2.7, 0.9)); float p = clamp((uTime - 0.35 - d * 0.16) / 1.25, 0.0, 1.0);
          float g = p <= 0.0 ? 0.0 : 1.0 - exp(-5.5 * p) * cos(6.2 * p) * (1.0 - p);
          transformed.y = ${SUNK.toFixed(2)} + (position.y - (${SUNK.toFixed(2)})) * g; }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLand; varying vec3 vUpright; ${noiseGLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float n = kFbm(vLand * 1.6), m = kFbm(vLand * 7.0), f = kNoise(vLand * 42.0);
          float steep = 1.0 - normalize(vUpright).y;
          vec3 meadow = mix(vec3(0.16, 0.27, 0.065), vec3(0.42, 0.42, 0.11), smoothstep(0.35, 0.68, n));
          meadow = mix(meadow, vec3(0.09, 0.19, 0.06), smoothstep(0.5, 0.75, m) * 0.6) * (0.82 + 0.36 * f);
          float bend = vLand.y + 0.22 * kFbm(vLand * vec3(0.9, 0.3, 0.9)) + 0.03 * m;
          float strata = smoothstep(0.3, 0.7, kFbm(vec3(bend * 11.0, n * 0.6, 4.0))) * 0.7 + 0.3 * smoothstep(0.35, 0.65, kNoise(vec3(bend * 38.0, 2.0, n)));
          vec3 rock = mix(vec3(0.20, 0.155, 0.12), vec3(0.46, 0.37, 0.29), strata * 0.55 + m * 0.45) * (0.75 + 0.5 * f);
          vec3 sand = vec3(0.66, 0.52, 0.34) * (0.88 + 0.24 * f);
          vec3 c = mix(sand, meadow, smoothstep(0.13, 0.27, vLand.y + (m - 0.5) * 0.16));
          c = mix(c, rock, smoothstep(0.2, 0.42, steep + (m - 0.5) * 0.22) * smoothstep(0.0, 0.2, vLand.y + 0.12));
          // Wet below the tide line.
          c *= mix(0.42, 1.0, smoothstep(-0.02, 0.07, vLand.y));
          diffuseColor.rgb = c;
        }`);
  };
  const terrain = stand('terrain');
  terrain.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = land; });
  root.add(terrain);

  // ---- things that stand on it: one draw call per kind ----
  const dummy = new THREE.Object3D();
  function crowd(list: Placement[], model: string, when: (p: Placement) => number, tint = 0) {
    const source = stand(model);
    source.updateMatrixWorld(true);
    const meshes: THREE.InstancedMesh[] = [];
    source.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const copy = new THREE.InstancedMesh(mesh.geometry, mesh.material as THREE.Material, list.length);
      copy.castShadow = copy.receiveShadow = true;
      copy.frustumCulled = false;
      const rng = ctx.random(list.length);
      if (tint) list.forEach((_, i) => copy.setColorAt(i, new THREE.Color().setHSL(0.09 + rng() * 0.03, 0.25 * rng(), 1 - tint * rng())));
      meshes.push(copy);
      root.add(copy);
    });
    const start = list.map(when);
    let settled = false;
    return (t: number) => {
      if (settled && t > 7) return;
      settled = t > 7;
      list.forEach((p, i) => {
        dummy.position.set(p.at[0], lift(t, ...p.at), p.at[2]);
        dummy.rotation.set(0, p.turn, 0);
        dummy.scale.setScalar(Math.max(1e-4, p.size * pop((t - start[i]!) / 0.7)));
        dummy.updateMatrix();
        for (const mesh of meshes) mesh.setMatrixAt(i, dummy.matrix);
      });
      for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
    };
  }
  const from = (p: Placement) => Math.hypot(p.at[0] + 2.7, p.at[2] + 0.9);
  const crowds = [
    ...[0, 1, 2, 3].map((k) => crowd(places.trees.filter((p) => p.kind === k), `tree_${k}`, (p) => 1.35 + from(p) * 0.22 + (p.turn % 1) * 0.35, 0.45)),
    ...[0, 1, 2].map((k) => crowd(places.rocks.filter((p) => p.kind === k), `rock_${k}`, () => -1)),
  ];

  // ---- the village: every house has its own windows, so they can light up one by one ----
  const village = places.houses.map((p, i) => {
    const window = palette.window!.clone();
    const house = stand(`house_${p.kind}`, { window });
    root.add(house);
    return { house, p, start: 2.3 + (i / places.houses.length) * 1.7, window, lit: 7.9 + ((i * 7) % places.houses.length) * 0.07 };
  });
  const millWindow = palette.window!.clone();
  const mill = stand('mill', { window: millWindow });
  const sails = stand('mill_sails');
  sails.position.set(0, 0.93, 0.36);
  mill.add(sails);
  mill.rotation.y = 0.5;
  root.add(mill);

  // ---- the lighthouse lands storey by storey, one every eighth note ----
  const tower = new THREE.Group();
  tower.position.set(...places.spots.lighthouse);
  tower.rotation.y = 0.35;
  root.add(tower);
  const storeys = Array.from({ length: 9 }, (_, i) => {
    const piece = stand(`lh_${i}`);
    if (i === 7) piece.add(stand('lh_lamp'));
    tower.add(piece);
    return { piece, lands: 2.0 + i * 0.25 };
  });
  const lampAt = new THREE.Vector3(...places.spots.lighthouse).add(new THREE.Vector3(0, 3.1, 0));
  const lamp = new THREE.PointLight('#ffce8c', 0, 14, 2);
  lamp.position.copy(lampAt);
  root.add(lamp);
  const rays = [0, 1].map(() => {
    const ray = beam(ctx, { length: 46, from: 0.075, to: 2.0, color: '#ffd7a0', intensity: 0, dust: 0.45, grain: 2.2, steps: 28 });
    ray.position.copy(lampAt);
    root.add(ray);
    return ray;
  });

  // ---- harbour ----
  const pier = stand('pier');
  root.add(pier);
  const boat = stand('sailboat');
  root.add(boat);
  const rowboats = [0, 1].map((i) => {
    const b = stand('rowboat');
    root.add(b);
    return { b, x: 3.25 + i * 0.35, z: 1.95 + i * 0.75, turn: 0.4 + i * 1.9 };
  });
  const sailing = { x: curve([0, 9.4], [4, 6.1], [8, 3.4], [13, 0]), z: curve([0, 3.0], [4, 4.4], [8, 5.2], [13, 5.6]) };

  // ---- gulls ----
  const gulls = Array.from({ length: 9 }, (_, i) => {
    const bird = new THREE.Group().add(stand('gull_body'));
    const wings = [stand('gull_left'), stand('gull_right')];
    bird.add(...wings);
    bird.scale.setScalar(0.85);
    root.add(bird);
    return { bird, wings, i };
  });

  // ---- sea ----
  const uBoat = { value: new THREE.Vector4() };
  const sea = new THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2));
  ctx.needsDepth();
  sea.material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...ctx.uniforms, ...skyUniforms, ...reflection(ctx, sea, { scale: 0.5 }), uBoat },
    vertexShader: /* glsl */ `
      uniform mat4 uMatrix; varying vec3 vWorld; varying vec4 vAt; varying float vDepth;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; vAt = uMatrix * w; vec4 mv = viewMatrix * w; vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uDepth, uMirror; uniform vec2 uResolution; uniform float uTime; uniform vec4 uBoat;
      varying vec3 vWorld; varying vec4 vAt; varying float vDepth;
      ${noiseGLSL}
      ${skyGLSL}
      float wave(vec2 p, float t) {
        float h = 0.0, a = 1.0;
        mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 5; i++) { h += a * (1.0 - abs(2.0 * kNoise(vec3(p + t * vec2(0.5, 0.35), t * 0.35)) - 1.0)); p = turn * p * 1.9; t *= 1.25; a *= 0.48; }
        return h;
      }
      void main() {
        vec3 eye = cameraPosition - vWorld; float far = length(eye); eye /= far;
        vec2 p = vWorld.xz * 1.7;
        float e = 0.02 + far * 0.0012;
        float h = wave(p, uTime), hx = wave(p + vec2(e, 0.0), uTime), hz = wave(p + vec2(0.0, e), uTime);
        float calm = 1.0 / (1.0 + far * 0.028);
        vec3 n = normalize(vec3(-(hx - h) / e * 0.085 * calm, 1.0, -(hz - h) / e * 0.085 * calm));
        float below = texture2D(uDepth, gl_FragCoord.xy / uResolution).r;
        // Water between the surface and the ground, along the view and straight down.
        float through = max(0.0, (below - vDepth) / vDepth * far);
        float deep = through * max(eye.y, 0.08);
        float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(eye, n), 0.0), 5.0);
        vec3 r = reflect(-eye, n); r.y = abs(r.y);
        vec4 m = texture2D(uMirror, vAt.xy / vAt.w + n.xz * vec2(0.35, 0.5) * calm);
        vec3 seen = mix(skyAt(r), m.rgb, 0.92);
        float glitter = pow(max(dot(r, uSun), 0.0), 420.0) * 60.0 * smoothstep(-0.03, 0.06, uSun.y);
        vec3 sunlight = mix(vec3(1.0, 0.42, 0.14), vec3(1.0, 0.82, 0.6), smoothstep(0.02, 0.4, uSun.y));
        seen += sunlight * glitter;
        float light = smoothstep(-0.12, 0.45, uSun.y);
        vec3 body = mix(vec3(0.0015, 0.006, 0.013), mix(vec3(0.004, 0.05, 0.085), vec3(0.03, 0.26, 0.26), exp(-through * 0.9)), light);
        // Foam: where it is shallow, on rings sent out by the rising land, and behind the boat.
        float froth = kFbm(vec3(vWorld.xz * 5.0, uTime * 0.25));
        float lines = 0.5 + 0.5 * sin(deep * 34.0 - uTime * 2.4 + froth * 5.0);
        float foam = smoothstep(0.17, 0.0, deep) * smoothstep(0.35, 0.75, froth + lines * 0.28) + smoothstep(0.035, 0.0, deep) * 0.8;
        float away = length(vWorld.xz + vec2(2.0, 0.4));
        for (float i = 0.0; i < 3.0; i++) {
          float since = uTime - 0.5 - i * 0.55;
          float ring = away - (1.0 + since * 5.2);
          foam += exp(-ring * ring * 5.0) * smoothstep(0.42, 0.66, froth) * smoothstep(17.0, 4.0, away) * step(0.0, since) * 0.9;
        }
        vec2 q = vWorld.xz - uBoat.xy; vec2 d = vec2(cos(uBoat.z), sin(uBoat.z));
        float behind = -dot(q, d), aside = abs(dot(q, vec2(-d.y, d.x)));
        float arm = exp(-pow((aside - 0.05 - behind * 0.2) / (0.035 + abs(behind) * 0.02), 2.0)) * exp(-behind * 0.5);
        foam += step(0.0, behind) * (arm + exp(-pow(aside / (0.07 + abs(behind) * 0.02), 2.0)) * exp(-behind * 0.8)) * smoothstep(0.3, 0.6, froth);
        foam = clamp(foam, 0.0, 1.0);
        float clear = exp(-through * 1.7);
        vec3 c = body * (1.0 - clear) * (1.0 - fresnel) + seen * fresnel;
        c = mix(c, sunlight * 0.75 * smoothstep(-0.02, 0.25, uSun.y) + skyAt(vec3(0.0, 1.0, 0.0)) * 0.9 + 0.004, foam * 0.9);
        float a = 1.0 - clear * (1.0 - fresnel) * (1.0 - foam);
        float haze = 1.0 - exp(-far * 0.0085);
        haze *= haze;
        c = mix(c, skyAt(normalize(vec3(-eye.x, 0.015, -eye.z))), haze);
        gl_FragColor = vec4(c, max(a, haze));
      }`,
  });
  root.add(sea);

  // ---- sky ----
  const dome = new THREE.Mesh(new THREE.SphereGeometry(180, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { ...ctx.uniforms, ...skyUniforms },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec3 vDir; ${noiseGLSL} ${skyGLSL}
      void main() {
        vec3 d = normalize(vDir);
        vec3 c = skyAt(d);
        float s = uSun.y;
        if (d.y > 0.0) {
          vec2 p = d.xz / (d.y + 0.12);
          float n = kFbm(vec3(p * vec2(0.7, 1.5) + vec2(uTime * 0.035, uTime * 0.01), uTime * 0.02));
          float cover = smoothstep(0.5, 0.78, n) * smoothstep(0.02, 0.22, d.y);
          float mu = max(dot(d, uSun), 0.0);
          vec3 lit = mix(vec3(1.3, 0.42, 0.22), vec3(1.0, 0.9, 0.78), smoothstep(0.05, 0.4, s)) * (0.55 + 0.9 * pow(mu, 3.0)) * smoothstep(-0.14, 0.08, s) + vec3(0.006, 0.01, 0.02);
          c = mix(c, lit, cover * 0.62);
          vec3 cell = floor(d * 190.0); vec3 f = fract(d * 190.0) - 0.5; vec3 k = kHash3(cell);
          float star = smoothstep(0.16, 0.0, length(f - (k - 0.5) * 0.6)) * step(0.966, k.x) * (0.4 + 3.0 * k.y * k.y * k.y);
          c += vec3(0.8 + 0.4 * k.z, 0.9, 1.15 - 0.3 * k.z) * star * uNight * smoothstep(0.03, 0.2, d.y) * (1.0 - cover) * 5.0;
        }
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  root.add(dome);

  const sun = new THREE.DirectionalLight('#ffffff', 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 7, bottom: -5, near: 1, far: 60 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.015;
  ctx.soften(sun, 0.45);
  const fill = new THREE.HemisphereLight('#9fc0ff', '#6b5a3c', 1);
  root.add(sun, sun.target, fill);

  // ---- clouds around the island, and smoke from the chimneys ----
  const uCloud = { value: new THREE.Vector3(1, 1, 1) };
  // What the sky itself gives a cloud: without it they turn to smoke as soon as the sun is behind them.
  const uLightFill = { value: new THREE.Vector3() };
  const clouds = particles(ctx, {
    count: 420, seed: 21, shape: 'smoke', soft: 0.6, uniforms: { uCloud, uLightFill, uLightFrom: uSun },
    motion: /* glsl */ `
      uniform vec3 uCloud;
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        float k = floor(a.x * 13.0); vec3 h = kHash3(vec3(k, 3.0, 7.0));
        float way = k * 0.483 + 0.6; float far = 10.0 + 16.0 * h.x;
        vec3 home = vec3(sin(way) * far, 3.6 + 3.4 * h.y, -cos(way) * far);
        vec3 o = (b.xyz - 0.5) * vec3(4.6, 1.1, 2.0) * (0.6 + h.z);
        p = home + o + vec3(t * 0.11, 0.0, 0.0);
        size = (0.7 + 1.1 * a.y) * (0.75 + 0.6 * h.z) * (1.0 - 0.5 * abs(o.x) / 3.6);
        angle = a.z * 6.28 + t * 0.02; color = vec4(uCloud, 0.5 * smoothstep(0.6, 2.4, t));
      }`,
  });
  const uChimney = { value: village.filter((_, i) => i % 4 === 1).slice(0, 6).map(({ p }) => new THREE.Vector3(p.at[0], p.at[1] + 0.62 * p.size, p.at[2])) };
  const smoke = particles(ctx, {
    count: 240, seed: 5, shape: 'smoke', uniforms: { uChimney, uCloud, uLightFill, uLightFrom: uSun },
    motion: /* glsl */ `
      uniform vec3 uChimney[6]; uniform vec3 uCloud;
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        float life = 3.4, age = mod(t + a.x * life, life), k = age / life;
        p = uChimney[int(a.y * 5.999)] + vec3(0.32 * k + 0.1 * k * k, 0.85 * k, 0.1 * k) + (kCurl(vec3(a.yz * 3.0, t * 0.35 - k)) * 0.16) * k;
        size = 0.03 + 0.17 * k; angle = a.z * 6.28 + k; color = vec4(uCloud * 0.85, 0.3 * smoothstep(0.0, 0.1, k) * pow(1.0 - k, 1.5) * step(4.6, t - age));
      }`,
  });
  root.add(clouds, smoke);

  // ---- the day: the sun's height and bearing (degrees), and the camera's path ----
  const height = curve([0, 40], [3, 36], [5.6, 25], [7.3, 6], [8.3, -1], [9.4, -13], [13, -19]);
  const bearing = curve([0, 62], [3, 46], [5.4, 10], [7, -50], [8.3, -62], [13, -80]);
  const path = {
    x: curve([-0.2, 2.5], [2.2, 4.6], [5, 5.2], [8, 2.6], [10.4, 0.2], [12.4, -1.2]),
    y: curve([-0.2, 1.0], [2.2, 2.3], [5, 3.6], [8, 2.7], [10.4, 3.6], [12.4, 5.0]),
    z: curve([-0.2, 11.5], [2.2, 14.6], [5, 14.4], [8, 13.4], [10.4, 10.2], [12.4, 8.8]),
    tx: curve([-0.2, -1.2], [2.2, 0.2], [5, 0.1], [8, -0.8], [10.4, -2.3], [12.4, -3.2]),
    ty: curve([-0.2, 1.0], [2.2, 1.9], [5, 1.7], [8, 2.4], [10.4, 4.0], [12.4, 8.2]),
  };
  const exposure = keys([0, 5], [0.9, 0.28, 'outCubic'], [6, 0.2], [8.8, 0.55, 'inOutCubic'], [13, 0.9]);
  const evening = new THREE.Color(0.85, 0.5, 0.62);
  const embers = new THREE.Vector3(1.15, 0.5, 0.36);
  const bright = new THREE.Vector3(0.34, 0.38, 0.45);
  const rosy = new THREE.Vector3(0.62, 0.3, 0.27);

  return {
    update(t) {
      const up = (evaluate(height, t, 0) * Math.PI) / 180;
      const around = (evaluate(bearing, t, 0) * Math.PI) / 180;
      uSun.value.set(-Math.cos(up) * Math.cos(around), Math.sin(up), Math.cos(up) * Math.sin(around)).normalize();
      const s = uSun.value.y;
      const day = smooth(-0.04, 0.4, s);
      const dusk = Math.exp(-(((s - 0.04) / (s > 0.04 ? 0.16 : 0.09)) ** 2));
      uNight.value = smooth(0.02, -0.16, s);
      sun.position.copy(uSun.value).multiplyScalar(25);
      sun.intensity = 7.6 * smooth(-0.05, 0.22, s) + 0.35 * uNight.value;
      sun.color.setRGB(1, 0.5 + 0.36 * day, 0.2 + 0.5 * day);
      if (uNight.value > 0.5) {
        sun.position.set(-9, 16, 8);
        sun.color.set('#7f9cff');
      }
      fill.intensity = 0.16 + 1.5 * day + 0.45 * dusk;
      fill.color.setRGB(0.55 - 0.1 * uNight.value, 0.68, 1.0).lerp(evening, dusk * 0.6);
      fill.groundColor.setRGB(0.42, 0.33, 0.2).multiplyScalar(0.25 + 0.75 * day);
      uCloud.value.set(0.95, 0.9, 0.86).lerp(embers, dusk * 0.85).multiplyScalar(0.06 + 2.3 * Math.max(day, dusk * 0.7));
      uLightFill.value.set(0.012, 0.03, 0.07).lerp(bright, day).lerp(rosy, dusk * 0.9).divide(uCloud.value);

      for (const place of crowds) place(t);
      for (const { house, p, start, window, lit } of village) {
        house.position.set(p.at[0], lift(t, ...p.at) + 0.5 * (1 - smooth(0, 0.25, t - start)), p.at[2]);
        house.rotation.y = p.turn;
        house.scale.setScalar(Math.max(1e-4, p.size * pop((t - start) / 0.65)));
        window.emissiveIntensity = 5 * smooth(0, 0.18, t - lit) * (0.92 + 0.08 * Math.sin(t * 9 + lit * 50));
      }
      mill.position.set(places.spots.mill[0], lift(t, ...places.spots.mill), places.spots.mill[2]);
      mill.scale.setScalar(Math.max(1e-4, 1.25 * pop((t - 3.1) / 0.8)));
      sails.rotation.z = -1.5 * Math.max(0, t - 3.1);
      millWindow.emissiveIntensity = 5 * smooth(8.3, 8.5, t);

      for (const { piece, lands } of storeys) {
        // Falls for half a second, lands on the beat, and settles with a small squash.
        const fall = clamp((lands - t) / 0.5);
        const after = Math.max(0, t - lands);
        piece.visible = t > lands - 0.5;
        piece.position.y = 4.2 * fall * fall;
        piece.rotation.y = 1.4 * fall;
        const squash = 0.16 * Math.exp(-after * 11) * Math.sin(after * 30);
        piece.scale.set(1 + squash * 0.5, 1 - squash * 0.4, 1 + squash * 0.5);
      }
      const lit = smooth(8.95, 9.15, t);
      palette.lamp!.emissiveIntensity = 34 * lit;
      lamp.intensity = 26 * lit;
      rays.forEach((ray, i) => {
        const a = 2.5 - (t - 9) * 1.25 + i * Math.PI;
        ray.lookAt(lampAt.x + Math.cos(a) * 10, lampAt.y - 0.25, lampAt.z + Math.sin(a) * 10);
        ray.material.uniforms.uPower!.value = 1.9 * lit;
        ray.visible = lit > 0;
      });

      pier.position.set(places.spots.pier.at[0], -0.6 + 0.6 * smooth(2.6, 3.6, t), places.spots.pier.at[2]);
      pier.rotation.y = places.spots.pier.turn;
      const bx = evaluate(sailing.x, t, 0);
      const bz = evaluate(sailing.z, t, 0);
      const heading = Math.atan2(evaluate(sailing.z, t + 0.1, 0) - bz, evaluate(sailing.x, t + 0.1, 0) - bx);
      boat.position.set(bx, 0.025 * Math.sin(t * 1.9), bz);
      boat.rotation.set(0.1 + 0.05 * Math.sin(t * 1.3), -heading, 0.035 * Math.sin(t * 1.9 + 1), 'YXZ');
      uBoat.value.set(bx, bz, heading, 1);
      for (const { b, x, z, turn } of rowboats) {
        b.position.set(x, -0.015 + 0.012 * Math.sin(t * 2.3 + x * 9), z);
        b.rotation.set(0.05 * Math.sin(t * 2 + z), turn, 0.04 * Math.sin(t * 1.7 + x));
        b.scale.setScalar(Math.max(1e-4, pop((t - 3.5) / 0.6)));
      }
      for (const { bird, wings, i } of gulls) {
        const a = t * (0.42 + 0.02 * i) + i * 0.62;
        const r = 2.6 + 0.5 * Math.sin(i * 2.4);
        bird.position.set(-1.2 + Math.cos(a) * r * 1.35, 4.5 + 0.35 * Math.sin(i * 1.7 + t * 0.8), 1.2 + Math.sin(a) * r);
        bird.rotation.set(0.35, -a - Math.PI / 2, 0, 'YXZ');
        const flap = Math.sin(t * 11 + i * 1.9) * 0.55 * (0.35 + 0.65 * smooth(-0.2, 0.4, Math.sin(t * 1.1 + i * 2)));
        wings[0]!.rotation.x = -flap - 0.12;
        wings[1]!.rotation.x = flap + 0.12;
      }
    },
    camera(t) {
      const position: [number, number, number] = [evaluate(path.x, t, 0), evaluate(path.y, t, 0), evaluate(path.z, t, 0)];
      const target: [number, number, number] = [evaluate(path.tx, t, 0), evaluate(path.ty, t, 0), 0];
      return { position, target, fov: 34, aperture: 0.045 - 0.041 * smooth(7, 8.8, t), focus: Math.hypot(position[0] + 1.2, position[2] + 0.2) };
    },
    look: (t) => ({
      exposure: evaluate(exposure, t, 0),
      glow: 0.06 + 0.1 * clamp((t - 8) / 1.5),
      flare: 0,
      streak: 0.12 * smooth(8.9, 9.3, t),
    }),
  };
});

// The ash fields, under a sun that has given up: jars as large as houses, half sunk, and one banner still on its pole.
// `far`: how small he is. `near`: how hard it blows.
import * as THREE from 'three';
import { finish, form, noise, path, random, standardMaterial, type Vec3 } from 'kinelume/kiln';
import { cloth, defineWorld, noiseGLSL, particles, smoke, studio, type View } from 'kinelume/world';
import { stride } from 'kinelume/kiln';
import { actor, breath, clamp, mix, plus, ramp, ramp3, smooth } from '../look/actor';
import { haze } from '../look/land';
import { jar } from '../models/things';

/** Dunes: long backs towards the wind, steep fronts away from it. He walks along a crest, on z = 0. */
const dune = (x: number, z: number) => {
  const w = z * 0.075 + 1.4 * noise(x * 0.022, 3, z * 0.022) + 0.35 * noise(x * 0.07, 9, z * 0.07), k = w - Math.floor(w), back = k < 0.72 ? smooth(0, 0.72, k) : 1 - smooth(0.72, 1, k);
  // Lower on our side, or they would stand in the way.
  return (back * 3.1 + 1.6 * noise(x * 0.016, 5, z * 0.016)) * mix(1, 0.32, smooth(1.5, 7, z));
};
const crest = (x: number) => 0.55 * noise(x * 0.09, 1.5);
export const ground = (x: number, z: number) => { const d = Math.abs(z - crest(x)); return mix(1.6 + 0.35 * noise(x * 0.06, 7) - d * 0.34, dune(x, z), smooth(0.6, 6.5, d)); };

const SPEED = 0.62, STEP = 0.31;
export default defineWorld<{ shot: 'far' | 'near' }>(async (ctx, { shot }) => {
  const { root, scene } = ctx, far = shot === 'far', SUN: Vec3 = far ? [0.2, 0.2, -1] : [-0.72, 0.24, -1];
  scene.background = new THREE.Color('#1a120e');
  await ctx.environment(studio([
    { size: [16, 9], intensity: 0.85, position: [4, 4, -14], color: '#ffb27a' }, { size: [30, 30], intensity: 0.42, position: [0, 20, 0], color: '#a58d86' },
  ], { ambient: '#15100e', floor: '#2a211d' }), { intensity: 1 });
  haze(ctx, '#6e4936', far ? 0.0135 : 0.017);

  const sand = standardMaterial(finish.surface('sand', { color: '#7b6c63', second: '#4f443f', scale: 0.22, bump: 0.3, amount: 0.5 })) as THREE.MeshStandardMaterial, before = sand.onBeforeCompile.bind(sand);
  // Ripples that the wind has drawn, finer than any mesh.
  sand.onBeforeCompile = (shader, r) => {
    before(shader, r);
    shader.fragmentShader = shader.fragmentShader.replace('roughnessFactor = kRough;', `roughnessFactor = kRough;
      { float bend = sFbm(vSurfaceAt * 0.55) * 7.0 + sNoise(vSurfaceAt * 2.3) * 1.3, w = vSurfaceAt.z * 15.0 + vSurfaceAt.x * 3.0 + bend * 2.4, far_ = smoothstep(0.9, 0.25, fwidth(w));
        kHeight += (0.5 + 0.5 * sin(w + 0.7 * sin(w))) * 0.75 * far_ * smoothstep(0.35, 0.6, sFbm(vSurfaceAt * 0.23 + 3.0)); }`);
  };
  sand.customProgramCacheKey = () => 'twice-fired-ash';
  const land = new THREE.Group(), near = form.grid(34, 26, { cells: far ? 240 : 420, height: (x, z) => ground(x + (far ? 0 : 2), z) }).move(far ? 0 : 2, 0, 0);
  const wide = form.grid(1, 1, { cells: 260 }).warp((p) => { const x = Math.sign(p.x) * Math.abs(p.x * 2) ** 1.6 * 170, z = Math.sign(p.z) * Math.abs(p.z * 2) ** 1.6 * 170 - 30, inside = smooth(16, 11, Math.abs(x)) * smooth(12.5, 9, Math.abs(z)); p.set(x, ground(x, z) - 1.2 * inside, z); });
  for (const f of [near, wide]) { const m = new THREE.Mesh(f.geometry.clone(), sand); m.geometry.computeVertexNormals(); m.castShadow = m.receiveShadow = true; land.add(m); }
  root.add(land);

  // ---- the jars ----
  const shard = standardMaterial(finish.surface('terracotta', { color: '#8a5741', second: '#4f382e', scale: 1.5, edges: [0.4, 0.12], cover: { color: '#7b6c63', amount: 0.42, rough: 0.95 } }));
  const bite = (r: number, seed: number) => form.blob(r, { detail: 4 }).displace({ amount: r * 0.55, scale: r * 0.45, seed, octaves: 4 });
  const jars: [kind: 'tall' | 'round' | 'bowl', size: number, at: Vec3, turn: Vec3, sink: number, bites: [Vec3, number][]][] = far ? [
    ['tall', 17, [-19, 0, -25], [14, 30, 17], 4.6, [[[3.5, 14, 2.5], 4.4], [[-3, 8, 4], 2.0]]], ['round', 11, [15, 0, -21], [-24, 10, -31], 3.6, [[[-3, 9, 3], 4.0]]], ['tall', 24, [38, 0, -58], [8, 80, -13], 6, [[[2, 20, 5], 6.5]]], ['bowl', 3.4, [7.9, 0, 6.0], [52, 0, 24], 1.5, [[[1.6, 3, 1], 1.5]]], ['round', 19, [-46, 0, -78], [20, 0, 20], 7, [[[4, 16, 6], 6]]],
  ] : [
    ['round', 10, [-3.5, 0, -17], [-18, 40, 24], 3.2, [[[3, 8, 3], 3.6], [[-2, 5, 4], 1.5]]], ['tall', 15, [12.5, 0, -22], [10, 10, -17], 4.6, [[[-2, 13, 3], 4.2]]],
  ];
  jars.forEach(([kind, size, at, turn, sink, bites], i) => {
    const whole = jar(kind, size, { wall: 0.062, segments: 128 }), m = new THREE.Mesh(whole.subtract(...bites.map(([p, r], k) => bite(r, i * 5 + k).move(...p))).geometry, shard);
    m.position.set(at[0], ground(at[0], at[2]) - sink, at[2]); m.rotation.set(...(turn.map((d) => (d * Math.PI) / 180) as Vec3)); m.castShadow = m.receiveShadow = true;
    root.add(m);
  });
  // Shards that lie about, some of them at his feet.
  const rng = random(17), bits = form.blob(0.5, { detail: 3 }).intersect(form.sphere(3.2, { segments: 96 }).subtract(form.sphere(3.05, { segments: 96 })).move(0, -3.1, 0)), bitMesh = new THREE.InstancedMesh(bits.geometry, standardMaterial(finish.surface('terracotta', { color: '#8a5741', second: '#4f382e', scale: 0.3 })), 60), o = new THREE.Object3D();
  for (let i = 0; i < 60; i++) { const x = (rng() - 0.5) * 26, z = (rng() - 0.5) * 16, s = 0.16 + rng() ** 3 * 1.3; o.position.set(x, ground(x, z) - 0.02 * s, z + (Math.abs(z) < 0.7 ? 1.2 : 0)); o.position.y = ground(o.position.x, o.position.z); o.rotation.set((rng() - 0.5) * 1.3, rng() * 6, (rng() - 0.5) * 1.3); o.scale.setScalar(s); o.updateMatrix(); bitMesh.setMatrixAt(i, o.matrix); }
  bitMesh.castShadow = bitMesh.receiveShadow = true; bitMesh.frustumCulled = false;
  root.add(bitMesh);

  // ---- the banner ----
  const px = far ? 3.4 : 1.2, pz = far ? -1.5 : -1.5, py = ground(px, pz), tall = far ? 5.0 : 1.95, long = far ? 4.6 : 3.0, high = far ? 1.25 : 0.85;
  const wood = standardMaterial(finish.surface('driftwood', { scale: 0.04 })), pole = new THREE.Mesh(form.tube(path.through([[0, -0.6, 0], [0.05, tall * 0.4, 0.02], [-0.03, tall * 0.75, -0.02], [0.06, tall + 0.2, 0.0]]).points, [0.07, 0.06, 0.05, 0.035], { sides: 12 }).geometry, wood);
  pole.position.set(px, py, pz); pole.castShadow = true;
  const flag = cloth({
    width: long, height: high, cells: [44, 14], start: (u, v) => [u * long, tall - 0.05 - v * high, 0.12 * Math.sin(u * 7)], pin: (u) => u === 0, stiff: 0.05, gravity: 5.5, settle: 2, seconds: 7,
    wind: (at, t) => [7.4 + 2.6 * Math.sin(t * 1.9 + at.x * 0.7), 0.9 * Math.sin(t * 3.1 + at.x * 1.6), 2.6 * Math.sin(t * 4.3 - at.x * 2.1) + 1.2 * Math.sin(t * 7.9 + at.y * 3)],
  });
  const weave = new THREE.MeshPhysicalMaterial({ color: '#7c2a1e', roughness: 0.9, side: THREE.DoubleSide, sheen: 0.4, sheenColor: new THREE.Color('#d08a66'), alphaTest: 0.5 });
  weave.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vCloth;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCloth = uv;');
    // Frayed at the far end, holed in the middle, and thin enough for the sun to come through.
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vCloth; ${noiseGLSL}`)
      .replace('#include <alphatest_fragment>', `float tear = kFbm(vec3(vCloth * vec2(9.0, 3.0), 2.0)), strand = kNoise(vec3(vCloth.x * 3.0, vCloth.y * 60.0, 1.0));
        if (vCloth.x + (tear - 0.5) * 0.35 + strand * 0.12 > 0.98 || kNoise(vec3(vCloth * vec2(13.0, 4.0), 7.0)) + vCloth.x * 0.16 > 0.86) discard;
        diffuseColor.rgb *= 0.65 + 0.7 * kFbm(vec3(vCloth * vec2(5.0, 2.0), 5.0)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.40, 0.22), smoothstep(0.012, 0.006, abs(abs(vCloth.y - 0.5) - 0.32)));`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.55, 0.3) * 0.55;');
  };
  const banner = new THREE.Mesh(flag.geometry, weave);
  banner.position.set(px, py, pz); banner.frustumCulled = false; banner.castShadow = true;
  root.add(pole, banner);

  // ---- light and air ----
  const sun = new THREE.DirectionalLight('#ff9a5c', far ? 3.4 : 3.0);
  sun.position.set(SUN[0] * 60, SUN[1] * 60 + 3, SUN[2] * 60); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
  const w = far ? 34 : 13; Object.assign(sun.shadow.camera, { left: -w, right: w, top: w * 0.7, bottom: -w * 0.5, near: 1, far: 140 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = far ? 0.05 : 0.02;
  ctx.soften(sun, far ? 0.9 : 0.6);
  root.add(sun, sun.target);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(700, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { ...ctx.uniforms, uSun: { value: new THREE.Vector3(...SUN).normalize() } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; uniform vec3 uSun; varying vec3 vDir; ${noiseGLSL}
      void main() { vec3 d = normalize(vDir); float h = max(d.y, 0.0), m = dot(d, uSun), veil = kFbm(vec3(d.x * 3.0 - uTime * 0.05, d.y * 9.0, d.z * 3.0));
        vec3 c = mix(vec3(0.155, 0.070, 0.037), vec3(0.022, 0.018, 0.021), 1.0 - exp(-h * 4.2)); c *= 0.6 + 0.8 * veil;
        c += vec3(0.75, 0.26, 0.085) * pow(max(m, 0.0), 26.0) * (0.55 + 0.7 * veil) + vec3(0.20, 0.07, 0.025) * pow(max(m, 0.0), 5.0);
        c += vec3(5.2, 2.3, 0.95) * smoothstep(0.99885, 0.99905, m) * (0.55 + 0.6 * smoothstep(0.35, 0.65, veil)); gl_FragColor = vec4(c, 1.0); }`,
  }));
  dome.renderOrder = -10; root.add(dome);
  root.add(smoke(ctx, { size: far ? [130, 7, 90] : [30, 4.4, 26], at: far ? [0, 0.2, -30] : [2, 0.2, -6], shape: 'ground', color: '#c9b7a8', light: SUN, glow: '#d98a55', ambient: '#3a2a24', density: far ? 0.30 : 0.16, scale: far ? 9 : 3.4, rise: 0, drift: [far ? 7.5 : 6.5, 0.2, 1.2], steps: 18 }));
  root.add(particles(ctx, {
    count: far ? 1500 : 4200, seed: 9, shape: 'glow', blend: 'add', soft: 0.05, uniforms: { uBox: { value: new THREE.Vector3(...(far ? [30, 6, 16] : [9, 3, 7]) as Vec3) }, uMid: { value: new THREE.Vector3(...(far ? [0, 3.5, 5] : [2, 2.6, 0.5]) as Vec3) } },
    motion: `uniform vec3 uBox, uMid;
    void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
      p = a.xyz * uBox; p += vec3(6.8, 0.15, 1.1) * (0.6 + 0.8 * a.w) * t + kCurl(p * 0.5 + t * 0.35) * 0.35; p = uMid + mod(p, uBox) - uBox * 0.5;
      size = (0.0035 + 0.006 * b.x * b.x) * ${far ? '3.0' : '1.0'}; color = vec4(vec3(0.95, 0.5, 0.26) * (0.25 + b.y), 0.5); angle = 0.0; }`,
  }));

  const him = await actor(ctx, { shadow: 512 });
  // Where he has been.
  const START = far ? -3.4 : -0.6, prints = new THREE.InstancedMesh(new THREE.CircleGeometry(0.075, 20).rotateX(-Math.PI / 2).scale(1.45, 1, 0.78), new THREE.MeshBasicMaterial({ color: '#1c1512', transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), 90), up = new THREE.Vector3();
  for (let i = 0; i < 90; i++) {
    const s = (i - 60) * STEP, x = START + s, side = i % 2 ? 1 : -1, z = crest(x) + side * 0.095; o.position.set(x, ground(x, z) + 0.006, z); up.set(ground(x - 0.05, z) - ground(x + 0.05, z), 0.1, ground(x, z - 0.05) - ground(x, z + 0.05)).normalize();
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up); o.scale.setScalar(1); o.updateMatrix(); prints.setMatrixAt(i, o.matrix);
  }
  prints.frustumCulled = false; root.add(prints);

  return {
    update(t) {
      const gone = SPEED * t, x = START + gone, s = stride(gone, { step: STEP, lift: 0.07, width: 0.19, stand: 0.62 }), z = crest(x), y = ground(x, z), gust = 0.5 + 0.5 * Math.sin(t * 1.9 + 0.4) * Math.sin(t * 0.8 + 1);
      flag.update(clamp(t, 0, 6.9));
      prints.count = 60 + Math.max(0, Math.floor((gone + STEP * 0.6) / STEP));
      const foot = (f: typeof s.left) => { const fx = x + f.at[2]; return { at: [f.at[0], f.at[1] + ground(fx, crest(fx)) - y, f.at[2]] as Vec3, heel: f.heel * 0.8 }; };
      him.state.ash.value = 0.55; him.burn((far ? 1.5 : 1.15) - 0.28 * gust, t);
      him.pose({
        at: [x, y, z], face: 90, hips: [s.sway, -0.022 - s.dip, 0.01], lean: [13 + 7 * gust, 0, -s.sway * 90], spine: [5 + 5 * gust, s.turn, 0], head: [-3 + 9 * gust, far ? 0 : -20 + 9 * gust, s.sway * 60],
        left: foot(s.left), right: foot(s.right), handL: [0.115, 0.455, 0.215], handR: far ? undefined : [-0.10 - 0.02 * gust, 0.47, 0.222], armR: far ? [16 * Math.sin((gone / STEP) * Math.PI), 0, -12] : undefined,
      });
    },
    camera(t): View {
      const x = START + SPEED * t;
      if (far) { const p = ramp3(t, [-1, [2.6, 3.0, 13.8]], [6.5, [0.9, 3.35, 12.2]]); return { position: plus(p, breath(t, 0.02)), target: [-0.4, 3.75, -8], fov: 34, aperture: 0.0072, focus: 13, near: 0.3, far: 1500 }; }
      const y = ground(x, 0); return { position: plus([x + mix(1.55, 1.2, smooth(-1, 6.5, t)), y + 0.56, 1.75], breath(t * 2, 0.014)), target: [x + 0.16, y + 0.68, 0], fov: 34, aperture: 0.0084, focus: 2.12, near: 0.1, far: 1500 };
    },
    look: () => ({ exposure: far ? 0.15 : 0.25, flare: 0.1 }),
  };
});

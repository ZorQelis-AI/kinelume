// Higher: the same light, seen from orbit. The sun comes up over the edge of a planet that is only a function.
import * as THREE from 'three';
import { curve, defineWorld, evaluate, keys, noiseGLSL, particles } from 'kinelume/world';

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

const RADIUS = 10;

const groundGLSL = /* glsl */ `
float land(vec3 n) {
  vec3 p = n * 2.1 + vec3(4.2, 1.7, 8.3);
  float warp = kFbm(p * 1.6);
  float h = kFbm(p + warp * 1.15);
  h += (kFbm(n * 11.0) - 0.5) * 0.16;
  return h;
}
float cloud(vec3 n, float t) {
  float lat = n.y * 5.0;
  vec3 q = n * vec3(2.4, 4.6, 2.4) + vec3(t * 0.02, 0.0, t * 0.012);
  float swirl = kFbm(q * 1.2 + vec3(sin(lat) * 0.5, 0.0, 0.0));
  float c = kFbm(q * 2.1 + swirl * 2.3);
  return smoothstep(0.5, 0.74, c + (kFbm(n * 38.0) - 0.5) * 0.17);
}`;

export default defineWorld(async (ctx) => {
  const { root, scene } = ctx;
  scene.background = new THREE.Color('#000001');
  const uSun = { value: new THREE.Vector3(0, 0, -1) };
  const uTurned = { value: new THREE.Matrix3() };
  const shared = { ...ctx.uniforms, uSun, uTurned };

  // ---- planet ----
  const planet = new THREE.Mesh(new THREE.SphereGeometry(RADIUS, 256, 160), new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vWorld;
      void main() { vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun; uniform mat3 uTurned; uniform float uTime; varying vec3 vN; varying vec3 vWorld;
      ${noiseGLSL} ${groundGLSL}
      void main() {
        vec3 n = normalize(vN), v = normalize(cameraPosition - vWorld), m = uTurned * n;
        float h = land(m), shore = smoothstep(0.5, 0.515, h);
        float mu = dot(n, uSun), day = smoothstep(-0.06, 0.28, mu);
        // Relief: compare the height a little way towards the sun.
        float relief = clamp((h - land(normalize(m + uTurned * uSun * 0.012))) * 16.0, -0.7, 0.7);
        float dry = kFbm(m * 5.0 + 3.0);
        vec3 ground = mix(vec3(0.05, 0.10, 0.03), vec3(0.34, 0.24, 0.12), smoothstep(0.38, 0.62, dry));
        ground = mix(ground, vec3(0.30, 0.27, 0.24), smoothstep(0.62, 0.72, h));
        ground = mix(ground, vec3(0.8), smoothstep(0.74, 0.86, abs(m.y) + (dry - 0.5) * 0.2));
        vec3 sea = mix(vec3(0.003, 0.014, 0.045), vec3(0.01, 0.07, 0.10), smoothstep(0.45, 0.5, h));
        vec3 albedo = mix(sea, ground * (1.0 + relief), shore);
        vec3 warm = mix(vec3(1.0, 0.32, 0.10), vec3(1.0, 0.94, 0.86), smoothstep(0.0, 0.32, mu));
        vec3 c = albedo * warm * day * 2.6;
        vec3 half_ = normalize(uSun + v);
        c += warm * pow(max(dot(n, half_), 0.0), 120.0) * (1.0 - shore) * day * 5.0;
        float cover = cloud(m, uTime);
        float shade = cloud(normalize(m + uTurned * uSun * 0.02), uTime);
        c *= 1.0 - shade * 0.55 * day;
        c = mix(c, (warm * day * 2.0 + vec3(0.0012, 0.002, 0.004)) * (1.0 - 0.35 * (shade - cover)), cover * 0.9);
        // City lights: along shores and rivers, strung between bright centres.
        float people = smoothstep(0.44, 0.6, kFbm(m * 8.0 + 11.0)) * smoothstep(0.5, 0.52, h) * smoothstep(0.68, 0.57, h);
        float town = pow(smoothstep(0.42, 0.82, kNoise(m * 34.0)), 2.2);
        float lamps = smoothstep(0.60, 0.80, kNoise(m * 560.0)) + 0.7 * smoothstep(0.62, 0.8, kNoise(m * 900.0 + 7.0));
        float road = pow(1.0 - abs(2.0 * kNoise(m * 40.0 + 3.0) - 1.0), 26.0) * smoothstep(0.4, 0.7, kNoise(m * 420.0));
        float dark = smoothstep(0.06, -0.14, mu);
        c += vec3(1.0, 0.56, 0.20) * people * (lamps * (0.10 + 5.5 * town) + road * 0.9 + town * 0.35) * dark * 2.4 * (1.0 - cover * 0.85);
        // Air: thicker towards the edge, red where the light has come a long way.
        float edge = 1.0 - max(dot(n, v), 0.0);
        vec3 air = mix(vec3(1.0, 0.30, 0.08), vec3(0.16, 0.42, 1.0), smoothstep(-0.05, 0.3, mu));
        float lit = smoothstep(-0.22, 0.2, mu);
        c += air * lit * (pow(edge, 5.0) * 0.8 + pow(edge, 16.0) * 3.4);
        c += vec3(0.02, 0.06, 0.16) * pow(edge, 4.0) * 0.12;
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  root.add(planet);

  // ---- the air beyond the edge ----
  const air = new THREE.Mesh(new THREE.SphereGeometry(RADIUS * 1.045, 192, 96), new THREE.ShaderMaterial({
    uniforms: shared, transparent: true, side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec3 vWorld; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */ `
      uniform vec3 uSun; varying vec3 vWorld;
      void main() {
        vec3 d = normalize(vWorld - cameraPosition);
        // Height of the closest point of this ray above the ground.
        vec3 near = cameraPosition - d * dot(cameraPosition, d);
        float up = (length(near) - ${RADIUS.toFixed(1)}) / ${(RADIUS * 0.045).toFixed(3)};
        vec3 n = normalize(near);
        float mu = dot(n, uSun), toward = max(dot(d, uSun), 0.0);
        float thick = exp(-max(up, 0.0) * 3.4) * smoothstep(1.0, 0.6, up);
        float lit = smoothstep(-0.34, 0.16, mu);
        vec3 low = vec3(1.0, 0.34, 0.09), high = vec3(0.13, 0.36, 1.0);
        vec3 c = mix(low, high, clamp(smoothstep(-0.08, 0.22, mu) + up * 2.2, 0.0, 1.0));
        c = c * thick * lit * (0.9 + 14.0 * pow(toward, 24.0) + 60.0 * pow(toward, 400.0));
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  root.add(air);

  // ---- sun ----
  const sunDisc = particles(ctx, {
    count: 1, seed: 1, shape: 'glow', uniforms: { uSunAt: uSun },
    motion: /* glsl */ `
      uniform vec3 uSunAt;
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) { p = uSunAt * 120.0; size = 4.4; angle = 0.0; color = vec4(vec3(1.0, 0.86, 0.66) * 190.0, 1.0); }`,
  });
  root.add(sunDisc);

  // ---- stars: a still sky, and nearer ones that stream past at the end ----
  const sky = new THREE.Mesh(new THREE.SphereGeometry(170, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: shared,
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec3 vDir; ${noiseGLSL}
      float stars(vec3 d, float scale, float share) {
        vec3 cell = floor(d * scale), f = fract(d * scale) - 0.5, k = kHash3(cell);
        return smoothstep(0.17, 0.0, length(f - (k - 0.5) * 0.6)) * step(share, k.x) * (0.15 + 4.0 * pow(k.y, 6.0));
      }
      void main() {
        vec3 d = normalize(vDir), axis = normalize(vec3(0.45, 0.72, 0.28));
        float band = exp(-pow(dot(d, axis) / 0.24, 2.0));
        float n = kFbm(d * 3.1 + 2.0), m = kFbm(d * 8.0 + n * 2.0);
        vec3 c = mix(vec3(0.55, 0.42, 0.36), vec3(0.25, 0.34, 0.62), smoothstep(0.35, 0.65, n)) * band * smoothstep(0.36, 0.78, m) * 0.11;
        c += vec3(0.5, 0.16, 0.1) * band * smoothstep(0.58, 0.8, kFbm(d * 5.0 + 9.0)) * 0.03;
        c *= 1.0 - 0.75 * smoothstep(0.5, 0.64, kFbm(d * 6.0 + 20.0)) * band;
        vec3 tint = mix(vec3(1.0, 0.82, 0.66), vec3(0.72, 0.84, 1.0), kHash(floor(d * 150.0)));
        c += tint * (stars(d, 150.0, 0.965 - band * 0.03) * 1.8 + stars(d, 260.0, 0.965 - band * 0.07) * 0.9);
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  root.add(sky);
  const uRush = { value: 0 };
  const uEye = { value: new THREE.Vector3() };
  const uAhead = { value: new THREE.Vector3(0, 0, -1) };
  const passing = particles(ctx, {
    count: 5200, seed: 77, shape: 'glow', uniforms: { uRush, uEye, uAhead },
    motion: /* glsl */ `
      uniform float uRush; uniform vec3 uEye, uAhead;
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        vec3 side = normalize(cross(uAhead, vec3(0.0, 1.0, 0.0))), up = cross(side, uAhead);
        float w = a.x * 6.2832, r = 0.7 + 13.0 * sqrt(a.y);
        float z = mod(a.z * 60.0 - uRush, 60.0);
        p = uEye + uAhead * z + (side * cos(w) + up * sin(w)) * r;
        size = (0.010 + 0.016 * b.x) * (1.0 + 0.8 * smoothstep(0.0, 20.0, uRush)); angle = 0.0;
        color = vec4(mix(vec3(1.0, 0.8, 0.6), vec3(0.7, 0.85, 1.0), b.y) * 26.0, smoothstep(60.0, 40.0, z) * smoothstep(0.2, 3.0, uRush));
      }`,
  });
  root.add(passing);

  const path = {
    // Degrees along the orbit, height above the ground, and where the camera looks, relative to the horizon ahead.
    along: curve([-0.1, 0], [3, 5.5], [6.1, 10]),
    height: curve([-0.1, 2.3], [3, 1.75], [6.1, 1.9]),
    pitch: curve([-0.1, 21], [1.5, 6.5], [4.8, 4.5], [6.1, 8]),
  };
  const rise = curve([-0.1, -9], [1.2, -4.2], [2.0, -0.9], [3.2, 2.6], [4.6, 6], [6.1, 8.5]);
  const rush = keys([4.9, 0], [6.2, 46, 'inCubic']);
  const eye = new THREE.Vector3();
  const aim = new THREE.Vector3();
  let dip = 0;

  function place(t: number) {
    const a = (evaluate(path.along, t, 0) * Math.PI) / 180;
    const r = RADIUS + evaluate(path.height, t, 2);
    eye.set(0, Math.cos(a) * r, -Math.sin(a) * r);
    // Angle below level at which the ground's edge is seen from this height.
    dip = Math.acos(RADIUS / r);
    const down = a + dip - (evaluate(path.pitch, t, 0) * Math.PI) / 180;
    aim.set(0.11, -Math.sin(down), -Math.cos(down)).normalize();
    return a;
  }
  return {
    update(t) {
      const a = place(t);
      const up = a + dip - (evaluate(rise, t, 0) * Math.PI) / 180;
      uSun.value.set(0.3, -Math.sin(up), -Math.cos(up)).normalize();
      uEye.value.copy(eye);
      uAhead.value.copy(aim);
      uRush.value = evaluate(rush, t, 0);
      const turn = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.95, 0.55 + t * 0.012, 0.35));
      uTurned.value.setFromMatrix4(turn);
    },
    camera(t) {
      place(t);
      const target = eye.clone().addScaledVector(aim, 10);
      return { position: [eye.x, eye.y, eye.z], target: [target.x, target.y, target.z], fov: 38 + 22 * smooth(5, 6.1, t) ** 2, roll: -7 + 1.6 * t };
    },
    look: (t) => ({
      exposure: 0.5 - 0.55 * smooth(1.8, 3.4, t) + 4 * smooth(5.65, 6, t) ** 2,
      glow: 0.08 + 0.1 * smooth(1.6, 3.2, t) * (1 - smooth(4.6, 5.8, t)) + 0.2 * smooth(5.4, 6, t),
      flare: 0.1 * smooth(1.6, 2.6, t), streak: 0.13,
    }),
  };
});

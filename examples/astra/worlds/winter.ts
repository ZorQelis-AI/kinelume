// The winter that the pack runs through: sky, snow, mountains and trees, for any hour between dawn and night.
import * as THREE from 'three';
import { random, type Model } from 'kinelume/kiln';
import { noiseGLSL, particles, studio, type WorldContext } from 'kinelume/world';
import pine from '../models/pine';

export type V3 = [number, number, number];
export interface Hour { zenith: string; low: string; glow: string; light: string; strength: number; shade: string; fill: number; from: V3; night: number; disc: number; discColor: string }
/** Dawn over the plain, blue dusk among the trees, and the night with its stars. */
export const HOURS = {
  dawn: { zenith: '#3d5a86', low: '#f0a673', glow: '#ff9a4d', light: '#ffc48f', strength: 4.2, shade: '#7d93bd', fill: 0.62, from: [0.18, 0.13, -1], night: 0.08, disc: 0.085, discColor: '#fff1d6' },
  dusk: { zenith: '#1f3358', low: '#8fa9cf', glow: '#d3e2fb', light: '#e2edff', strength: 4.4, shade: '#6f8abb', fill: 0.8, from: [-0.22, 0.4, -1], night: 0.25, disc: 0, discColor: '#ffffff' },
  night: { zenith: '#04070e', low: '#223454', glow: '#5d80b8', light: '#c4d8ff', strength: 1.5, shade: '#2c4167', fill: 0.36, from: [0.5, 0.62, -0.75], night: 1, disc: 0, discColor: '#ffffff' },
} as const satisfies Record<string, Hour>;

/** The lie of the snow. */
export function ground(x: number, z: number) {
  return 0.28 * Math.sin(x * 0.09 + 0.6) * Math.cos(z * 0.13) + 0.12 * Math.sin(x * 0.23 + z * 0.31) + 0.05 * Math.sin(x * 0.61 - z * 0.47 + 1.3);
}

export const skyGLSL = /* glsl */ `
uniform vec3 uZenith, uLow, uGlow, uSun; uniform float uNight, uDisc; uniform vec3 uDiscColor;
vec3 skyAt(vec3 d) {
  float h = max(d.y, 0.0), near = max(dot(normalize(d), uSun), 0.0), side = 0.5 + 0.5 * dot(normalize(d.xz + 1e-5), normalize(uSun.xz));
  vec3 c = mix(uLow * mix(0.62, 1.0, side * side), uZenith, 1.0 - exp(-h * 3.6));
  c += uGlow * (0.55 * pow(near, 9.0) + 0.35 * pow(near, 60.0)) * (1.0 - 0.75 * uNight);
  return c;
}`;

export async function winter(ctx: WorldContext, hour: Hour, { trees = [] as { at: V3; size: number; turn: number }[], width = 260, depth = 120, center = [0, 0] as [number, number], aurora = 0, flakes = 900, heights = ground, hills = true, cell = 0.55, haze = 0.0125 } = {}) {
  const { root, scene } = ctx, sun = new THREE.Vector3(...hour.from).normalize();
  const uniforms = {
    ...ctx.uniforms, uZenith: { value: new THREE.Color(hour.zenith) }, uLow: { value: new THREE.Color(hour.low) }, uGlow: { value: new THREE.Color(hour.glow) }, uSun: { value: sun }, uNight: { value: hour.night },
    uDisc: { value: hour.disc }, uDiscColor: { value: new THREE.Color(hour.discColor) }, uAurora: { value: aurora },
  };
  scene.background = new THREE.Color(hour.low);
  scene.fog = new THREE.FogExp2(new THREE.Color(hour.low).lerp(new THREE.Color(hour.zenith), 0.12), haze);
  await ctx.environment(studio([
    { size: [30, 12], intensity: 1.3 * hour.fill, position: [0, 16, 6], color: hour.shade },
    { size: [16, 5], intensity: 2.6 * hour.fill, position: [hour.from[0] * 20, 3, -18], color: hour.low },
    { size: [20, 8], intensity: 0.9 * hour.fill, position: [0, 5, 20], color: hour.shade },
  ], { ambient: `#${new THREE.Color(hour.shade).multiplyScalar(0.45).getHexString()}`, floor: hour.shade }), { intensity: 1 });

  const key = new THREE.DirectionalLight(hour.light, hour.strength);
  key.castShadow = true;
  key.shadow.mapSize.set(4096, 4096);
  Object.assign(key.shadow.camera, { left: -16, right: 16, top: 14, bottom: -10, near: 1, far: 110 });
  key.shadow.bias = -0.0006; key.shadow.normalBias = 0.03;
  ctx.soften(key, 0.5);
  root.add(key, key.target);

  const dome = new THREE.Mesh(new THREE.SphereGeometry(125, 64, 40), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms,
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime, uAurora; varying vec3 vDir; ${noiseGLSL} ${skyGLSL}
      void main() {
        vec3 d = normalize(vDir), c = skyAt(d);
        float cloud = smoothstep(0.5, 0.78, kFbm(vec3(d.x * 1.8, d.y * 11.0, d.z * 1.8) + vec3(uTime * 0.006, 0.0, 1.7))) * smoothstep(0.015, 0.1, d.y) * smoothstep(0.55, 0.16, d.y);
        c = mix(c, c * 0.7 + uGlow * 0.5 * pow(max(dot(d, uSun), 0.0), 4.0) + uLow * 0.16, cloud * 0.75 * (1.0 - 0.6 * uNight));
        // Two layers of stars, some of them bright.
        for (int i = 0; i < 2; i++) {
          float n = i == 0 ? 120.0 : 210.0; vec3 cell = floor(d * n); float h = kHash(cell + float(i) * 31.0);
          vec3 mid = (cell + 0.2 + 0.6 * kHash3(cell + 3.0)) / n; float size = (i == 0 ? 0.0016 : 0.0009) * (0.7 + kHash(cell + 9.0));
          c += step(i == 0 ? 0.985 : 0.965, h) * smoothstep(size, size * 0.25, length(d - normalize(mid))) * mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.86, 0.7), kHash(cell + 5.0)) * (i == 0 ? 2.2 : 0.8) * smoothstep(0.25, 1.0, uNight) * smoothstep(0.02, 0.25, d.y);
        }
        // Curtains of light.
        if (uAurora > 0.0 && d.y > 0.0) {
          vec2 p = d.xz / (d.y + 0.18); vec3 sum = vec3(0.0);
          for (int i = 0; i < 24; i++) {
            float k = float(i) / 24.0; vec2 q = p * (1.0 + k * 0.55);
            float band = kNoise(vec3(q * vec2(0.55, 1.3) + vec2(uTime * 0.02, 0.0), uTime * 0.035));
            float line = smoothstep(0.045, 0.0, abs(band - 0.5)) * (0.45 + 0.9 * kNoise(vec3(q.x * 7.0, q.y * 2.0, uTime * 0.12)));
            sum += line * mix(vec3(0.12, 0.95, 0.55), vec3(0.3, 0.25, 0.95), k) * (1.0 - k) * 0.085;
          }
          c += sum * uAurora * smoothstep(0.04, 0.2, d.y) * (0.35 + 0.65 * smoothstep(0.75, 0.3, d.y));
        }
        float disc = uDisc > 0.0 ? smoothstep(uDisc, uDisc * 0.93, acos(clamp(dot(d, uSun), -1.0, 1.0))) : 0.0;
        c = mix(c, uDiscColor * 3.4, disc);
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  dome.renderOrder = -10;
  root.add(dome);

  // ---- snow ----
  const nx = Math.round(width / cell), nz = Math.round(depth / cell), sheet = new THREE.PlaneGeometry(width, depth, nx, nz).rotateX(-Math.PI / 2), at = sheet.getAttribute('position');
  for (let i = 0; i < at.count; i++) { const x = at.getX(i) + center[0], z = at.getZ(i) + center[1]; at.setXYZ(i, x, heights(x, z), z); }
  sheet.computeVertexNormals();
  const snow = new THREE.MeshPhysicalMaterial({ color: '#e9eef6', roughness: 0.78, sheen: 0.4, sheenColor: new THREE.Color(hour.shade) });
  snow.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt; ${noiseGLSL}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        // Where it is too steep for snow, rock and ice show.
        float steep = smoothstep(0.62, 0.4, inverseTransformDirection(normal, viewMatrix).y + 0.25 * (kNoise(vAt * vec3(2.0, 1.1, 2.0)) - 0.5));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.075, 0.11) * (0.5 + kFbm(vAt * vec3(1.5, 5.0, 1.5))), steep);
        // Wind ripples and grain, finer the closer it is.
        float far_ = length(vViewPosition), fine = 1.0 / (1.0 + far_ * 0.12); vec2 q = vAt.xz; const float e = 0.03;
        #define DRIFT(p) (0.055 * kNoise(vec3((p) * vec2(0.9, 2.6), 1.0)) + 0.018 * fine * kNoise(vec3((p) * vec2(4.0, 9.0), 5.0)))
        vec2 slope = vec2(DRIFT(q + vec2(e, 0.0)) - DRIFT(q - vec2(e, 0.0)), DRIFT(q + vec2(0.0, e)) - DRIFT(q - vec2(0.0, e))) / (2.0 * e);
        normal = normalize(normal - mat3(viewMatrix) * vec3(slope.x, 0.0, slope.y) * 1.3 * (1.0 - steep));`)
      .replace('#include <opaque_fragment>', `
        // Here and there a crystal faces the light.
        vec3 cell = floor(vec3(vAt.xz * 55.0, 0.0)); float spark = step(0.9965, kHash(cell)) * pow(kHash(cell + floor(vViewPosition * 3.0)), 6.0);
        outgoingLight += spark * reflectedLight.directDiffuse * 9.0 * exp(-far_ * 0.09);
        #include <opaque_fragment>`);
  };
  const field = new THREE.Mesh(sheet, snow);
  field.receiveShadow = true;
  root.add(field);

  // ---- mountains, far off, blue with distance ----
  if (hills) for (const [far, height, tone, seed] of [[104, 17, 0.5, 3], [84, 8.5, 0.32, 8]] as const) {
    const rng = random(seed), steps = 220, shape = new THREE.Shape();
    const waves = Array.from({ length: 7 }, (_, i) => [0.035 * 1.75 ** i, rng.range(0, 6.28), 0.55 ** i] as const);
    shape.moveTo(-130, -6);
    for (let i = 0; i <= steps; i++) { const x = -130 + (260 * i) / steps; let y = 0; for (const [f, p, a] of waves) y += a * (1 - Math.abs(Math.sin(x * f + p))); shape.lineTo(x, height * (y / 1.9 - 0.25)); }
    shape.lineTo(130, -6);
    const range = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: new THREE.Color(hour.low).lerp(new THREE.Color(hour.zenith), tone), fog: false }));
    range.position.set(center[0], 0, center[1] - far + 20);
    root.add(range);
  }

  // ---- trees, their snow laid by which way a bough faces ----
  if (trees.length) for (const seed of [1, 2, 3]) {
    const mine = trees.filter((_, i) => i % 3 === seed - 1);
    if (!mine.length) continue;
    const object = ((await pine({ seed }, ctx as never)) as Model).toObject();
    object.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const material = mesh.material as THREE.MeshPhysicalMaterial;
      material.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt; ${noiseGLSL}`)
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
            float lies = smoothstep(0.3, 0.55, inverseTransformDirection(normal, viewMatrix).y + 0.7 * (kNoise(vAt * 4.5) - 0.5));
            diffuseColor.rgb = mix(diffuseColor.rgb * (0.6 + 0.8 * kNoise(vAt * 14.0)), vec3(0.8, 0.86, 0.95), lies);`);
      };
      const many = new THREE.InstancedMesh(mesh.geometry, material, mine.length), m = new THREE.Matrix4(), q = new THREE.Quaternion();
      mine.forEach(({ at: p, size, turn }, i) => many.setMatrixAt(i, m.compose(new THREE.Vector3(...p), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3(size, size * 1.12, size))));
      many.castShadow = many.receiveShadow = true;
      many.frustumCulled = false;
      root.add(many);
    });
  }

  // ---- falling snow, around the camera ----
  const uEye = { value: new THREE.Vector3() };
  if (flakes) root.add(particles(ctx, {
    count: flakes, shape: 'glow', blend: 'over', uniforms: { uEye, uTint: { value: new THREE.Color(hour.shade).lerp(new THREE.Color('#ffffff'), 0.55) } },
    motion: /* glsl */ `uniform vec3 uEye, uTint;
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        vec3 room = vec3(16.0, 11.0, 16.0);
        p = a.xyz * room + vec3(-0.9 * t, -0.75 * t * (0.7 + 0.6 * b.x), 0.3 * t) + 0.35 * vec3(sin(t * 1.3 + b.y * 6.3), 0.0, cos(t * 1.1 + b.z * 6.3));
        p = uEye + mod(p - uEye + room * 0.5, room) - room * 0.5;
        size = (0.012 + 0.016 * b.w) * smoothstep(1.8, 3.2, length(p - uEye)); color = vec4(uTint, 0.75); angle = 0.0;
      }`,
  }));
  return {
    /** Keeps the light's shadow and the snowfall around the place that is looked at. */
    follow(x: number, z: number, eye: V3) { key.target.position.set(x, 0, z); key.position.copy(key.target.position).addScaledVector(sun, 48); key.target.updateMatrixWorld(); uEye.value.set(...eye); },
    key, dome, uniforms, sun, field,
  };
}

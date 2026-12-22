// Sea water at any depth: its colour, the light that comes down through it, and what drifts in it.
import * as THREE from 'three';
import { noiseGLSL, particles, studio, type WorldContext } from 'kinelume/world';

export type V3 = [number, number, number];
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export const causticGLSL = /* glsl */ `
float web(vec2 p, float t) {
  float a = kNoise(vec3(p * 0.9 + 0.3 * kNoise(vec3(p * 0.7, t * 0.3)), t * 0.32)), b = kNoise(vec3(p * 1.7 + 7.0, t * 0.4));
  return pow(1.0 - abs(a - 0.5) * 2.0, 16.0) + 0.6 * pow(1.0 - abs(b - 0.5) * 2.0, 14.0);
}`;

/** Light that dances on what lies in shallow water, added to a material's own shading. */
export function wet<M extends THREE.Material>(material: M, ctx: WorldContext, strength: number, more?: (shader: { vertexShader: string; fragmentShader: string; uniforms: Record<string, { value: unknown }> }) => void): M {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTime: ctx.uniforms.uTime, uWeb: { value: strength } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSea;').replace('#include <project_vertex>', `#include <project_vertex>
      vec4 inSea = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        inSea = instanceMatrix * inSea;
      #endif
      vSea = (modelMatrix * inSea).xyz;`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vSea; uniform float uTime, uWeb; ${noiseGLSL} ${causticGLSL}`)
      .replace('#include <opaque_fragment>', `outgoingLight += diffuseColor.rgb * web(vSea.xz + vSea.y * 0.35, uTime) * uWeb * (0.35 + 0.65 * max(inverseTransformDirection(normal, viewMatrix).y, 0.0));\n#include <opaque_fragment>`);
    more?.(shader as never);
  };
  return material;
}

export interface Water { up: string; side: string; down: string; haze: number; sun?: number; rays?: number; motes?: number; fill?: number; tint?: string; /** The height of the surface, where shafts of light begin. */ top?: number }

/** Fills the world with water. `up`, `side` and `down` are its colours in those directions. */
export async function water(ctx: WorldContext, w: Water) {
  const { root, scene } = ctx, colour = (c: string) => ({ value: new THREE.Color(c) });
  scene.background = new THREE.Color(w.side);
  scene.fog = new THREE.FogExp2(w.side, w.haze);
  const fill = w.fill ?? 1;
  await ctx.environment(studio([
    { size: [20, 20], intensity: 2.4 * fill, position: [0, 14, 0], color: w.up }, { size: [24, 10], intensity: 0.5 * fill, position: [0, 2, -16], color: w.side }, { size: [24, 10], intensity: 0.35 * fill, position: [0, 2, 16], color: w.side },
  ], { ambient: w.down, floor: w.down }));
  const uniforms = { ...ctx.uniforms, uUp: colour(w.up), uSide: colour(w.side), uDown: colour(w.down), uSun: { value: w.sun ?? 0 }, uRays: { value: w.rays ?? 0 }, uTop: { value: w.top ?? 1e3 }, uEye: { value: new THREE.Vector3() } };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(120, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms,
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `uniform vec3 uUp, uSide, uDown; uniform float uSun; varying vec3 vDir;
      void main() { vec3 d = normalize(vDir); vec3 c = d.y > 0.0 ? mix(uSide, uUp, pow(d.y, 1.35)) : mix(uSide, uDown, pow(-d.y, 0.6)); c += uUp * uSun * pow(max(dot(d, normalize(vec3(0.12, 1.0, -0.25))), 0.0), 14.0); gl_FragColor = vec4(c, 1.0); }`,
  }));
  dome.renderOrder = -10;
  root.add(dome);

  // Shafts of light: curtains one behind the other, their folds fanning out from the sun.
  const curtains = w.rays ? [-3, -6.5, -10.5, -15, -21, -29].map((z, i) => {
    const curtain = new THREE.Mesh(new THREE.PlaneGeometry(90, 44), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, uniforms: { ...uniforms, uLayer: { value: i } },
      vertexShader: 'varying vec3 vAt; void main() { vec4 p = modelMatrix * vec4(position, 1.0); vAt = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
      fragmentShader: /* glsl */ `uniform float uTime, uRays, uLayer, uTop; uniform vec3 uUp, uEye; varying vec3 vAt; ${noiseGLSL}
        void main() {
          vec2 q = vAt.xy - uEye.xy; float angle = (q.x + 2.0 + uLayer * 0.6) / (16.0 - q.y);
          float fold = kNoise(vec3(angle * 11.0 + uLayer * 5.3, uTime * 0.13, uLayer)) * 0.65 + kNoise(vec3(angle * 27.0 - uLayer * 3.1, uTime * 0.21, uLayer + 9.0)) * 0.35;
          float ray = pow(smoothstep(0.42, 0.86, fold), 1.6), high = smoothstep(-9.0, 9.0, q.y);
          gl_FragColor = vec4(uUp * ray * uRays * high * high * exp(-abs(angle) * 1.4) * smoothstep(uTop, uTop - 5.0, vAt.y) * 0.5, 1.0);
        }`,
    }));
    curtain.position.z = z; curtain.renderOrder = 5;
    root.add(curtain);
    return curtain;
  }) : [];

  if (w.motes) root.add(particles(ctx, {
    count: w.motes, shape: 'glow', uniforms: { uEye: uniforms.uEye, uTint: colour(w.tint ?? '#bfe8e0') },
    motion: /* glsl */ `uniform vec3 uEye, uTint;
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        vec3 room = vec3(15.0, 9.0, 15.0);
        p = a.xyz * room + vec3(0.12 * t, 0.05 * t, 0.0) + 0.3 * vec3(sin(t * 0.5 + b.y * 6.3), sin(t * 0.4 + b.w * 6.3), cos(t * 0.45 + b.z * 6.3));
        p = uEye + mod(p - uEye + room * 0.5, room) - room * 0.5;
        float far_ = length(p - uEye);
        size = (0.007 + 0.013 * b.w * b.w) * smoothstep(1.2, 2.6, far_); color = vec4(uTint * (0.25 + 0.6 * b.x) * exp(-far_ * 0.12), 1.0); angle = 0.0;
      }`,
  }));
  return { uniforms, dome, follow(eye: V3) { uniforms.uEye.value.set(...eye); dome.position.set(...eye); for (const c of curtains) { c.position.x = eye[0]; c.position.y = eye[1]; } } };
}

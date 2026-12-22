// Descent's six places, from a leaf in the rain to the floor of the sea.
import * as THREE from 'three';
import { normals, random, standardMaterial, typeface, type Model } from 'kinelume/kiln';
import { defineWorld, noiseGLSL, particles, studio, type WorldContext } from 'kinelume/world';
import { bell, chimney, fish, floor, kelp, leaf, worms } from '../models/sea';
import { clamp, mix, smooth, water, wet, type V3 } from './water';

export type Place = 'leaf' | 'surface' | 'kelp' | 'jelly' | 'vent' | 'title';
type View = { position: V3; target: V3; fov: number; aperture: number };
const add = (ctx: WorldContext, model: Model, own: Record<string, THREE.Material> = {}) => { const o = model.toObject((f) => own[f.name ?? ''] ?? standardMaterial(f)); ctx.root.add(o); return o; };
const PLACES: Record<Place, (ctx: WorldContext) => Promise<{ update(t: number): void; camera(t: number): View; look?(t: number): { exposure?: number } }>> = {
  // ---- a leaf in the rain; the drop gathers at its tip and lets go ----
  async leaf(ctx) {
    const { root, scene } = ctx;
    scene.background = new THREE.Color('#0b1613');
    await ctx.environment(studio([
      { size: [7, 4], intensity: 9, position: [-3, 7, 3], color: '#dfeef2' }, { size: [3, 6], intensity: 5, position: [-9, 2, -3], color: '#b9d8e2' }, { size: [10, 3], intensity: 1.6, position: [6, 3, -9], color: '#9fc7a0' },
    ], { ambient: '#16271f', floor: '#0a1410' }), { intensity: 0.9 });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(60, 32, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: ctx.uniforms,
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `varying vec3 vDir; ${noiseGLSL}
        void main() { vec3 d = normalize(vDir); float leaves = kFbm(d * 4.5 + 3.0), light = smoothstep(0.52, 0.8, kFbm(d * vec3(7.0, 5.0, 7.0) + 11.0));
          vec3 c = mix(vec3(0.006, 0.016, 0.013), vec3(0.03, 0.085, 0.05), leaves) + vec3(0.17, 0.27, 0.25) * light * smoothstep(-0.25, 0.7, d.y + 0.25); gl_FragColor = vec4(c, 1.0); }` }));
    root.add(dome);
    const key = new THREE.DirectionalLight('#e6f2f5', 2.4);
    key.position.set(-3, 7, 3.5); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.normalBias = 0.01; Object.assign(key.shadow.camera, { left: -4, right: 6, top: 4, bottom: -4 });
    ctx.soften(key, 0.2);
    const back = new THREE.DirectionalLight('#d6f0c8', 3.2);
    back.position.set(2, 4, -6);
    root.add(key, back);

    const blade = new THREE.MeshPhysicalMaterial({ color: '#2f7a2c', roughness: 0.32, clearcoat: 0.55, clearcoatRoughness: 0.18, side: THREE.DoubleSide });
    blade.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt; ${noiseGLSL}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float rib = smoothstep(0.035, 0.012, abs(vAt.z)), side_ = abs(fract(vAt.x * 2.88 - abs(vAt.z) * 1.35) - 0.5) * 2.0, vein = smoothstep(0.93, 0.99, side_) * smoothstep(1.1, 0.2, abs(vAt.z));
          float fine = kNoise(vec3(vAt.xz * 24.0, 1.0));
          diffuseColor.rgb = mix(diffuseColor.rgb * (0.62 + 0.75 * kNoise(vec3(vAt.xz * 1.7, 4.0))) * (0.85 + 0.3 * fine), vec3(0.42, 0.6, 0.22), max(rib, vein * 0.55));`)
        // Light from behind comes through it, except where the veins are.
        .replace('#include <opaque_fragment>', `outgoingLight += vec3(0.1, 0.27, 0.035) * (0.45 + 0.55 * kNoise(vec3(vAt.xz * 2.0, 9.0))) * (gl_FrontFacing ? 0.35 : 1.0);\n#include <opaque_fragment>`);
    };
    const pivot = new THREE.Group(); // the leaf bends about the end of its stem
    pivot.position.set(5.2, 0.42, 0);
    const surface = leaf(), mesh = new THREE.Mesh(normals(surface.geometry, 180), blade);
    mesh.position.set(-5.2, -0.42, 0);
    mesh.castShadow = mesh.receiveShadow = true;
    pivot.add(mesh);
    root.add(pivot);
    for (const [x, y, z, turn, size] of [[1.4, -1.6, -3.4, 0.5, 1.2], [-3.4, 1.7, -5, 2.6, 1.3], [3.2, 2.4, -4.4, -0.4, 1.1]] as const) { const o = new THREE.Mesh(mesh.geometry, blade); o.position.set(x, y, z); o.rotation.set(0.5, turn, 0.2); o.scale.setScalar(size); root.add(o); }

    const clear = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0, transmission: 1, ior: 1.33, thickness: 0.35, envMapIntensity: 1.5, specularIntensity: 1 });
    const rng = random(4), at = surface.geometry.getAttribute('position'), beads = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 24, 16), clear, 90), m = new THREE.Matrix4();
    for (let i = 0; i < 90; i++) { let k = 0; do k = Math.floor(rng() * at.count); while (Math.abs(at.getZ(k)) < 0.1 || at.getX(k) > 3.6 || at.getX(k) < 0.25); const s = 0.02 + 0.05 * rng() ** 3; m.compose(new THREE.Vector3(at.getX(k), at.getY(k) + s * 0.25, at.getZ(k)), new THREE.Quaternion(), new THREE.Vector3(s, s * 0.62, s)); beads.setMatrixAt(i, m); }
    mesh.add(beads);
    // The drop is a lens: it shows the garden behind it upside down, and the sky along its rim.
    const lens = new THREE.ShaderMaterial({ uniforms: ctx.uniforms,
      vertexShader: 'varying vec3 vN, vAt; void main() { vec4 p = modelMatrix * vec4(position, 1.0); vAt = p.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * p; }',
      fragmentShader: /* glsl */ `varying vec3 vN, vAt; ${noiseGLSL}
        vec3 garden(vec3 d) {
          float leaves = kFbm(d * 4.5 + 3.0), window_ = smoothstep(0.1, 0.75, d.y);
          vec3 c = mix(vec3(0.008, 0.02, 0.014), vec3(0.05, 0.15, 0.07), leaves) + vec3(0.75, 0.95, 0.98) * window_ * (0.55 + 0.6 * kNoise(d * 3.0));
          return c + vec3(0.12, 0.34, 0.05) * smoothstep(0.25, 0.8, d.x) * smoothstep(-0.3, 0.2, d.y);
        }
        void main() {
          vec3 d = normalize(vAt - cameraPosition), n = normalize(vN); float facing = max(dot(n, -d), 0.0), f = 0.03 + 0.97 * pow(1.0 - facing, 4.0);
          vec3 through = garden(normalize(vec3(-n.x * 1.25, -n.y * 1.35, -0.7)));
          vec3 c = mix(through * (0.55 + 0.6 * facing), garden(reflect(d, n)) * 1.4, f);
          c += vec3(1.0) * (6.0 * pow(max(dot(reflect(d, n), normalize(vec3(-0.45, 0.8, 0.45))), 0.0), 220.0) + 1.4 * pow(max(dot(reflect(d, n), normalize(vec3(0.5, 0.35, 0.8))), 0.0), 60.0));
          gl_FragColor = vec4(c, 1.0);
        }` });
    const drop = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), lens), rest = (drop.geometry.getAttribute('position').array as Float32Array).slice();
    root.add(drop);
    const rain = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.004, 0.34, 2, 6), new THREE.MeshBasicMaterial({ color: '#cfe3ea', transparent: true, opacity: 0.32, depthWrite: false }), 420), seeds = Array.from({ length: 420 }, () => [rng.range(-7, 7), rng(), rng.range(-9, 1.6), rng.range(8.5, 11)] as const);
    rain.frustumCulled = false;
    root.add(rain);
    const LET_GO = 4.75;
    return {
      update(t) {
        const slid = smooth(0.1, 2.3, t), weight = 0.4 + 0.6 * smooth(1.8, 4.4, t), free = t - LET_GO;
        const bend = free < 0 ? 0.055 * weight + 0.006 * Math.sin(t * 2.1) : 0.055 * Math.exp(-3.2 * free) * Math.cos(free * 15) * weight + 0.006 * Math.sin(t * 2.1);
        pivot.rotation.z = bend;
        const local = new THREE.Vector3(mix(1.9, 0.03, slid) - 5.2, 0, 0), u = mix(1.9, 0.03, slid) / 5.2;
        local.y = -0.06 + 0.62 * Math.sin(u * 1.9) - 0.1 * u * u - 0.42;
        const tip = pivot.localToWorld(local.clone());
        const swell = mix(0.085, 0.235, smooth(1.9, 4.5, t)), hang = smooth(1.7, 2.5, t), stretch = hang * (0.35 + 0.65 * smooth(3.4, LET_GO, t)), gone = clamp(free / 0.12);
        const p = drop.geometry.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < p.count; i++) {
          const y = rest[i * 3 + 1]!, up = Math.max(0, y), wobble = free > 0 ? 0.12 * Math.exp(-3 * free) * Math.sin(free * 38) : 0;
          // Hanging, it is drawn out to a neck; falling, it rounds itself, trembling.
          const neck = 1 - 0.72 * up ** 1.6 * stretch * (1 - gone), long = 1 + (0.55 * stretch * (1 - gone)) * up + wobble * y * Math.sign(y);
          p.setXYZ(i, rest[i * 3]! * neck * (1 - wobble * 0.5), y * long * mix(0.62, 1, hang), rest[i * 3 + 2]! * neck * (1 - wobble * 0.5));
        }
        p.needsUpdate = true;
        drop.geometry.computeVertexNormals();
        drop.scale.setScalar(swell);
        drop.position.copy(tip);
        drop.position.y += mix(swell * 0.45, -swell * (0.85 + 0.45 * stretch), hang) - (free > 0 ? 4.9 * free * free + 0.0 : 0);
        seeds.forEach(([x, y, z, v], i) => { m.makeTranslation(x, 5 - ((y * 10 + t * v) % 10), z); rain.setMatrixAt(i, m); });
        rain.instanceMatrix.needsUpdate = true;
      },
      camera(t) {
        const fall = Math.max(0, t - LET_GO - 0.1), down = -4.4 * fall * fall;
        return { position: [mix(0.1, -0.55, t / 6), mix(0.55, 0.1, smooth(0, 4.5, t)) + down * 0.9, mix(4.4, 3.1, smooth(0, 4.6, t))], target: [mix(0.35, -0.36, smooth(0, 4.5, t)), mix(0.1, -0.17, smooth(0, 4.5, t)) + down, 0], fov: 30, aperture: 0.04 };
      },
    };
  },

  // ---- through the surface: seen from below, the sky is a round window ----
  async surface(ctx) {
    const { root } = ctx, sea = await water(ctx, { up: '#7fd0cd', side: '#0e4f5a', down: '#03161f', haze: 0.05, sun: 0.7, rays: 1.6, motes: 1100, top: 0 });
    const HIT = 0.55, uHit = { value: HIT };
    const lid = new THREE.Mesh(new THREE.PlaneGeometry(130, 130, 1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { ...sea.uniforms, uHit },
      vertexShader: 'varying vec3 vAt; void main() { vec4 p = modelMatrix * vec4(position, 1.0); vAt = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
      fragmentShader: /* glsl */ `uniform float uTime, uHit; uniform vec3 uUp, uSide, uDown; varying vec3 vAt; ${noiseGLSL}
        float wave(vec2 p) {
          float t = uTime, h = 0.16 * kNoise(vec3(p * 0.5, t * 0.45)) + 0.07 * kNoise(vec3(p * 1.4 + 5.0, t * 0.8)) + 0.022 * kNoise(vec3(p * 4.5, t * 1.4));
          // Rain, a ring here and there; and the one drop that matters.
          vec2 cell = floor(p * 1.3), at = fract(p * 1.3) - 0.5; float n = kHash(vec3(cell, 3.0)), age = fract(t * 0.9 + n * 7.0), r = length(at - 0.3 * (kHash3(vec3(cell, 8.0)).xy - 0.5));
          h += 0.006 * sin((r - age * 0.5) * 60.0) * smoothstep(0.1, 0.0, abs(r - age * 0.5)) * (1.0 - age);
          float s = t - uHit, d = length(p);
          if (s > 0.0) h += 0.11 * sin((d - s * 1.7) * 9.0) * exp(-abs(d - s * 1.5) * 1.6) * exp(-s * 0.55) + 0.3 * exp(-d * d * 9.0) * exp(-s * 5.0) * cos(s * 16.0);
          return h;
        }
        void main() {
          vec2 p = vAt.xz; const float e = 0.02; vec3 d = normalize(vAt - cameraPosition);
          vec3 n = normalize(vec3(-(wave(p + vec2(e, 0.0)) - wave(p - vec2(e, 0.0))) / (2.0 * e), 1.0, -(wave(p + vec2(0.0, e)) - wave(p - vec2(0.0, e))) / (2.0 * e)));
          vec3 through = refract(d, -n, 1.33), back = reflect(d, -n);
          vec3 water_ = mix(uSide, uDown, 0.35 + 0.4 * clamp(-back.y, 0.0, 1.0));
          float open = dot(through, through) > 0.0 ? 1.0 - pow(1.0 - clamp(dot(through, n), 0.0, 1.0), 4.0) : 0.0;
          float cloud = kFbm(vec3(through.xz * 1.6 / max(through.y, 0.2), 2.0));
          vec3 sky = mix(vec3(0.34, 0.5, 0.56), vec3(1.25, 1.35, 1.3), smoothstep(0.35, 0.75, cloud)) * (0.7 + 0.8 * pow(clamp(through.y, 0.0, 1.0), 3.0));
          vec3 c = mix(water_, sky, open);
          gl_FragColor = vec4(mix(c, uSide, 1.0 - exp(-length(vAt - cameraPosition) * 0.035)), 1.0);
        }`,
    }));
    root.add(lid);
    // Air that the drop takes down with it.
    const N = 420, rng = random(9), film = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: sea.uniforms,
      vertexShader: 'varying vec3 vN, vV; void main() { vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * mat3(instanceMatrix) * normal); vV = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
      fragmentShader: 'uniform vec3 uUp; varying vec3 vN, vV; void main() { vec3 n = normalize(vN); float rim = pow(1.0 - abs(dot(n, normalize(vV))), 2.2), top = pow(max(dot(n, normalize(vec3(0.2, 1.0, 0.35))), 0.0), 18.0); gl_FragColor = vec4(uUp * (0.5 + 1.4 * rim) + top * 2.2, 0.1 + 0.8 * rim + top); }' });
    const bubbles = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 20, 14), film, N), m = new THREE.Matrix4(), kinds = Array.from({ length: N }, () => ({ a: rng.range(0, 6.28), out: rng() ** 0.7, deep: rng.range(0.25, 1), size: 0.008 + 0.05 * rng() ** 5, phase: rng.range(0, 6.28), late: rng() * 0.35 }));
    bubbles.frustumCulled = false;
    root.add(bubbles);
    const view = (t: number): View => { const sink = smooth(1.3, 5, t), y = -1.15 - 0.12 * t - 9.5 * sink ** 1.5; return { position: [0.5 * Math.sin(t * 0.4) - 0.6, y, 3.4 - 0.2 * t], target: [mix(-0.3, -0.6, sink), y + mix(1.05, 1.6, sink), mix(0, -1.2, sink)], fov: mix(46, 42, sink), aperture: 0.012 }; };
    return {
      update(t) {
        kinds.forEach(({ a, out, deep, size, phase, late }, i) => {
          const s = t - HIT - late, down = 1.9 * deep * (1 - Math.exp(-Math.max(0, s) * 4)), up = 0.42 * (0.5 + 12 * size) * Math.max(0, s - 0.3), y = -down + up, spread = (0.08 + 0.55 * out * down) * (1 + 0.25 * Math.max(0, s));
          const there = s > 0 && y < -0.03 ? size : 1e-5;
          m.compose(new THREE.Vector3(Math.cos(a) * spread + 0.04 * Math.sin(s * 6 + phase), Math.min(y, -0.03), Math.sin(a) * spread + 0.04 * Math.cos(s * 5 + phase)), new THREE.Quaternion(), new THREE.Vector3(there, there * (1 - 0.18 * Math.sin(s * 9 + phase)), there));
          bubbles.setMatrixAt(i, m);
        });
        bubbles.instanceMatrix.needsUpdate = true;
        sea.follow(view(t).position);
        lid.position.y = 0;
      },
      camera: view,
    };
  },

  // ---- the kelp forest ----
  async kelp(ctx) {
    const { root } = ctx, sea = await water(ctx, { up: '#c9e8a0', side: '#1d6a5c', down: '#04211f', haze: 0.052, sun: 1.1, rays: 1.5, motes: 1300, fill: 1.1 });
    const sun = new THREE.DirectionalLight('#eaf7c4', 3.4);
    sun.position.set(3, 24, -7); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 18, bottom: -18, near: 1, far: 60 }); sun.shadow.normalBias = 0.05;
    root.add(sun);
    const sway = (shader: { vertexShader: string }) => { shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 stand = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; float lift = position.y / 15.0;
      transformed.x += (0.9 * sin(uTime * 0.55 + position.y * 0.22 + stand.x * 0.35) + 0.5) * lift * lift * 2.0 + 0.09 * sin(uTime * 1.5 + position.y * 1.7 + position.x * 4.0) * length(position.xz);
      transformed.z += 0.7 * sin(uTime * 0.43 + position.y * 0.2 + stand.z * 0.4) * lift * lift * 2.0;`); };
    const rng = random(12), plants = Array.from({ length: 86 }, () => { let x = 0, z = 0; do { x = rng.range(-17, 17); z = rng.range(-30, 4); } while (Math.abs(x - 0.4) < 1.7 + Math.max(0, z + 4) * 0.35 || (z > -5 && Math.abs(x) < 3.1)); return { at: [x, floor(x, z) - 0.1, z] as V3, turn: rng.range(0, 6.28), size: rng.range(0.85, 1.2) }; });
    for (const seed of [1, 2, 3]) {
      const mine = plants.filter((_, i) => i % 3 === seed - 1);
      kelp(seed).toObject((f) => { const m = standardMaterial(f) as THREE.MeshPhysicalMaterial; m.roughness = 0.45; return wet(m, ctx, 0.8, (shader) => { sway(shader); shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `outgoingLight += diffuseColor.rgb * vec3(0.85, 1.0, 0.35) * 0.55 * smoothstep(0.0, 12.0, vSea.y);\n#include <opaque_fragment>`); }); }).traverse((o) => {
        const part = o as THREE.Mesh;
        if (!part.isMesh) return;
        const many = new THREE.InstancedMesh(part.geometry, part.material, mine.length);
        mine.forEach(({ at, turn, size }, i) => many.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3(size, size, size))));
        many.frustumCulled = false; many.castShadow = many.receiveShadow = true;
        root.add(many);
      });
    }
    const bed = new THREE.PlaneGeometry(80, 80, 200, 200).rotateX(-Math.PI / 2), p = bed.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setY(i, floor(p.getX(i), p.getZ(i)));
    bed.computeVertexNormals();
    const sand = new THREE.Mesh(bed, wet(new THREE.MeshStandardMaterial({ color: '#8d8a62', roughness: 0.95 }), ctx, 1.1));
    sand.receiveShadow = true;
    root.add(sand);
    // A school that turns as one.
    const FISH = 340, school = fish().toObject((f) => { const m = standardMaterial(f) as THREE.MeshPhysicalMaterial; return wet(m, ctx, 0.5, (shader) => { shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
      float own = instanceMatrix[3].x * 3.1 + instanceMatrix[3].y * 7.7; transformed.z += 0.085 * sin(uTime * 11.0 + position.x * 5.5 + own) * smoothstep(0.35, -0.6, position.x);`); }); });
    const swarm: THREE.InstancedMesh[] = [];
    school.traverse((o) => { const part = o as THREE.Mesh; if (part.isMesh) { const many = new THREE.InstancedMesh(part.geometry, part.material, FISH); many.frustumCulled = false; many.castShadow = true; root.add(many); swarm.push(many); } });
    const each = Array.from({ length: FISH }, () => ({ lag: rng.range(-1, 1), side: rng.range(-1, 1) * rng() ** 0.4, up: rng.range(-1, 1) * rng() ** 0.4, wander: rng.range(0, 6.28), size: rng.range(0.62, 0.95) }));
    const path = (s: number): V3 => { const a = s * 0.62 - 1.2; return [0.4 + 5.2 * Math.cos(a), 6.0 + 1.0 * Math.sin(a * 1.7 + 1), -6.4 + 3.4 * Math.sin(a)]; };
    const view = (t: number): View => ({ position: [mix(-0.5, 0.7, t / 7), 9.2 - 0.72 * t - 5.5 * smooth(5.6, 7.4, t) ** 2, mix(5.6, 2.2, t / 7)], target: [mix(0.1, 0.5, t / 7), mix(9.0, 5.8, smooth(0, 6.2, t)) - 9 * smooth(5.6, 7.4, t) ** 2, -7], fov: 40, aperture: 0.02 });
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), nose = new THREE.Vector3(1, 0, 0);
    return {
      update(t) {
        each.forEach(({ lag, side, up, wander, size }, i) => {
          const s = t + lag * 1.15, a = path(s), b = path(s + 0.08), way = new THREE.Vector3(b[0] - a[0], (b[1] - a[1]) * 0.7, b[2] - a[2]).normalize(), across = new THREE.Vector3(-way.z, 0, way.x);
          const at = new THREE.Vector3(...a).addScaledVector(across, side * 1.35 + 0.14 * Math.sin(t * 1.4 + wander)).add(new THREE.Vector3(0, up * 1.0 + 0.1 * Math.sin(t * 1.1 + wander * 2), 0));
          m.compose(at, q.setFromUnitVectors(nose, way), new THREE.Vector3(size, size, size));
          for (const many of swarm) many.setMatrixAt(i, m);
        });
        for (const many of swarm) many.instanceMatrix.needsUpdate = true;
        sea.follow(view(t).position);
      },
      camera: view,
      look: (t) => ({ exposure: -1.6 * smooth(5.9, 7.4, t) }),
    };
  },

  // ---- where the light ends, and something else begins to shine ----
  async jelly(ctx) {
    const { root } = ctx, sea = await water(ctx, { up: '#123a63', side: '#04111f', down: '#01040a', haze: 0.045, sun: 0.25, rays: 0.28, motes: 1500, tint: '#7fb7dd', fill: 0.4 });
    const rng = random(21);
    const profile = Array.from({ length: 41 }, (_, i) => bell(i / 40)), SIDES = 96;
    const geometry = new THREE.BufferGeometry(), position: number[] = [], share: number[] = [], index: number[] = [];
    for (let j = 0; j <= SIDES; j++) for (let i = 0; i <= 40; i++) { const a = (j / SIDES) * Math.PI * 2, [r, y] = profile[i]!; position.push(Math.cos(a) * r, y, Math.sin(a) * r); share.push(j / SIDES, i / 40); if (j < SIDES && i < 40) { const k = j * 41 + i; index.push(k, k + 41, k + 1, k + 1, k + 41, k + 42); } }
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); geometry.setAttribute('uv', new THREE.Float32BufferAttribute(share, 2)); geometry.setIndex(index); geometry.computeVertexNormals();
    /** Ribbons that hang from the rim (thin) or from the middle (broad and frilled). */
    const ribbons = (count: number, steps: number) => { const g = new THREE.BufferGeometry(), at: number[] = [], tri: number[] = []; for (let k = 0; k < count; k++) for (let i = 0; i <= steps; i++) for (const s of [-1, 1]) { at.push(k / count, i / steps, s); if (i < steps && s === 1) { const n = (k * (steps + 1) + i) * 2; tri.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); } } g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setIndex(tri); return g; };
    const thin = ribbons(34, 60), broad = ribbons(6, 70);
    // The beat: a squeeze that runs from the crown to the rim, and a slower opening.
    const beatGLSL = /* glsl */ `uniform float uTime, uPhase, uRate; float squeeze(float v) { float p = fract(uTime * uRate + uPhase - v * 0.12); return p < 0.3 ? smoothstep(0.0, 0.3, p) : 1.0 - smoothstep(0.3, 1.0, p); }`;
    const kinds = [
      { at: [1.55, 0.2, 0], size: 1.22, tone: '#ff7a55', edge: '#ffd2a8', rate: 0.42, rise: 0.2 },
      { at: [-4.6, 1.9, -5.5], size: 0.9, tone: '#3f8fff', edge: '#a8d8ff', rate: 0.5, rise: 0.16 }, { at: [5.6, -1.6, -5], size: 1.0, tone: '#3a7dff', edge: '#9fe0ff', rate: 0.46, rise: 0.22 },
      { at: [-1.6, -2.4, -8], size: 1.05, tone: '#4a6cff', edge: '#b9c8ff', rate: 0.4, rise: 0.24 }, { at: [3.2, 3.3, -9.5], size: 0.95, tone: '#2f9be0', edge: '#9ff0ff', rate: 0.52, rise: 0.15 }, { at: [-7.5, -1.2, -12], size: 1.2, tone: '#3f74e8', edge: '#a8c8ff', rate: 0.44, rise: 0.2 },
      { at: [8.5, 2.2, -13], size: 1.1, tone: '#4a80ff', edge: '#a0d0ff', rate: 0.48, rise: 0.18 }, { at: [0.6, 5.4, -15], size: 1.2, tone: '#3a68d8', edge: '#90c0ff', rate: 0.41, rise: 0.2 },
    ] as const;
    const all = kinds.map(({ at, size, tone, edge, rate, rise }, i) => {
      const own = { ...sea.uniforms, uPhase: { value: i * 0.37 }, uRate: { value: rate }, uTone: { value: new THREE.Color(tone) }, uEdge: { value: new THREE.Color(edge) }, uFar: { value: Math.exp(at[2] * 0.085) } };
      const skin = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: own,
        vertexShader: /* glsl */ `varying vec2 vUv; varying vec3 vN, vV; ${beatGLSL}
          void main() { vUv = uv; float s = squeeze(uv.y), low = smoothstep(0.25, 1.0, uv.y); vec3 p = position; p.xz *= 1.0 - 0.3 * s * low + 0.05 * (1.0 - s) * low; p.y += 0.1 * s * (1.0 - uv.y) - 0.16 * s * low;
            p += normal * 0.02 * sin(uv.x * 6.2831853 * 16.0) * low; vec4 q = modelViewMatrix * vec4(p, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-q.xyz); gl_Position = projectionMatrix * q; }`,
        fragmentShader: /* glsl */ `uniform vec3 uTone, uEdge; uniform float uFar; varying vec2 vUv; varying vec3 vN, vV; ${noiseGLSL}
          void main() {
            float facing = abs(dot(normalize(vN), normalize(vV))), rim = pow(1.0 - facing, 2.0);
            float canal = pow(abs(cos(vUv.x * 3.14159265 * 16.0)), 60.0) * smoothstep(0.12, 0.3, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
            float gut = smoothstep(0.42, 0.1, vUv.y) * (0.6 + 0.6 * kNoise(vec3(vUv.x * 14.0, vUv.y * 9.0, 2.0))), veil = 0.5 + 0.7 * kFbm(vec3(vUv.x * 22.0, vUv.y * 5.0, 4.0));
            float beads = smoothstep(0.955, 0.985, vUv.y) * pow(abs(sin(vUv.x * 3.14159265 * 34.0)), 6.0);
            vec3 c = uTone * (0.1 * veil + 0.5 * rim + 0.42 * gut) + uEdge * (0.55 * pow(rim, 2.5) + 0.3 * canal + 2.4 * beads);
            gl_FragColor = vec4(c * uFar, 1.0);
          }` });
      const strands = (wide: boolean) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: own,
        vertexShader: /* glsl */ `varying float vS, vEdge, vK; ${beatGLSL} ${noiseGLSL}
          vec3 along(float k, float s) {
            float a = k * 6.2831853, r = ${wide ? '0.16' : `${profile[40]![0].toFixed(3)} * (0.98 - 0.3 * squeeze(1.0))`}, len = ${wide ? '2.4 + 0.5 * sin(k * 40.0)' : '3.4 + 1.8 * sin(k * 71.0)'};
            float slow = uTime * uRate * 6.2831853, lag = slow - s * ${wide ? '5.0' : '6.5'} + k * 9.0;
            vec3 p = vec3(cos(a) * r, ${wide ? '0.28' : `${profile[40]![1].toFixed(3)} - 0.16 * squeeze(1.0)`}, sin(a) * r);
            p.y -= len * s * (1.0 + 0.06 * sin(lag));
            p.xz += vec2(cos(a), sin(a)) * ${wide ? '0.18' : '0.3'} * s * (1.0 + 0.7 * sin(lag)) + ${wide ? '0.16' : '0.24'} * s * vec2(sin(lag * 0.7 + a), cos(lag * 0.6 + a * 2.0));
            return p;
          }
          void main() {
            float k = position.x, s = position.y, side = position.z; vK = k; vS = s; vEdge = side;
            vec4 p = modelViewMatrix * vec4(along(k, s), 1.0), next = modelViewMatrix * vec4(along(k, s + 0.01), 1.0);
            vec2 way = normalize(next.xy - p.xy + 1e-5);
            float width = ${wide ? '0.13 * (1.0 - 0.75 * s) * (0.8 + 0.45 * sin(s * 46.0 + k * 20.0 + uTime))' : '0.011 * (1.0 - 0.7 * s)'};
            p.xy += vec2(-way.y, way.x) * side * width; gl_Position = projectionMatrix * p;
          }`,
        fragmentShader: `uniform vec3 uTone, uEdge; uniform float uFar; varying float vS, vEdge, vK; void main() { float e = ${wide ? '0.25 + 0.75 * vEdge * vEdge' : '1.0 - 0.5 * abs(vEdge)'}; gl_FragColor = vec4(mix(uEdge, uTone, 0.35 + 0.5 * vS) * e * ${wide ? '0.34' : '0.62'} * pow(1.0 - vS, 0.9) * uFar, 1.0); }` });
      const group = new THREE.Group();
      for (const [g, mat] of [[geometry, skin], [thin, strands(false)], [broad, strands(true)]] as const) { const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; group.add(mesh); }
      group.scale.setScalar(size);
      root.add(group);
      return { group, at, rise, rate, phase: i * 0.37, tilt: rng.range(-0.2, 0.2) };
    });
    const view = (t: number): View => ({ position: [mix(-0.9, 0.5, t / 7), mix(1.0, -0.4, t / 7) - 7 * smooth(5.6, 7.4, t) ** 2, mix(8.6, 6.6, smooth(0, 6, t))], target: [mix(-0.4, 0.1, t / 7), mix(0.2, -0.5, t / 7) - 9 * smooth(5.6, 7.4, t) ** 2, 0], fov: 38, aperture: 0.03 });
    return {
      update(t) {
        for (const { group, at, rise, rate, phase, tilt } of all) {
          // It climbs with each beat and sinks a little between two.
          const p = t * rate + phase, beat = 0.1 * Math.sin((p - 0.2) * Math.PI * 2);
          group.position.set(at[0] + 0.2 * Math.sin(t * 0.3 + phase * 9), at[1] + rise * t + beat, at[2]);
          group.rotation.set(tilt + 0.06 * Math.sin(t * 0.5 + phase * 5), t * 0.05, -tilt * 0.8 + 0.05 * Math.cos(t * 0.45));
        }
        sea.follow(view(t).position);
      },
      camera: view,
    };
  },

  // ---- the floor: black smokers, and life that never sees the sun ----
  async vent(ctx) {
    const { root } = ctx, sea = await water(ctx, { up: '#04101a', side: '#02070d', down: '#010306', haze: 0.055, motes: 900, tint: '#8a7f78', fill: 0.5 });
    const crust = new THREE.MeshPhysicalMaterial({ color: '#57504a', roughness: 0.85, clearcoat: 0.12 });
    crust.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt; ${noiseGLSL}`).replace('#include <color_fragment>', `#include <color_fragment>
        float rust = smoothstep(0.48, 0.66, kFbm(vAt * 1.9)), pale = smoothstep(0.56, 0.72, kFbm(vAt * 3.3 + 8.0));
        diffuseColor.rgb = mix(mix(diffuseColor.rgb * (0.45 + 0.9 * kNoise(vAt * 7.0)), vec3(0.3, 0.115, 0.035), rust * 0.75), vec3(0.62, 0.58, 0.44), pale * 0.6);`);
    };
    const bed = new THREE.PlaneGeometry(70, 60, 260, 220).rotateX(-Math.PI / 2).translate(0, 0, -14), p = bed.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setY(i, floor(p.getX(i), p.getZ(i)));
    bed.computeVertexNormals();
    const ground = new THREE.Mesh(bed, crust);
    ground.receiveShadow = true;
    root.add(ground);
    const stacks = [[1.7, -4.2, 4.3, 0.52, 3], [3.7, -6.6, 5.6, 0.62, 5], [-0.1, -7.6, 3.4, 0.46, 8], [6.4, -4.6, 2.5, 0.42, 11], [-4.8, -10.5, 5.2, 0.6, 14]] as const;
    const mouths = stacks.map(([x, z, height, girth, seed]) => {
      const { form, mouth } = chimney(seed, height, girth), mesh = new THREE.Mesh(normals(form.geometry, 60), crust), y = floor(x, z) - 0.25;
      mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true;
      root.add(mesh);
      const glow = new THREE.PointLight('#ff9a4e', 9, 5.5, 1.6);
      glow.position.set(x + mouth[0], y + mouth[1] + 0.1, z + mouth[2] + 0.3);
      root.add(glow);
      const ember = new THREE.Mesh(new THREE.SphereGeometry(girth * 0.24, 24, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff7a2a').multiplyScalar(3.4) }));
      ember.position.set(x + mouth[0], y + mouth[1] - girth * 0.34, z + mouth[2]);
      root.add(ember);
      return { at: new THREE.Vector3(x + mouth[0], y + mouth[1], z + mouth[2]), glow, girth };
    });
    // The lamp of whoever is looking.
    const lamp = new THREE.SpotLight('#cfe6ff', 260, 30, 0.55, 0.8, 1.5);
    lamp.castShadow = true; lamp.shadow.mapSize.set(2048, 2048); lamp.shadow.normalBias = 0.03;
    ctx.soften(lamp, 0.15);
    root.add(lamp, lamp.target);
    for (const [x, z, seed, size] of [[0.35, -2.9, 1, 1.05], [1.1, -2.3, 2, 0.9], [2.9, -3.1, 3, 1.1], [-0.7, -3.7, 4, 0.95], [4.4, -3.6, 5, 1.0], [3.7, -2.4, 6, 0.8]] as const) { const o = add(ctx, worms(seed)); o.position.set(x, floor(x, z) - 0.06, z); o.scale.setScalar(size); o.traverse((c) => { c.castShadow = c.receiveShadow = true; }); }
    root.add(particles(ctx, {
      count: 1500, shape: 'smoke', soft: 0.5, uniforms: { uMouths: { value: mouths.map(({ at }) => at) }, uGirth: { value: mouths.map(({ girth }) => girth) } }, light: { from: [-0.3, -0.9, 0.4], color: '#ffb58a', intensity: 0.16, fill: '#565d6b' },
      motion: /* glsl */ `uniform vec3 uMouths[5]; uniform float uGirth[5];
        void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
          int k = int(floor(b.x * 4.999)); float life = 3.4, age = mod(t + a.x * life, life), u = age / life, g = uGirth[k];
          float high = 2.1 * age - 0.16 * age * age;
          p = uMouths[k] + vec3((a.y - 0.5) * g * 0.35, high, (a.z - 0.5) * g * 0.35);
          p += (kCurl(vec3(p.x * 0.8, p.y * 0.7 - t * 0.9, p.z * 0.8)) * 0.42 + vec3(0.3, 0.0, 0.0) * u) * u * 1.6;
          size = g * (0.3 + 2.1 * u); color = vec4(mix(vec3(0.9, 0.42, 0.17), vec3(0.2, 0.21, 0.25), smoothstep(0.0, 0.14, u)), 0.75 * smoothstep(0.0, 0.04, u) * pow(1.0 - u, 1.3)); angle = b.y * 6.3 + age * (b.z - 0.5) * 1.6;
        }`,
    }));
    root.add(particles(ctx, {
      count: 380, shape: 'spark', uniforms: { uMouths: { value: mouths.map(({ at }) => at) } },
      motion: /* glsl */ `uniform vec3 uMouths[5];
        void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
          int k = int(floor(b.x * 4.999)); float life = 1.1 + b.y, age = mod(t + a.x * life, life), u = age / life;
          p = uMouths[k] + vec3((a.y - 0.5) * 0.24, 1.9 * age, (a.z - 0.5) * 0.24); p += kCurl(p * 1.3 + vec3(0.0, -t * 0.8, 0.0)) * 0.36 * u;
          size = 0.012 * (1.0 - u) + 0.004; color = vec4(vec3(1.0, 0.42, 0.12) * 5.0 * (1.0 - u), 1.0); angle = 0.0;
        }`,
    }));
    const view = (t: number): View => { const s = smooth(0, 6.5, t); return { position: [mix(-3.4, -1.0, s), mix(5.2, 1.75, s), mix(5.4, 2.6, s)], target: [mix(0.3, 1.0, s), mix(2.0, 1.75, s), -4.4], fov: 40, aperture: 0.028 }; };
    return {
      update(t) {
        mouths.forEach(({ glow }, i) => { glow.intensity = 9 * (0.85 + 0.15 * Math.sin(t * 7 + i * 2) * Math.sin(t * 4.3 + i)); });
        const { position, target } = view(t);
        lamp.position.set(position[0] - 1.2, position[1] + 1.6, position[2]);
        lamp.target.position.set(target[0] - 0.4, target[1] - 1.2, target[2] + 1);
        sea.follow(position);
      },
      camera: view,
    };
  },

  // ---- the living light gathers and writes the name ----
  async title(ctx) {
    const { root, scene } = ctx;
    scene.background = new THREE.Color('#010409');
    const word = (await typeface()).outline('DESCENT', { size: 1.18, spacing: 0.16 }).center(), rng = random(77), box = word.bounds, SIDE = 160, N = SIDE * SIDE;
    const inside = (x: number, y: number) => { let on = false; for (const { outer, holes } of word.loops) for (const loop of [outer, ...(holes ?? [])]) for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) { const [ax, ay] = loop[i]!, [bx, by] = loop[j]!; if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) on = !on; } return on; };
    const goal = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) { let x = 0, y = 0; do { x = rng.range(box.min[0], box.max[0]); y = rng.range(box.min[1], box.max[1]); } while (!inside(x, y)); goal.set([x, y, rng.range(-0.05, 0.05), (x - box.min[0]) / (box.max[0] - box.min[0])], i * 4); }
    const map = new THREE.DataTexture(goal, SIDE, SIDE, THREE.RGBAFormat, THREE.FloatType);
    map.needsUpdate = true;
    root.add(particles(ctx, {
      count: N, shape: 'glow', uniforms: { uGoal: { value: map } },
      motion: /* glsl */ `uniform sampler2D uGoal;
        void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
          vec4 to = texelFetch(uGoal, ivec2(gl_InstanceID % ${SIDE}, gl_InstanceID / ${SIDE}), 0);
          vec3 from = vec3((a.x - 0.5) * 22.0, (a.y - 0.5) * 12.0, (a.z - 0.7) * 12.0);
          float start = 0.7 + to.w * 1.5 + b.x * 0.8, k = smoothstep(0.0, 1.0, (t - start) / 1.7);
          vec3 drift = from + kCurl(from * 0.22 + vec3(0.0, 0.0, t * 0.12)) * 1.5 + vec3(0.0, -0.18 * t, 0.0);
          vec3 whirl = kCurl(mix(from, to.xyz, k) * 0.5 + vec3(t * 0.2)) * sin(k * 3.14159) * 1.6;
          p = mix(drift, to.xyz + 0.012 * sin(t * vec3(1.3, 1.7, 1.1) + b.yzw * 40.0), k) + whirl;
          float here = exp(-3.0 * abs(t - start - 1.7)), blink = 0.72 + 0.28 * sin(t * (2.0 + 3.0 * b.z) + b.w * 50.0);
          size = mix(0.018 + 0.024 * b.w * b.w, 0.0115, k);
          vec3 tone = mix(vec3(0.08, 0.5, 0.75), vec3(0.45, 0.9, 1.0), b.y); tone = mix(tone, vec3(1.0, 0.55, 0.3), step(0.965, b.z));
          color = vec4(tone * blink * mix(0.55, 1.15 + 2.4 * here, k), 1.0); angle = 0.0;
        }`,
    }));
    return { update() {}, camera: (t) => ({ position: [mix(-0.9, 0.4, smooth(0, 8, t)), 0.1, mix(9.4, 8.4, t / 8)], target: [0, -0.12, 0], fov: 34, aperture: 0.03 }) };
  },
};

export default defineWorld<{ place: Place }>(async (ctx, { place }) => PLACES[place](ctx));

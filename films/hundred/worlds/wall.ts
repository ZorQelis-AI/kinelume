// The wall: one screen, then a hundred, each showing the film that was rendered for it (make.mjs lays their frames out).
// One place for all scenes: `from` is the film's second at which a scene begins.
import * as THREE from 'three';
import { form, normals, outline } from 'kinelume/kiln';
import { defineWorld, mirror, shown, shownGLSL, studio } from 'kinelume/world';
import { colours } from '../../../brand/mark';
import { clamp, mix, smooth } from '../../../examples/showcase/worlds/kit';

export const CUE = { change: 4, list: 8, drop: 10, glide: 18, time: 22 } as const;
const COUNT = 100, W = 0.9, H = 1.6, GAP = 0.14, HERO = 7; // New York is on the first screen when the others leave it
const out = (a: number, b: number, x: number) => 1 - (1 - clamp((x - a) / (b - a))) ** 5;

export default defineWorld<{ from: number; vertical: boolean }>(async (ctx, { from, vertical }) => {
  const { root, scene } = ctx;
  scene.background = shown(ctx, colours.ink);
  scene.fog = new THREE.Fog(shown(ctx, colours.ink), 16, 60);
  await ctx.environment(studio([
    { size: [10, 3], intensity: 2.4, position: [0, 12, 8] }, { size: [2, 10], intensity: 2.2, position: [-14, 4, 6], color: '#ffd2b8' }, { size: [2, 10], intensity: 1.6, position: [14, 4, 6] },
  ], { ambient: '#0d0f12' }), { intensity: 0.9 });

  // ---- where the screens stand: a shallow curve around the viewer ----
  const columns = vertical ? 10 : 20, rows = COUNT / columns, radius = vertical ? 15 : 17;
  const heroSlot = vertical ? 4 * columns + 4 : 2 * columns + 10;
  // The hero's city takes the hero's place; the others fill the wall row by row.
  const others = Array.from({ length: COUNT }, (_, i) => i).filter((i) => i !== HERO);
  const cityAt = Array.from({ length: COUNT }, (_, slot) => (slot === heroSlot ? HERO : others[slot < heroSlot ? slot : slot - 1]!));
  const slots = cityAt.map((_, slot) => {
    const c = slot % columns, r = Math.floor(slot / columns), turn = ((c - (heroSlot % columns)) * (W + GAP)) / radius;
    return { at: new THREE.Vector3(Math.sin(turn) * radius, (rows - 1 - r) * (H + GAP) + H / 2 + 0.34, radius * (1 - Math.cos(turn))), turn, far: Math.hypot((c - (heroSlot % columns)) * (W + GAP), (r - Math.floor(heroSlot / columns)) * (H + GAP)) };
  });
  const hero = slots[heroSlot]!;

  // ---- one body and one picture, a hundred times ----
  const body = new THREE.InstancedMesh(normals(outline.rect(W + 0.05, H + 0.05, { round: 0.075 }).extrude(0.07, { bevel: 0.014 }).geometry, 30), new THREE.MeshPhysicalMaterial({ color: '#0b0d10', metalness: 0.4, roughness: 0.32, clearcoat: 0.6 }), COUNT);
  const [rise, stills, first, picks] = await Promise.all(['rise', 'stills', 'first', 'picks'].map((n) => ctx.texture(`assets/${n}.webp`)));
  for (const t of [rise, stills, first, picks]) t!.anisotropy = 8;
  const face = outline.rect(W, H, { round: 0.055 });
  const flat = form.polygon(face.loops[0]!.outer).geometry.clone(), place = flat.getAttribute('position');
  flat.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: place.count }, (_, i) => [place.getX(i) / W + 0.5, place.getY(i) / H + 0.5]).flat(), 2));
  flat.setAttribute('aCity', new THREE.InstancedBufferAttribute(Float32Array.from(cityAt), 1));
  const start = slots.map((s) => CUE.drop - 0.12 + s.far * 0.045);
  flat.setAttribute('aStart', new THREE.InstancedBufferAttribute(Float32Array.from(start), 1));
  flat.setAttribute('aHero', new THREE.InstancedBufferAttribute(Float32Array.from(slots, (_, i) => (i === heroSlot ? 1 : 0)), 1));
  const film = { value: 0 }, dim = { value: 1 };
  const screen = new THREE.InstancedMesh(flat, new THREE.ShaderMaterial({
    uniforms: { uRise: { value: rise }, uStills: { value: stills }, uFirst: { value: first }, uPicks: { value: picks }, uFilm: film, uDim: dim },
    vertexShader: /* glsl */ `
      attribute float aCity, aStart, aHero; varying vec2 vUv; flat varying float vCity, vStart, vHero;
      void main() { vUv = uv; vCity = aCity; vStart = aStart; vHero = aHero; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      ${shownGLSL}
      uniform sampler2D uRise, uStills, uFirst, uPicks; uniform float uFilm, uDim; varying vec2 vUv; flat varying float vCity, vStart, vHero;
      vec3 cell(sampler2D map, vec2 grid, float column, float row, vec2 uv) {
        vec2 inside = clamp(uv, 0.004, 0.996);
        return textureGrad(map, vec2((column + inside.x) / grid.x, 1.0 - (row + 1.0 - inside.y) / grid.y), dFdx(vUv) / grid, dFdy(vUv) / grid).rgb;
      }
      // The frames that were kept: 0 3 6 ... 18, then 24 30 36 45 60 of thirty in a second.
      float kept(float n) { return n < 18.0 ? n / 3.0 : n < 36.0 ? 6.0 + (n - 18.0) / 6.0 : n < 45.0 ? 9.0 + (n - 36.0) / 9.0 : min(10.0 + (n - 45.0) / 15.0, 11.0); }
      vec3 rising(float n, vec2 uv) { return cell(uRise, vec2(60.0, 20.0), mod(vCity, 5.0) * 12.0 + n, floor(vCity / 5.0), uv); }
      vec3 opening(float n, vec2 uv) { return cell(uFirst, vec2(8.0, 5.0), mod(n, 8.0), floor(n / 8.0), uv); }
      vec3 pick(float n, vec2 uv) { return cell(uPicks, vec2(8.0, 1.0), n, 0.0, uv); }
      void main() {
        vec3 c;
        if (vHero > 0.5) {
          if (uFilm < ${CUE.change + 0.9}) {
            // Every frame at first, then fewer: 34 38 42 46 50 56 64 75.
            float f = clamp((uFilm - 0.5) * 30.0, 0.0, 75.0), n = f < 31.0 ? floor(f) : f < 34.0 ? 31.0 + (f - 31.0) / 3.0 : f < 50.0 ? 32.0 + (f - 34.0) / 4.0 : f < 56.0 ? 36.0 + (f - 50.0) / 6.0 : f < 64.0 ? 37.0 + (f - 56.0) / 8.0 : min(38.0 + (f - 64.0) / 11.0, 39.0);
            c = mix(mix(opening(floor(n), vUv), opening(min(floor(n) + 1.0, 39.0), vUv), fract(n)), pick(0.0, vUv), smoothstep(2.9, 3.2, uFilm));
          } else {
            // From here on a new city on every beat: it pushes the last one up and out.
            float beat = (uFilm - ${CUE.change + 1}.0) * 2.0, k = clamp(floor(beat), -1.0, 6.0), p = clamp((beat - k) / 0.62, 0.0, 1.0);
            p = k < 0.0 ? 1.0 : 1.0 - pow(1.0 - p, 4.0);
            c = vUv.y < p ? pick(k + 1.0, vec2(vUv.x, vUv.y + 1.0 - p)) : pick(max(k, 0.0), vec2(vUv.x, vUv.y - p));
          }
        } else {
          float t = uFilm - vStart;
          if (t < 0.0) { gl_FragColor = vec4(vec3(0.004), 1.0); return; }
          float n = kept(t * 30.0);
          vec3 moving = mix(rising(floor(n), vUv), rising(min(floor(n) + 1.0, 11.0), vUv), fract(n));
          c = mix(moving, cell(uStills, vec2(20.0, 5.0), mod(vCity, 20.0), floor(vCity / 20.0), vUv), smoothstep(1.4, 2.0, t));
        }
        gl_FragColor = vec4(kShown(c * uDim), 1.0);
      }`,
  }), COUNT);
  body.frustumCulled = screen.frustumCulled = false;
  root.add(body, screen);
  const floor = mirror(ctx, { size: 90, strength: 0.55, blur: 0.12, scale: 0.5 });
  floor.visible = !vertical;
  root.add(floor);
  const lamp = new THREE.PointLight('#ffb98a', 5, 9, 1.6);
  root.add(lamp);

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  return {
    update(t) {
      const T = from + t;
      film.value = T;
      dim.value = 1 - 0.93 * smooth(CUE.time - 0.1, CUE.time + 0.6, T);
      slots.forEach((s, i) => {
        // They wait behind the first one, and fan out to their places when the drop comes, near ones first.
        const go = i === heroSlot ? 1 : out(CUE.drop + s.far * 0.05, CUE.drop + 1.5 + s.far * 0.05, T);
        p.lerpVectors(hero.at, s.at, go);
        if (i !== heroSlot) p.z -= (1 - go) * (0.12 + i * 0.012);
        q.setFromAxisAngle(up, -s.turn * go);
        const there = i === heroSlot || T >= CUE.drop;
        m.compose(p, q, there ? one : new THREE.Vector3(1e-4, 1e-4, 1e-4));
        body.setMatrixAt(i, m);
        m.compose(p.add(new THREE.Vector3(0, 0, 0.05).applyQuaternion(q)), q, there ? one : new THREE.Vector3(1e-4, 1e-4, 1e-4));
        screen.setMatrixAt(i, m);
      });
      body.instanceMatrix.needsUpdate = screen.instanceMatrix.needsUpdate = true;
      lamp.position.set(hero.at.x - 1.6, hero.at.y + 1.2, 1.4);
    },
    camera(t) {
      const T = from + t, h = hero.at, wallY = (rows * (H + GAP)) / 2 + 0.3;
      if (T >= CUE.glide && T < CUE.time) {
        // Along the wall, close enough to read the names.
        const u = (T - CUE.glide) / (CUE.time - CUE.glide), x = vertical ? mix(-2.6, 1.2, u) : mix(-6.4, 3.4, u), y = vertical ? mix(11.5, 8.6, u) : mix(4.6, 4.0, u);
        const angle = x / radius, z = radius * (1 - Math.cos(angle)), ahead = vertical ? 1.5 : 2.3, r = vertical ? 4.6 : 3.6;
        return { position: [x, y, z + r], target: [x + ahead, y - 0.15, z + 0.35], fov: vertical ? 46 : 36, aperture: 0.035 };
      }
      const back = T < CUE.drop ? 0 : out(CUE.drop - 0.1, CUE.drop + 2.6, T), drift = (T - CUE.drop) * 0.05;
      const near = vertical ? 4.5 - 0.25 * smooth(0, 10, T) : 3.7 - 0.25 * smooth(0, 10, T), far = (vertical ? 28.5 : 21.6) - drift;
      // The first screen stands beside the words (wide) or under them (tall).
      const aside = vertical ? 0 : -1.05, lift = vertical ? 0.54 : 0, sway = 0.5 * Math.sin(T * 0.35) * (1 - back);
      const target: [number, number, number] = [mix(h.x + aside, vertical ? 0.5 : -0.5, back), mix(h.y + lift, vertical ? wallY : wallY + 1.35, back), 0];
      return { position: [target[0] + sway + mix(vertical ? 0.5 : 0.9, 0, back), target[1] + mix(0.12, vertical ? 0 : -1.2, back), mix(near, far, back)], target, fov: mix(30, 36, back), aperture: mix(0.02, 0.02, back) };
    },
  };
});

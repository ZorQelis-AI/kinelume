// A machine of tuned bars on a wall. Marbles fall through it, and every bounce is a note of ../tune.ts.
// One take: `from` is the film's second at which a scene begins.
import * as THREE from 'three';
import { finish, form, model, outline, part } from 'kinelume/kiln';
import { defineWorld, shown, shownGLSL, studio } from 'kinelume/world';
import { colours } from '../../../brand/mark';
import { clamp, mix, smooth, workshop } from '../../../examples/showcase/worlds/kit';
import { BEAT, FIRST, LANES, RADIUS, THICK, marble, second, type Lane } from '../tune';

const Z = 0.62;
/** The room goes dark here, in beats. */
export const DARK = 32;
const HEAT = ['#ffd9a0', '#ffb066', '#ff8a45', '#ff5a2b', '#ff3d20'].map((c) => new THREE.Color(c));

export default defineWorld<{ from: number }>(async (ctx, { from }) => {
  const { root, scene } = ctx, day = shown(ctx, colours.flare), night = shown(ctx, '#0e1013');
  scene.background = new THREE.Color();
  await ctx.environment(studio([
    { size: [8, 14], intensity: 2.6, position: [-9, 8, 12] }, { size: [5, 12], intensity: 1.6, position: [11, 2, 10] }, { size: [14, 3], intensity: 3, position: [0, 16, 8] },
  ], { ambient: '#a8837a' }), { intensity: 0.85 });
  const build = workshop();
  const porcelain = finish.enamel('#fbf8f1', { coat: 0.6, rough: 0.34, name: 'porcelain' }), ink = finish.enamel(colours.ink, { coat: 0.5, rough: 0.4, name: 'ink' });

  // ---- wall ----
  const key = new THREE.DirectionalLight('#fff3e4', 2.5);
  key.position.set(-6, 11, 15);
  key.castShadow = true;
  key.shadow.mapSize.set(4096, 4096);
  Object.assign(key.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 1, far: 50 });
  key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02;
  ctx.soften(key, 0.7);
  root.add(key, key.target);
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), new THREE.ShadowMaterial({ color: '#6d1404', opacity: 0.42 }));
  shade.receiveShadow = true;
  root.add(shade);

  // ---- bars, each its own object, since each is struck by itself ----
  const lanes = LANES.map((lane, l) => {
    const hits = lane.bars.map((bar) => lane.entries.map((e) => second(e + bar.beat)));
    const bars = lane.bars.map((bar, i) => {
      const plate = outline.rect(bar.length, 0.56, { round: 0.085 }).extrude(THICK, { bevel: 0.035, bevelSegments: 5 }).rotate(90);
      const object = build(model({ plate: part(plate, porcelain) }));
      const face = (object.getObjectByName('plate') as THREE.Mesh);
      const own = (face.material as THREE.MeshPhysicalMaterial).clone();
      face.material = own;
      const tone = new THREE.Color().copy(HEAT[Math.min(4, Math.floor(((78 - bar.pitch) / 29) * 5))]!);
      object.position.set(bar.center[0], bar.center[1], Z);
      object.rotation.z = (bar.tilt * Math.PI) / 180;
      root.add(object);
      // One slim arm holds it off the wall, hidden behind it.
      const pegs = build(model({ arm: part(form.box(bar.length * 0.34, 0.07, Z, { bevel: 0.012 }).move(0, 0, -Z / 2), ink) }));
      pegs.position.copy(object.position); pegs.rotation.copy(object.rotation);
      root.add(pegs);
      return { object, own, tone, home: object.position.clone(), hits: hits[i]!, normal: new THREE.Vector3(-Math.sin((bar.tilt * Math.PI) / 180), Math.cos((bar.tilt * Math.PI) / 180), 0) };
    });
    // The pipe that lets the marbles go, and the box that takes them.
    const [sx, sy] = lane.from, side = l ? 1 : -1, top = sy + (30 * BEAT * BEAT) / 2 + 0.24;
    const ring = outline.ring(0.36, 0.27), way: [number, number, number][] = [];
    for (let i = 0; i <= 24; i++) { const a = (i / 24) * (Math.PI / 2) * 0.86; way.push([sx + side * 1.4 * (1 - Math.cos(a)), top + 1.4 * Math.sin(a), Z]); }
    way.push([way.at(-1)![0] + side * 6, way.at(-1)![1] + 1.4, Z]);
    const [ex, ey] = lane.to;
    root.add(build(model({
      pipe: part(form.sweep(ring, way), porcelain),
      box: part(form.box(1.7, 1.1, 1.05, { bevel: 0.05 }).subtract(form.box(1.46, 1.1, 0.81).move(0, 0.14, 0)).move(ex, ey - 0.35, Z), ink),
    })));
    return { lane, bars };
  });

  // ---- light that a struck bar throws on the wall, in the dark ----
  const halos = lanes.flatMap(({ bars, lane }) => bars.map((bar, i) => ({ bar, size: 2.6 + lane.bars[i]!.length })));
  const halo = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vUv; varying vec3 vTone; void main() { vUv = uv - 0.5; vTone = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 vUv; varying vec3 vTone; void main() { float d = length(vUv) * 2.0; gl_FragColor = vec4(vTone * pow(max(0.0, 1.0 - d), 2.4), 1.0); }',
  }), halos.length);
  halos.forEach(({ bar, size }, i) => { halo.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(bar.home.x, bar.home.y, 0.02), new THREE.Quaternion(), new THREE.Vector3(size * 1.5, size * 1.5, 1))); halo.setColorAt(i, new THREE.Color(0)); });
  halo.frustumCulled = false;
  root.add(halo);

  // ---- marbles, and the light they leave behind them ----
  const all = lanes.flatMap(({ lane }) => lane.entries.map((entry) => ({ lane, entry })));
  const glass = new THREE.MeshPhysicalMaterial({ color: '#0d0f13', roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.05, emissive: '#ffd39a', emissiveIntensity: 0 });
  const balls = all.map(() => { const b = new THREE.Mesh(new THREE.SphereGeometry(RADIUS, 48, 32), glass); b.castShadow = true; root.add(b); return b; });
  const TAIL = 64, tail = new THREE.InstancedMesh(new THREE.SphereGeometry(RADIUS * 0.8, 16, 12), new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), all.length * TAIL);
  tail.frustumCulled = false;
  for (let i = 0; i < tail.count; i++) tail.setColorAt(i, new THREE.Color(0));
  root.add(tail);

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  return {
    update(t) {
      const T = from + t, B = (T - FIRST) / BEAT, dark = smooth(DARK - 0.15, DARK + 0.35, B);
      (scene.background as THREE.Color).lerpColors(day, night, dark);
      key.intensity = 2.5 * (1 - 0.985 * dark);
      scene.environmentIntensity = 0.85 * (1 - 0.9 * dark);
      shade.material.opacity = 0.42 * (1 - dark);
      let n = 0;
      for (const { bars } of lanes) for (const bar of bars) {
        let kick = 0, glow = 0;
        for (const hit of bar.hits) if (T >= hit) { const d = T - hit; if (d < 3) { kick += Math.exp(-d * 9) * Math.cos(d * 46); glow += Math.exp(-d * 2.6); } }
        bar.object.position.copy(bar.home).addScaledVector(bar.normal, -0.055 * kick);
        bar.own.emissive.copy(bar.tone);
        bar.own.emissiveIntensity = dark * 1.5 * glow + (1 - dark) * 0.22 * glow;
        halo.setColorAt(n++, c.copy(bar.tone).multiplyScalar(dark * 0.34 * glow));
      }
      halo.instanceColor!.needsUpdate = true;
      glass.emissiveIntensity = 5 * dark;
      all.forEach(({ lane, entry }, i) => {
        const at = marble(lane, B - entry), ball = balls[i]!;
        ball.visible = !!at;
        if (at) { ball.position.set(at[0], at[1], Z); ball.rotation.z = -at[0] * 4; }
        for (let k = 0; k < TAIL; k++) {
          const past = dark > 0 ? marble(lane, B - entry - 0.02 - k * 0.0145) : null, w = 1 - k / TAIL;
          m.compose(v.set(past?.[0] ?? 0, past?.[1] ?? 0, Z), q.identity(), s.setScalar(past ? w : 1e-4));
          tail.setMatrixAt(i * TAIL + k, m);
          tail.setColorAt(i * TAIL + k, c.set('#ff7a35').multiplyScalar(0.15 * w * w * dark));
        }
      });
      tail.instanceMatrix.needsUpdate = tail.instanceColor!.needsUpdate = true;
    },
    camera: (t) => view((from + t - FIRST) / BEAT),
  };
});

/** Where a marble is on average around a beat: a hand-held eye does not follow every hop. */
function follow(lane: Lane, beat: number, width = 1.3): [number, number] {
  let x = 0, y = 0, n = 0;
  for (let i = -12; i <= 12; i++) {
    const w = 1 + Math.cos((i / 13) * Math.PI), p = marble(lane, clamp(beat + (i / 12) * width, -0.6, lane.beats - 0.02))!;
    x += p[0] * w; y += p[1] * w; n += w;
  }
  return [x / n, y / n];
}

function view(B: number) {
  const [high, low] = LANES as [Lane, Lane];
  const near = follow(high, B), back = smooth(13.6, 17.6, B);
  // Dark: in again, down with the last two marbles, between the lanes.
  const a = follow(high, B - 32), b = follow(low, B - 32), again = smooth(35, 39.5, B);
  let x = mix(near[0] + 0.15, 0.1, back), y = mix(near[1] + 0.7, 0.35, back), r = mix(12.6 - 0.1 * B, 33.4 - 0.1 * (B - 16), back);
  x = mix(x, (a[0] + b[0]) / 2, again); y = mix(y, (a[1] + b[1]) / 2 + 0.5, again); r = mix(r, 19.5, again);
  const turn = ((mix(24, -9, back) + mix(0, 16, again) + Math.sin(B * 0.22) * 3) * Math.PI) / 180;
  return { target: [x, y, 0.3] as [number, number, number], position: [x + Math.sin(turn) * r, y + mix(1.1, -0.6, back), 0.3 + Math.cos(turn) * r] as [number, number, number], fov: 33, aperture: mix(0.05, 0.03, back) };
}

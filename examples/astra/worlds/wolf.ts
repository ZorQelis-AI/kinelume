// The wolf's skeleton, its gaits and its fur. A pose is worked out from a phase alone: where each paw is (still on the
// ground while it pushes, folded while it swings), then how the leg above it must bend.
import * as THREE from 'three';
import { normals } from 'kinelume/kiln';
import { noiseGLSL } from 'kinelume/world';
import { REST, SIDE, body, shade } from '../models/wolf';

type P = [x: number, y: number];
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const soft = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const rest = (n: keyof typeof REST): P => [REST[n][0], REST[n][1]];
const turned = ([x, y]: P, a: number): P => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
const plus = (a: P, b: P): P => [a[0] + b[0], a[1] + b[1]], minus = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
const RAD = Math.PI / 180;

/** Bones as segments of the resting body: from, to, thickness, and which side they belong to. */
const FRONT = [['shoulder', 'elbow', 0.085], ['elbow', 'wrist', 0.045], ['wrist', 'paw', 0.032], ['paw', 'toe', 0.03]] as const;
const HIND = [['hip', 'knee', 0.11], ['knee', 'hock', 0.05], ['hock', 'heel', 0.031], ['heel', 'tip', 0.03]] as const;
const BONES: { a: P; b: P; r: number; side: number }[] = [
  { a: rest('back'), b: rest('rump'), r: 0.14, side: 0 }, { a: rest('back'), b: rest('chest'), r: 0.17, side: 0 }, { a: rest('chest'), b: rest('neck'), r: 0.17, side: 0 }, { a: rest('neck'), b: rest('head'), r: 0.12, side: 0 }, { a: rest('head'), b: rest('nose'), r: 0.08, side: 0 },
  { a: rest('tail'), b: rest('tail2'), r: 0.075, side: 0 }, { a: rest('tail2'), b: rest('tail3'), r: 0.07, side: 0 },
  ...[1, -1].flatMap((side) => FRONT.map(([a, b, r]) => ({ a: rest(a), b: rest(b), r, side }))),
  ...[1, -1].flatMap((side) => HIND.map(([a, b, r]) => ({ a: rest(a), b: rest(b), r, side }))),
];
const [PELVIS, CHEST, NECK, THROAT, HEAD, TAIL, TIP, FORE, AFT] = [0, 1, 2, 3, 4, 5, 6, 7, 15];
const angleOf = (a: P, b: P) => Math.atan2(b[1] - a[1], b[0] - a[0]);

/** Where each bone starts and how far it has turned from rest. */
export type Pose = { at: P; turn: number }[];

/** The body's geometry with its bones' shares in every point. Made once; every wolf uses it. */
export function skin(detail?: number) {
  const g = normals(body(detail).geometry, 180), p = g.getAttribute('position'), n = p.count;
  const index = new Uint16Array(n * 4), weight = new Float32Array(n * 4), tone = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const shares = BONES.map(({ a, b, r, side }, k) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], t = clamp(((x - a[0]) * ux + (y - a[1]) * uy) / (ux * ux + uy * uy));
      const away = Math.hypot(x - a[0] - ux * t, y - a[1] - uy * t, z - side * (k >= AFT && (k - AFT) % 4 === 0 ? SIDE * 0.8 : SIDE)) - r;
      // A left leg never moves the right one.
      return { k, w: Math.exp(-Math.max(away, -0.02) / 0.022) * (side ? soft((z * side) / 0.05 + 0.35) : 1) };
    }).sort((s, t) => t.w - s.w).slice(0, 4);
    const sum = shares.reduce((s, { w }) => s + w, 0) || 1;
    shares.forEach(({ k, w }, j) => { index[i * 4 + j] = k; weight[i * 4 + j] = w / sum; });
    tone[i] = shade(x, y, z);
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
  g.setAttribute('tone', new THREE.BufferAttribute(tone, 1));
  return g;
}

/** Two bones that reach from `root` to `end`; `way` 1 bends the joint forwards, -1 backwards. */
function reach(root: P, end: P, l1: number, l2: number, way: number): { joint: P; end: P } {
  let [dx, dy] = minus(end, root), d = Math.hypot(dx, dy);
  const most = (l1 + l2) * 0.995, least = Math.abs(l1 - l2) * 1.05;
  if (d > most || d < least) { const k = clamp(d, least, most) / d; dx *= k; dy *= k; d *= k; }
  const c = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1), a = Math.atan2(dy, dx) + way * Math.acos(c);
  return { joint: [root[0] + Math.cos(a) * l1, root[1] + Math.sin(a) * l1], end: [root[0] + dx, root[1] + dy] };
}
const length = (a: keyof typeof REST, b: keyof typeof REST) => Math.hypot(REST[b][0] - REST[a][0], REST[b][1] - REST[a][1]);

/** What a leg does in one stride of a gallop: paw position, tilt of the bone above it, tilt of the toes. */
function stride(p: number, front: boolean) {
  const stance = front ? 0.23 : 0.25, ahead = front ? 0.4 : 0.46, behind = front ? -0.4 : -0.4, lift = front ? 0.31 : 0.25;
  p -= Math.floor(p);
  if (p < stance) { const u = p / stance; return { x: mix(ahead, behind, u), y: 0.045 + 0.05 * Math.max(0, u - 0.8) * 5 * 0.4, lean: mix(front ? 112 : 104, front ? 52 : 46, u) * RAD, toe: -32 * RAD * soft((u - 0.7) / 0.3) }; }
  const u = (p - stance) / (1 - stance), go = soft(u * 1.04 - 0.02);
  const lean = u < 0.32 ? mix(front ? 52 : 46, front ? -8 : 16, soft(u / 0.32)) : mix(front ? -8 : 16, front ? 112 : 104, soft((u - 0.32) / 0.62));
  return { x: mix(behind, ahead * 1.04, go), y: 0.055 + lift * Math.sin(Math.PI * Math.pow(u, 0.85)) ** 1.15, lean: lean * RAD, toe: mix(-70, 5, soft(u * 1.15)) * RAD };
}

function assemble(back: P, pelvis: number, chest: number, neck: number, throat: number, head: number, tail: number, tip: number, leg: (k: number, front: boolean, root: P) => { paw: P; lean: number; toe: number }): Pose {
  const out: Pose = [];
  const set = (k: number, at: P, turn: number) => { out[k] = { at, turn }; return (point: P): P => plus(at, turned(minus(point, BONES[k]!.a), turn)); };
  const onPelvis = set(PELVIS, back, pelvis), onChest = set(CHEST, back, chest);
  const onNeck = set(NECK, onChest(rest('chest')), neck), onThroat = set(THROAT, onNeck(rest('neck')), throat);
  set(HEAD, onThroat(rest('head')), head);
  const onTail = set(TAIL, onPelvis(rest('tail')), tail);
  set(TIP, onTail(rest('tail2')), tip);
  for (const front of [true, false]) for (let k = 0; k < 2; k++) {
    const names = front ? FRONT : HIND, first = (front ? FORE : AFT) + k * 4, root = front ? onChest(rest('shoulder')) : onPelvis(rest('hip'));
    const { paw, lean, toe } = leg(k, front, root), meta = length(names[2][0], names[2][1]);
    const ankle = plus(paw, [Math.cos(lean) * meta, Math.sin(lean) * meta]);
    const { joint, end } = reach(root, ankle, length(names[0][0], names[0][1]), length(names[1][0], names[1][1]), front ? -1 : 1);
    const foot = plus(end, minus(paw, ankle)), turn = (n: number, a: P, b: P) => angleOf(a, b) - angleOf(BONES[first + n]!.a, BONES[first + n]!.b);
    out[first] = { at: root, turn: turn(0, root, joint) };
    out[first + 1] = { at: joint, turn: turn(1, joint, end) };
    out[first + 2] = { at: end, turn: turn(2, end, foot) };
    out[first + 3] = { at: foot, turn: toe - angleOf(BONES[first + 3]!.a, BONES[first + 3]!.b) };
  }
  return out;
}

/** A gallop at `phase` strides. Hind paws strike, throw the body forward, the front ones catch it; then all four are off the ground. */
export function gallop(phase: number): Pose {
  const wave = (at: number) => Math.cos((phase - at) * Math.PI * 2), coil = wave(0.94);
  const pitch = 0.075 * wave(0.3), back: P = [REST.back[0], REST.back[1] - 0.05 + 0.045 * wave(0.84) + 0.02 * coil];
  const pelvis = 0.27 * coil + pitch, chest = -0.17 * coil + pitch;
  const starts = [[0.42, 0.55], [0, 0.11]] as const;
  return assemble(back, pelvis, chest, -0.34 - chest * 0.2 + 0.05 * wave(0.2), -0.42 + 0.07 * wave(0.25), -0.1 + 0.05 * wave(0.3), -0.5 + 0.2 * wave(0.1), -0.62 + 0.34 * wave(0.28), (k, front, root) => {
    const s = stride(phase - starts[front ? 0 : 1][k]!, front);
    return { paw: [root[0] + (front ? 0.02 : 0.1) + s.x, s.y], lean: s.lean, toe: s.toe };
  });
}

/** Standing; `howl` 0 to 1 raises the head to the sky, `breath` moves the ribs. */
export function stand(howl: number, breath = 0): Pose {
  const up = soft(howl);
  return assemble([REST.back[0], REST.back[1] + 0.004 * breath], 0.02 - 0.05 * up, 0.02 + 0.09 * up + 0.01 * breath, 0.02 + 0.3 * up, -0.05 + 0.36 * up, -0.12 + 1.02 * up, 0.1 - 0.05 * up, 0.12, (k, front, root) => {
    const names = front ? FRONT : HIND, paw = rest(names[2][1]), ankle = rest(names[2][0]), apart = k ? -0.07 : 0.05;
    return { paw: [paw[0] + apart + (front ? 0.0 : root[0] - REST.hip[0]) * 0, paw[1]], lean: angleOf(paw, ankle), toe: 0 };
  });
}

const SHELLS = 14;
/** One wolf: skin and fur that share a skeleton. `length` is the fur's, in metres. */
export function wolf(geometry: THREE.BufferGeometry, { dark = '#2a2724', pale = '#a79f92', fur = 0.034, shells = SHELLS, eyes = 0 }: { dark?: string; pale?: string; fur?: number; shells?: number; eyes?: number } = {}) {
  const bones = BONES.map(() => new THREE.Bone()), group = new THREE.Group();
  group.add(...bones);
  const inverse = BONES.map(({ a }) => new THREE.Matrix4().makeTranslation(-a[0], -a[1], 0));
  const skeleton = new THREE.Skeleton(bones, inverse);
  const layer = (share: number) => {
    const m = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.92, sheen: 0.7, sheenRoughness: 0.5, sheenColor: new THREE.Color(pale).multiplyScalar(0.5) });
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { uShare: { value: share }, uFur: { value: fur }, uDark: { value: new THREE.Color(dark) }, uPale: { value: new THREE.Color(pale) } });
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
          attribute float tone; varying float vTone, vThin; varying vec3 vRest; uniform float uShare, uFur;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vTone = tone; vRest = position;
          // Short on the legs and the face, long on the neck, the chest and the tail; combed back and down.
          float long_ = mix(0.15, 1.0, smoothstep(0.42, 0.74, position.y)) * mix(1.0, 0.22, smoothstep(0.66, 0.82, position.x)) * (1.0 + 0.7 * smoothstep(0.22, 0.5, position.x) * smoothstep(0.75, 0.5, position.x)) * (1.0 + 0.8 * smoothstep(-0.55, -0.72, position.x));
          vThin = long_;
          transformed += (normal * uShare + vec3(-0.75, -0.35, 0.0) * uShare * uShare) * uFur * long_;`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
          varying float vTone, vThin; varying vec3 vRest; uniform float uShare; uniform vec3 uDark, uPale; ${noiseGLSL}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          // Strands: one in each cell, each with its own length, in tufts.
          vec3 cell = floor(vRest * vec3(210.0, 260.0, 260.0));
          float strand = kHash(cell), tuft = kNoise(vRest * vec3(30.0, 46.0, 46.0));
          if (uShare > 0.0 && strand * 0.75 + tuft * 0.55 < uShare * 0.98 + 0.12) discard;
          float back_ = clamp(vTone + 0.35 * (tuft - 0.5) + 0.2 * (strand - 0.5), 0.0, 1.0);
          // Darker near the skin, where the light does not reach.
          diffuseColor.rgb = mix(uPale, uDark, back_) * mix(0.4, 1.12, uShare > 0.0 ? uShare : 0.0);
          // Nose, and the rims of the eyes.
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), smoothstep(0.022, 0.012, length(vRest - vec3(0.985, 1.06, 0.0)) - 0.012));`);
    };
    m.customProgramCacheKey = () => `wolf-${share > 0}`;
    return m;
  };
  for (let i = 0; i <= shells; i++) {
    const mesh = new THREE.SkinnedMesh(geometry, layer(i / shells));
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.frustumCulled = false;
    mesh.castShadow = i === 0 || i === Math.round(shells * 0.4);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  if (eyes > 0) for (const z of [1, -1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 24, 16), new THREE.MeshPhysicalMaterial({ color: '#c98a2b', roughness: 0.05, clearcoat: 1, emissive: '#ffb347', emissiveIntensity: eyes }));
    eye.position.set(0.115, 0.004, z * 0.064); // on the head bone, from its joint
    bones[HEAD]!.add(eye);
  }
  return {
    group,
    pose(pose: Pose) { pose.forEach(({ at, turn }, k) => { bones[k]!.position.set(at[0], at[1], 0); bones[k]!.rotation.z = turn; }); },
  };
}

// Bertil's bones. A pose is a plain list of where things are; hands and feet are placed first and the joints between find
// their own bend. Everything is a function of time, so a shot is written as "where is his hand at 3.2 seconds".
import * as THREE from 'three';
import type { Model } from 'kinelume/kiln';
import { curve, evaluate } from 'kinelume/world';
import { BODY, LAMP, pieces } from '../models/bertil';
import { clamp, mix, smooth, type Look, type PaintOptions } from './paint';

export type V = [number, number, number];
export type Side = 'R' | 'L';
const RAD = Math.PI / 180;
const { sin, cos, PI, sqrt, max, min, abs } = Math;
export const lerp3 = (a: V, b: V, t: number): V => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

export interface HandPose {
  /** The wrist, in his own space (x to his left, y up, z ahead; the ground under him is 0) ... */
  at?: V;
  /** ... or the arm hanging from its shoulder, swung forwards by this many degrees, held out and bent a little (metres). */
  swing?: number; out?: number; bent?: number;
  /** Where the fingers point and where the palm looks (default: on from the forearm, and inwards). */
  fingers?: V; palm?: V;
  /** 0 flat, 1 a fist; the thumb by itself. */
  curl?: number; thumb?: number;
  /** Which way the elbow goes (default: back and a little out). */
  elbow?: V;
  /** On the way from one pose to another (see `between`). */
  mixed?: [HandPose, HandPose, number];
}
export interface FootPose { /** The ankle's place over the sole, in the world. */ at: V; /** Degrees: heel up is positive. */ pitch?: number; yaw?: number }
export interface Pose {
  x: number; z: number; /** Degrees; 0 looks along +z, 90 along +x. */ heading: number;
  /** Height of the hips above where the legs would put them. */
  drop?: number; /** Sets the hips' height itself (sitting). */ hips?: number; back?: number;
  /** Degrees. */ lean?: number; roll?: number; twist?: number;
  /** Where the head is from the collar: aside, up, ahead (metres). */ neck?: V;
  /** Degrees: nod (down is positive), turn (to his left is positive), tilt. */ head?: V;
  hands?: Partial<Record<Side, HandPose>>;
  feet: Record<Side, FootPose>;
  bag?: { swing?: number; flap?: number; lift?: number };
  lamp?: number;
}

const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), M = new THREE.Matrix4();
/** Turns an object so that its -y runs from `from` to `to` and its +z looks towards `front`. */
function aim(object: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, front: THREE.Vector3) {
  object.position.copy(from);
  Y.copy(from).sub(to).normalize(); X.copy(Y).cross(front).normalize(); Z.copy(X).cross(Y);
  object.quaternion.setFromRotationMatrix(M.makeBasis(X, Y, Z));
}
/** The joint between two bones that reach from `a` to `b`, bent towards `pole`. Shortens `b` when it is out of reach. */
function bend(a: THREE.Vector3, b: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3): THREE.Vector3 {
  const way = b.clone().sub(a);
  let d = way.length();
  const most = (l1 + l2) * 0.998;
  if (d > most) { b.copy(a).addScaledVector(way, most / d); d = most; way.setLength(most); }
  way.normalize();
  const k = (l1 * l1 + d * d - l2 * l2) / (2 * d), h = sqrt(max(0, l1 * l1 - k * k));
  const side = pole.clone().addScaledVector(way, -pole.dot(way)).normalize();
  return a.clone().addScaledVector(way, k).addScaledVector(side, h);
}

export type Actor = ReturnType<typeof createBertil>;

export function createBertil(look: Look, { rust = 0.42, beam = 1, shadows = 1024 }: { rust?: number; beam?: number; shadows?: number } = {}) {
  const wear: Record<string, PaintOptions & { color?: string }> = {
    red: { patch: 0.14, stray: 0.15, rust, shine: 0.32 }, cream: { patch: 0.12, stray: 0.1, rust: rust * 0.85, shine: 0.22 }, iron: { patch: 0.1, stray: 0.2, shine: 0.25 }, navy: { patch: 0.12, stray: 0.16, shine: 0.16 },
    leather: { patch: 0.1, stray: 0.2, shine: 0.16 }, brass: { patch: 0.08, stray: 0.14, shine: 0.3 }, steel: { patch: 0.06, stray: 0.16 }, lid: { patch: 0.09, stray: 0.05, shine: 0.4 }, dead: { stray: 0.1, shine: 0.7 },
  };
  // The glass: ground in rings, whitest in the middle, amber towards the rim, and never quite dark.
  const uLamp = { value: 0.5 };
  const lensMaterial = look.paint('#8d7746', { patch: 0.05, stray: 0.05, snow: false, key: 'lens', uniforms: { uLamp }, declare: 'uniform float uLamp;', extra: `
    vec2 g = (vPaint.xy - vec2(${LAMP[0]}, ${LAMP[1]})) / 0.0815; float r = length(g);
    float rings = 0.82 + 0.18 * smoothstep(0.1, 0.4, abs(fract(r * 4.0 + 0.15) - 0.5) * 2.0), heart = exp(-r * r * 5.0);
    diffuseColor.rgb *= rings;
    vec3 warm = mix(vec3(0.95, 0.4, 0.08), vec3(1.0, 0.8, 0.36), smoothstep(1.0, 0.3, r));
    totalEmissiveRadiance = warm * rings * (0.05 + 1.05 * smoothstep(0.0, 0.5, uLamp) + 1.6 * max(uLamp - 0.5, 0.0)) + vec3(1.0, 0.84, 0.44) * heart * uLamp * uLamp * 7.0;` });
  const dress = look.finished(wear), make = (m: Model) => m.toObject((f) => (f.name === 'lens' ? lensMaterial : dress(f)));
  const parts = Object.fromEntries(Object.entries(pieces()).map(([k, m]) => [k, make(m)])) as Record<keyof ReturnType<typeof pieces>, THREE.Group>;
  const root = new THREE.Group();
  root.add(...Object.values(parts));
  look.ctx.root.add(root);

  // The neck: a gooseneck of iron rings, laid along a curve between the collar and the head.
  const RINGS = 17, ring = new THREE.InstancedMesh(new THREE.TorusGeometry(0.0375, 0.0155, 12, 30).rotateX(PI / 2), look.paint('#6a6257', { patch: 0.08, stray: 0.2, metal: true }), RINGS);
  const core = new THREE.InstancedMesh(new THREE.SphereGeometry(0.036, 14, 10), look.paint('#2f2b28', {}), RINGS);
  for (const m of [ring, core]) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; root.add(m); }

  // The strap: a ribbon from the bag, over the left shoulder and down his back.
  const STRAP = 46, ribbon = new THREE.BufferGeometry(), place = new Float32Array((STRAP + 1) * 6), facing = new Float32Array((STRAP + 1) * 6), idx: number[] = [];
  for (let i = 0; i < STRAP; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  ribbon.setAttribute('position', new THREE.BufferAttribute(place, 3)); ribbon.setAttribute('normal', new THREE.BufferAttribute(facing, 3)); ribbon.setIndex(idx);
  const strap = new THREE.Mesh(ribbon, look.paint('#74452a', { patch: 0.1, stray: 0.2, double: true, snow: false }));
  strap.castShadow = true; strap.frustumCulled = false; root.add(strap);

  // His light.
  const lamp = new THREE.SpotLight('#ffc977', 0, 16, 0.46, 0.75, 1.5), lampAt = new THREE.Object3D(), halo = new THREE.PointLight('#ffc46e', 0, 5, 1.7);
  if (shadows) { lamp.castShadow = true; lamp.shadow.mapSize.set(shadows, shadows); lamp.shadow.bias = -0.002; lamp.shadow.normalBias = 0.02; lamp.shadow.camera.near = 0.25; }
  parts.head.add(lamp, lampAt, halo);
  lamp.position.set(LAMP[0], LAMP[1], LAMP[2] + 0.02); lampAt.position.set(LAMP[0], LAMP[1] - 0.03, 4); lamp.target = lampAt; halo.position.set(LAMP[0], LAMP[1] + 0.05, LAMP[2] + 0.12);
  // Seen in the haze: a cone that is brightest at the glass.
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 40, 24, true).translate(0, -0.5, 0).rotateX(-PI / 2), new THREE.ShaderMaterial({
    uniforms: { ...look.ctx.uniforms, uPower: { value: 0 }, uShape: { value: new THREE.Vector3(3.4 * beam, 0.075, 0.95 * beam) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `uniform vec3 uShape; varying float vAlong, vEdge; varying vec3 vN, vV;
      void main() { float a = clamp(position.z, 0.0, 1.0); vec3 p = vec3(position.xy * mix(uShape.y, uShape.z, a), a * uShape.x); vAlong = a;
        vec4 mv = modelViewMatrix * vec4(p, 1.0); vN = normalMatrix * vec3(normalize(position.xy), -0.25); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uPower; varying float vAlong; varying vec3 vN, vV;
      void main() { float f = abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(vec3(1.0, 0.74, 0.38) * uPower * pow(f, 2.2) * pow(1.0 - vAlong, 2.0) * smoothstep(0.0, 0.03, vAlong), 0.0); }`,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  }));
  cone.position.copy(lamp.position); cone.frustumCulled = false; cone.renderOrder = 5;
  parts.head.add(cone);

  // The glare of a lamp that looks at us: a soft star, laid over the haze, strongest when he faces the lens.
  const glare = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { uPower: cone.material.uniforms.uPower!, uSize: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: `uniform float uSize; varying vec2 vAt; varying float vFace;
      void main() { vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); vec3 ahead = normalize(mat3(modelViewMatrix) * vec3(0.0, 0.0, 1.0)); vFace = pow(max(0.0, dot(ahead, normalize(-mv.xyz))), 5.0);
        vAt = position.xy; mv.xyz += normalize(-mv.xyz) * 0.12; mv.xy += position.xy * uSize * (0.17 + 0.03 * length(mv.xyz)); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uPower; varying vec2 vAt; varying float vFace;
      void main() { float d = length(vAt); float g = exp(-d * d * 14.0) * 1.3 + exp(-d * 5.5) * 0.5 * smoothstep(1.0, 0.5, d); gl_FragColor = vec4(vec3(1.0, 0.72, 0.34) * g * vFace * uPower * (4.5 - 3.0 * smoothstep(0.35, 0.5, uPower)), 0.0); }`,
  }));
  glare.position.copy(lamp.position); glare.frustumCulled = false; glare.renderOrder = 6; parts.head.add(glare);

  const flap = parts.bag.getObjectByName('flap')!, belt = parts.thighR.getObjectByName('belt')!, chain = parts.thighR.getObjectByName('chain')!, wheels = parts.thighR.getObjectByName('wheels')!;
  const lid = parts.upperR.getObjectByName('lid')!, guard = ['guard', 'guardRim'].map((n) => parts.upperR.getObjectByName(n)!);
  parts.cap.scale.setScalar(1.02);
  const HEAD = 1.12;
  parts.head.scale.setScalar(HEAD);

  /** A hand pose with nothing left open. `sure` is how much of the fingers' direction is wanted rather than followed. */
  function settled(h: HandPose, w: number, shoulder: THREE.Vector3): Required<Pick<HandPose, 'at' | 'elbow' | 'palm' | 'curl' | 'thumb'>> & { fingers?: V; sure: number } {
    if (h.mixed) {
      const [a, b] = [settled(h.mixed[0], w, shoulder), settled(h.mixed[1], w, shoulder)], t = h.mixed[2];
      return { at: lerp3(a.at, b.at, t), elbow: lerp3(a.elbow, b.elbow, t), palm: lerp3(a.palm, b.palm, t), curl: mix(a.curl, b.curl, t), thumb: mix(a.thumb, b.thumb, t), fingers: a.fingers && b.fingers ? lerp3(a.fingers, b.fingers, t) : b.fingers ?? a.fingers, sure: a.sure && b.sure ? mix(a.sure, b.sure, t) : b.sure ? t : a.sure * (1 - t) };
    }
    const curl = h.curl ?? 0.32, r = BODY.upper + BODY.fore - (h.bent ?? 0.035), a = (h.swing ?? 0) * RAD;
    const at: V = h.at ?? [shoulder.x + w * (h.out ?? 0.045), shoulder.y - r * cos(a), shoulder.z + r * sin(a)];
    return { at, elbow: h.elbow ?? [w * 0.3, -0.1, -1], palm: h.palm ?? [-w, 0, 0.3], curl, thumb: h.thumb ?? curl, fingers: h.fingers, sure: h.fingers ? 1 : 0 };
  }

  const v = (p: V) => new THREE.Vector3(...p), E = new THREE.Euler(), q = new THREE.Quaternion(), inverse = new THREE.Matrix4();

  function set(p: Pose) {
    root.position.set(p.x, 0, p.z);
    root.rotation.set(0, p.heading * RAD, 0);
    root.updateMatrixWorld(true);
    inverse.copy(root.matrixWorld).invert();
    const L = BODY.thigh + BODY.shin, back = p.back ?? 0;
    const ankles = { R: v(p.feet.R.at).applyMatrix4(inverse), L: v(p.feet.L.at).applyMatrix4(inverse) };
    // The hips are as high as the straighter leg lets them be.
    let hip = p.hips ?? 9;
    if (p.hips === undefined) { for (const s of ['R', 'L'] as const) { const a = ankles[s], dz = a.z - back; hip = min(hip, sqrt(max(0.1, (L * 0.988) ** 2 - dz * dz)) + a.y); } hip -= p.drop ?? 0; }
    const pelvis = new THREE.Vector3(0, hip, back), roll = (p.roll ?? 0) * RAD;
    parts.pelvis.position.copy(pelvis); parts.pelvis.rotation.set((p.lean ?? 0) * RAD * 0.25, (p.twist ?? 0) * RAD * -0.5, roll * 0.6);
    // Legs.
    for (const s of ['R', 'L'] as const) {
      const w = s === 'R' ? -1 : 1, from = new THREE.Vector3(w * BODY.hip, 0, 0).applyEuler(parts.pelvis.rotation).add(pelvis), to = ankles[s], yaw = (p.feet[s].yaw ?? 0) * RAD;
      const pole = new THREE.Vector3(sin(yaw) * 0.5 + w * 0.05, 0.12, cos(yaw)), knee = bend(from, to, BODY.thigh, BODY.shin, pole);
      aim(parts[`thigh${s}`], from, knee, pole); aim(parts[`shin${s}`], knee, to, pole);
      parts[`foot${s}`].position.copy(to); parts[`foot${s}`].rotation.set((p.feet[s].pitch ?? 0) * RAD, yaw, 0, 'YXZ');
    }
    // Back, neck and head.
    E.set((p.lean ?? 0) * RAD, (p.twist ?? 0) * RAD, roll, 'YXZ');
    const base = pelvis.clone().add(new THREE.Vector3(0, 0.1, 0.004)), on = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyEuler(E).add(base);
    parts.torso.position.copy(on(0, BODY.waist, 0)); parts.torso.rotation.copy(E);
    const T = BODY.waist + BODY.torso, collar = on(0, T + 0.03, -0.01), n = p.neck ?? [0, 0.27, 0.19];
    const skull = collar.clone().add(new THREE.Vector3(n[0], n[1], n[2])), h = p.head ?? [0, 0, 0];
    parts.head.position.copy(skull); parts.head.rotation.set(h[0] * RAD, h[1] * RAD, h[2] * RAD, 'YXZ');
    parts.cap.position.copy(new THREE.Vector3(0, 0.268 * HEAD, -0.004).applyEuler(parts.head.rotation).add(skull)); parts.cap.rotation.copy(parts.head.rotation);
    const up1 = on(0, T + 0.2, -0.02), down = new THREE.Vector3(0, -0.17, -0.02).applyEuler(parts.head.rotation).add(skull);
    const way = new THREE.CubicBezierCurve3(collar, collar.clone().lerp(up1, 0.85), down, skull);
    for (let i = 0; i < RINGS; i++) {
      const k = i / (RINGS - 1), at = way.getPoint(k), t = way.getTangent(k), size = mix(1.12, 0.9, k);
      q.setFromUnitVectors(Y.set(0, 1, 0), t);
      ring.setMatrixAt(i, M.compose(at, q, X.set(size, size, size))); core.setMatrixAt(i, M);
    }
    ring.instanceMatrix.needsUpdate = core.instanceMatrix.needsUpdate = true;
    // Arms.
    for (const s of ['R', 'L'] as const) {
      const w = s === 'R' ? -1 : 1, from = on(w * BODY.shoulder, T - 0.055, -0.005), hand = settled(p.hands?.[s] ?? { swing: 0 }, w, from);
      const to = v(hand.at!), pole = v(hand.elbow!), elbow = bend(from, to, BODY.upper, BODY.fore, pole);
      const front = pole.clone().multiplyScalar(-1);
      aim(parts[`upper${s}`], from, elbow, front); aim(parts[`fore${s}`], elbow, to, front);
      const fingers = to.clone().sub(elbow).normalize(), palm = v(hand.palm!);
      if (hand.fingers) fingers.lerp(v(hand.fingers).normalize(), hand.sure).normalize();
      aim(parts[`hand${s}`], to, to.clone().add(fingers), palm);
      const curl = hand.curl ?? 0.3, thumb = hand.thumb ?? curl;
      for (let i = 0; i < 3; i++) { const f = parts[`hand${s}`].getObjectByName(`f${i}`)!; f.rotation.x = -(curl * 78 + (i - 1) * 3) * RAD; f.getObjectByName('tip')!.rotation.x = -(curl * 82 + 4) * RAD; }
      const t = parts[`hand${s}`].getObjectByName('thumb')!;
      t.rotation.set(-thumb * 55 * RAD, 0, (w * 48 - w * thumb * 22) * RAD); t.getObjectByName('tip')!.rotation.x = -thumb * 45 * RAD;
    }
    // Bag and strap.
    const swing = (p.bag?.swing ?? 0) * RAD, bagTop = pelvis.clone().add(new THREE.Vector3(-0.235 - abs(swing) * 0.05, 0.16 + (p.bag?.lift ?? 0), 0.03));
    parts.bag.position.copy(bagTop); parts.bag.rotation.set(0, -PI / 2, 0); parts.bag.rotateX(-0.08); parts.bag.rotateZ(swing);
    flap.rotation.x = -(p.bag?.flap ?? 0) * RAD;
    const ends = [new THREE.Vector3(0.146, 0.01, 0), new THREE.Vector3(-0.146, 0.01, 0)].map((e) => e.applyEuler(parts.bag.rotation).add(bagTop)).sort((a, b) => b.z - a.z);
    const band = new THREE.CatmullRomCurve3([ends[0]!, on(-0.165, 0.2, 0.1), on(-0.075, 0.4, 0.143), on(0.05, 0.62, 0.125), on(0.105, T + 0.022, 0), on(0.05, 0.62, -0.122), on(-0.075, 0.4, -0.135), on(-0.165, 0.2, -0.1), ends[1]!], false, 'centripetal');
    for (let i = 0; i <= STRAP; i++) {
      const k = i / STRAP, at = band.getPoint(k), t = band.getTangent(k), out_ = at.clone().sub(on(0, clamp(at.y - base.y, 0, T - 0.12), 0)).addScaledVector(t, 0).normalize();
      const side = X.copy(t).cross(out_).normalize().multiplyScalar(0.0185);
      place.set([at.x - side.x, at.y - side.y, at.z - side.z, at.x + side.x, at.y + side.y, at.z + side.z], i * 6);
      facing.set([out_.x, out_.y, out_.z, out_.x, out_.y, out_.z], i * 6);
    }
    ribbon.attributes.position!.needsUpdate = ribbon.attributes.normal!.needsUpdate = true;
    light(p.lamp ?? 0.5);
  }

  /** 0 is out, 0.5 an ordinary day, 1 bright, 2 brighter than ever. */
  function light(power: number) {
    uLamp.value = power;
    const over = Math.max(0, power - 1);
    lamp.intensity = 20 * power ** 1.5; lamp.angle = 0.46 + 0.5 * over; halo.intensity = 0.9 * power ** 1.5 + 8.5 * over ** 1.3; halo.position.z = LAMP[2] + 0.12 + 0.75 * Math.min(1, over); halo.distance = 5 + 4.5 * over; cone.material.uniforms.uPower!.value = 0.22 * power ** 1.2; cone.visible = power > 0.01;
  }
  /** What he has lost and what he found. */
  function mend({ belt: b = true, chain: c = false, guard: g = true, lid: l = false }: { belt?: boolean; chain?: boolean; guard?: boolean; lid?: boolean }) {
    belt.visible = b; chain.visible = c; for (const x of guard) x.visible = g; lid.visible = l;
  }
  mend({});
  return { root, parts, set, light, mend, lamp, cone, glare, wheels };
}

// ---------- walking ----------

export interface Step { /** When the foot lands. */ at: number; foot: Side; /** How far along the way. */ s: number }

/** Steps on every beat from `at`: `size` metres each, from where the feet stand. */
export function steps(from: number, at: number, every: number, count: number, size: number, first: Side = 'L'): Step[] {
  const out: Step[] = [];
  for (let i = 0; i < count; i++) out.push({ at: at + i * every, foot: (i % 2 === 0) === (first === 'L') ? 'L' : 'R', s: from + size * (i + 0.5) });
  return out;
}

/**
 * A walk from its footfalls: a foot stands still until it is its turn, and the body goes over them. `start` is where both feet
 * stand before the first step. Gives, for a time, how far the body has come, both feet, and the phase of the stride.
 */
export function walk(list: Step[], start = 0, swing = 0.6) {
  const all = [...list].sort((a, b) => a.at - b.at), knots: [number, number][] = [];
  const last: Record<Side, number> = { R: start, L: start };
  if (all.length) knots.push([all[0]!.at - 0.75, start]);
  for (const s of all) { last[s.foot] = s.s; knots.push([s.at, (last.R + last.L) / 2]); }
  if (all.length) knots.push([all.at(-1)!.at + 0.5, (last.R + last.L) / 2 + 0.02]);
  const body = curve(...knots as [[number, number], [number, number]]);
  const foot = (side: Side, t: number) => {
    const mine = all.filter((s) => s.foot === side);
    const i = mine.findIndex((s) => s.at > t), next = i < 0 ? null : mine[i]!, prev = i < 0 ? mine.at(-1) : mine[i - 1], from = prev?.s ?? start;
    if (!next || t < next.at - swing) { const since = prev ? t - prev.at : 9; return { s: from, y: 0, pitch: -14 * (1 - smooth(0, 0.14, since)) * (prev && prev.s !== start ? 1 : 0) }; }
    const u = (t - (next.at - swing)) / swing, go = u * u * (3 - 2 * u), far = abs(next.s - from);
    return { s: mix(from, next.s, go), y: (0.05 + 0.09 * min(1, far)) * sin(PI * u ** 0.85) ** 1.2, pitch: u < 0.45 ? 34 * sin((PI * u) / 0.45) : -16 * smooth(0.45, 1, u) };
  };
  const phase = (t: number) => { let i = 0; while (i < all.length && all[i]!.at <= t) i++; if (i === 0 || i === all.length) return { step: i, share: 0, gait: 0, side: 1 }; const a = all[i - 1]!, b = all[i]!; return { step: i, share: (t - a.at) / (b.at - a.at), gait: 1, side: a.foot === 'L' ? 1 : -1 }; };
  return {
    list: all,
    at(t: number) {
      const s = all.length ? evaluate(body, clamp(t, knots[0]![0], knots.at(-1)![0]), start) : start, p = phase(t);
      // 1 when he has just come down on his left foot, -1 on his right.
      const rock = p.side * cos(PI * p.share) * p.gait, on = all.length ? smooth(all[0]!.at - 0.6, all[0]!.at, t) * (1 - smooth(all.at(-1)!.at, all.at(-1)!.at + 0.7, t)) : 0;
      return { s, R: foot('R', t), L: foot('L', t), rock: rock * on, on };
    },
  };
}
export type Walk = ReturnType<typeof walk>;

/** One hand pose on the way to another. */
export const between = (a: HandPose, b: HandPose, t: number): HandPose => (t <= 0 ? a : t >= 1 ? b : { mixed: [a, b, t] });
/** A hand's way through several poses: [second, pose], eased from each to the next. */
export const route = (t: number, ...stops: [number, HandPose][]): HandPose => {
  if (t <= stops[0]![0]) return stops[0]![1];
  for (let i = 1; i < stops.length; i++) { const [at, pose] = stops[i]!, [from, before] = stops[i - 1]!; if (t < at) return between(before, pose, smooth(from, at, t)); }
  return stops.at(-1)![1];
};

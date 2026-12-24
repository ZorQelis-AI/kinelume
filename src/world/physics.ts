// Things that fall, tumble, break and blow in the wind. A film asks for its moments in any order, so motion is worked out
// once from the start, in small steps, and kept; `at(t)` then reads any moment. The same input gives the same motion.
import * as THREE from 'three';

type Triple = [number, number, number];
const rngOf = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

export interface TumbleBody {
  /** Where its middle is at the start. */
  at: Triple;
  /** The body around its own middle: the corners that touch the ground are taken from it. */
  geometry: THREE.BufferGeometry;
  /** How heavy it is (its volume will do): light pieces are thrown further. */
  volume?: number;
  /** Its speed at the start, and how fast it turns (radians a second about each axis). */
  velocity?: Triple;
  spin?: Triple;
}
export interface TumbleOptions {
  gravity?: number;
  /** Height of the ground, or a function of x and z; null for none. */
  floor?: number | null | ((x: number, z: number) => number);
  /** How high things bounce (0 to 1), and how much the ground holds them back sideways (0 to 1). */
  bounce?: number;
  grip?: number;
  /** A blow: everything flies away from `at`, up to `speed`, less with distance over `reach`. `up` adds lift. */
  blow?: { at: Triple; speed: number; reach?: number; up?: number };
  /** Keeps pieces apart as if they were balls of this share of their size (0: they pass through each other). */
  apart?: number;
  /** Seconds to work out (after that everything rests as it lies). */
  seconds?: number;
  drag?: number;
  seed?: number;
}
export interface Hit { time: number; body: number; /** How hard, in units a second. */ speed: number; at: Triple }
const RATE = 60, STEPS = 6;

/** Works out how bodies fall, bounce, roll and come to rest. `at(t, i, object)` places one; `hits` says when they strike the ground, for the sound. */
export function tumble(bodies: TumbleBody[], { gravity = 9.8, floor = 0, bounce = 0.28, grip = 0.55, blow, apart = 0.7, seconds = 4, drag = 0.05, seed = 1 }: TumbleOptions = {}) {
  const rng = rngOf(seed), frames = Math.ceil(seconds * RATE) + 1, n = bodies.length, store = new Float32Array(frames * n * 7), hits: Hit[] = [];
  const v = new THREE.Vector3(), r = new THREE.Vector3(), w = new THREE.Vector3(), q = new THREE.Quaternion(), dq = new THREE.Quaternion();
  const all = bodies.map((b, i) => {
    const p = b.geometry.getAttribute('position'), points: THREE.Vector3[] = [];
    let radius = 0;
    // The corners that stick out furthest in many directions stand for the whole body.
    const ways = Array.from({ length: 26 }, (_, k) => { const y = 1 - (2 * (k + 0.5)) / 26, s = Math.sqrt(1 - y * y); return new THREE.Vector3(Math.cos(k * 2.39996) * s, y, Math.sin(k * 2.39996) * s); });
    const best = ways.map(() => ({ d: -Infinity, i: 0 }));
    for (let k = 0; k < p.count; k++) { v.fromBufferAttribute(p, k); radius = Math.max(radius, v.length()); ways.forEach((d, j) => { const x = v.dot(d); if (x > best[j]!.d) best[j] = { d: x, i: k }; }); }
    for (const k of new Set(best.map((x) => x.i))) points.push(new THREE.Vector3().fromBufferAttribute(p, k));
    const at = new THREE.Vector3(...b.at), speed = new THREE.Vector3(...(b.velocity ?? [0, 0, 0])), spin = new THREE.Vector3(...(b.spin ?? [0, 0, 0]));
    if (blow) {
      const away = at.clone().sub(v.set(...blow.at)), d = away.length(), light = Math.min(2, (0.0005 / Math.max(1e-6, b.volume ?? 0.0005)) ** 0.18), force = blow.speed * Math.exp(-d / (blow.reach ?? 1)) * light * (0.65 + 0.7 * rng());
      speed.addScaledVector(away.normalize().add(v.set(rng() - 0.5, rng() - 0.5, rng() - 0.5).multiplyScalar(0.5)).normalize(), force);
      speed.y += (blow.up ?? 0) * force;
      spin.add(v.set(rng() - 0.5, rng() - 0.5, rng() - 0.5).multiplyScalar((force * 6) / Math.max(0.02, radius * 6)));
    }
    return { at, speed, spin, turn: new THREE.Quaternion(), points, radius, rest: 0, last: -1, i };
  });
  const ground = typeof floor === 'function' ? floor : floor === null ? null : () => floor;
  const dt = 1 / RATE / STEPS;
  for (let f = 0; f < frames; f++) {
    for (const b of all) { const o = (f * n + b.i) * 7; b.at.toArray(store, o); store[o + 3] = b.turn.x; store[o + 4] = b.turn.y; store[o + 5] = b.turn.z; store[o + 6] = b.turn.w; }
    for (let s = 0; s < STEPS; s++) {
      for (const b of all) {
        if (b.rest > 0.35) continue;
        b.speed.y -= gravity * dt;
        b.speed.multiplyScalar(1 - drag * dt);
        b.at.addScaledVector(b.speed, dt);
        const turning = b.spin.length();
        if (turning > 1e-6) b.turn.premultiply(dq.setFromAxisAngle(w.copy(b.spin).divideScalar(turning), turning * dt)).normalize();
        if (!ground) continue;
        const inertia = 0.4 * b.radius * b.radius;
        let touching = 0;
        for (const p of b.points) {
          r.copy(p).applyQuaternion(b.turn);
          const deep = ground(b.at.x + r.x, b.at.z + r.z) - (b.at.y + r.y);
          if (deep <= 0) continue;
          touching++;
          v.copy(b.spin).cross(r).add(b.speed);
          b.at.y += deep * 0.6;
          if (v.y < 0) {
            const hard = -v.y, push = (hard * (1 + (hard > 0.6 ? bounce : 0))) / (1 + (r.x * r.x + r.z * r.z) / inertia);
            if (hard > 0.5 && f - b.last > RATE * 0.08) { hits.push({ time: f / RATE, body: b.i, speed: hard, at: b.at.toArray() as Triple }); b.last = f; }
            const slide = Math.hypot(v.x, v.z), hold = Math.min(grip * push, slide * 0.45);
            const impulse = w.set(slide > 1e-6 ? (-v.x / slide) * hold : 0, push, slide > 1e-6 ? (-v.z / slide) * hold : 0);
            b.speed.add(impulse);
            b.spin.add(r.clone().cross(impulse).divideScalar(inertia));
          }
        }
        if (touching) b.spin.multiplyScalar(1 - 1.8 * dt);
        b.rest = touching && b.speed.lengthSq() < 0.012 && b.spin.lengthSq() < 0.35 ? b.rest + dt : 0;
      }
      if (apart > 0 && s === 0) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const [a, b] = [all[i]!, all[j]!], gap = (a.radius + b.radius) * 0.55 * apart;
        v.copy(b.at).sub(a.at);
        const d = v.length();
        if (d >= gap || d < 1e-6 || f < 4) continue;
        v.multiplyScalar(((gap - d) / d) * 0.12);
        if (a.rest <= 0.35) a.at.sub(v);
        if (b.rest <= 0.35) b.at.add(v);
      }
    }
  }
  const other = new THREE.Quaternion();
  return {
    hits: hits.sort((a, b) => a.time - b.time),
    seconds,
    /** Places body `i` as it is `t` seconds after the start (before it, where it began). */
    at(t: number, i: number, object: THREE.Object3D) {
      const f = Math.max(0, Math.min(frames - 1.0001, t * RATE)), a = Math.floor(f), k = f - a, o = (a * n + i) * 7, u = ((a + 1) * n + i) * 7;
      object.position.fromArray(store, o).lerp(v.fromArray(store, u), k);
      object.quaternion.set(store[o + 3]!, store[o + 4]!, store[o + 5]!, store[o + 6]!).slerp(other.set(store[u + 3]!, store[u + 4]!, store[u + 5]!, store[u + 6]!), k);
      return object;
    },
  };
}

export interface ClothOptions {
  width: number;
  height: number;
  /** Threads across and down (default about 28 along the longer side). */
  cells?: [number, number];
  /** Where a point of the cloth is at the start: `u` across, `v` down, 0 to 1 (default: hanging in the xy plane from y = 0). */
  start?: (u: number, v: number) => Triple;
  /** Which points are held: they stay, or go where the function says over time. */
  pin?: (u: number, v: number) => boolean | ((t: number) => Triple);
  gravity?: number;
  /** The wind at a place and time, in units a second. */
  wind?: (at: THREE.Vector3, t: number) => Triple;
  /** Balls that it lies on or is pushed by. */
  balls?: { at: Triple | ((t: number) => Triple); radius: number }[];
  floor?: number | null;
  /** How far it may be bent: 0 is silk, 1 is felt. */
  stiff?: number;
  /** Seconds it moves before the scene starts, so that it hangs as it would. */
  settle?: number;
  seconds?: number;
}
/** A piece of cloth: flags, curtains, sails, capes. Returns its geometry; call `update(t)` before it is drawn. */
export function cloth({ width, height, cells, start = (u, v) => [(u - 0.5) * width, -v * height, 0], pin = (_, v) => v === 0, gravity = 9.8, wind, balls = [], floor = null, stiff = 0.2, settle = 1.5, seconds = 10 }: ClothOptions) {
  const long = Math.max(width, height), [nx, ny] = cells ?? [Math.max(4, Math.round((28 * width) / long)), Math.max(4, Math.round((28 * height) / long))], w = nx + 1, count = w * (ny + 1);
  const p = new Float32Array(count * 3), old = new Float32Array(count * 3), held: (boolean | ((t: number) => Triple))[] = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const at = (j * w + i) * 3, s = start(i / nx, j / ny); p.set(s, at); old.set(s, at); held.push(pin(i / nx, j / ny)); }
  const links: [number, number, number, number][] = [], [dx, dy] = [width / nx, height / ny];
  const link = (a: number, b: number, l: number, k: number) => links.push([a, b, l, k]);
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const a = j * w + i;
    if (i < nx) link(a, a + 1, dx, 1);
    if (j < ny) link(a, a + w, dy, 1);
    if (i < nx && j < ny) { link(a, a + w + 1, Math.hypot(dx, dy), 0.35); link(a + 1, a + w, Math.hypot(dx, dy), 0.35); }
    if (i < nx - 1) link(a, a + 2, dx * 2, 0.05 + stiff * 0.6);
    if (j < ny - 1) link(a, a + 2 * w, dy * 2, 0.05 + stiff * 0.6);
  }
  const frames = Math.ceil(seconds * RATE) + 2, kept = new Float32Array(frames * count * 3), first = -Math.ceil(settle * RATE), sub = 3, dt = 1 / RATE / sub;
  const v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
  for (let f = first; f < frames; f++) {
    if (f >= 0) kept.set(p, f * count * 3);
    for (let s = 0; s < sub; s++) {
      const t = (f + s / sub) / RATE;
      for (let i = 0; i < count; i++) {
        const o = i * 3, pinned = held[i];
        if (pinned) { if (typeof pinned === 'function') { const to = pinned(Math.max(0, t)); p.set(to, o); old.set(to, o); } continue; }
        const x = p[o]!, y = p[o + 1]!, z = p[o + 2]!;
        let [fx, fy, fz] = [0, -gravity, 0];
        if (wind) {
          // Wind pushes on what stands across it.
          const c = i % w, r = Math.floor(i / w), l = r * w + Math.max(0, c - 1), g = r * w + Math.min(nx, c + 1), u = Math.max(0, r - 1) * w + c, d = Math.min(ny, r + 1) * w + c;
          a.set(p[g * 3]! - p[l * 3]!, p[g * 3 + 1]! - p[l * 3 + 1]!, p[g * 3 + 2]! - p[l * 3 + 2]!); b.set(p[d * 3]! - p[u * 3]!, p[d * 3 + 1]! - p[u * 3 + 1]!, p[d * 3 + 2]! - p[u * 3 + 2]!);
          n.copy(a).cross(b).normalize();
          const blow = wind(v.set(x, y, z), t), push = (blow[0] - (x - old[o]!) / dt) * n.x + (blow[1] - (y - old[o + 1]!) / dt) * n.y + (blow[2] - (z - old[o + 2]!) / dt) * n.z;
          fx += n.x * push * 5; fy += n.y * push * 5; fz += n.z * push * 5;
        }
        const keep = 0.994;
        p[o] = x + (x - old[o]!) * keep + fx * dt * dt; p[o + 1] = y + (y - old[o + 1]!) * keep + fy * dt * dt; p[o + 2] = z + (z - old[o + 2]!) * keep + fz * dt * dt;
        old[o] = x; old[o + 1] = y; old[o + 2] = z;
      }
      for (let pass = 0; pass < 10; pass++) for (const [i, j, l, k] of links) {
        const [q, r] = [i * 3, j * 3], ex = p[r]! - p[q]!, ey = p[r + 1]! - p[q + 1]!, ez = p[r + 2]! - p[q + 2]!, d = Math.hypot(ex, ey, ez) || 1e-9;
        const [ha, hb] = [held[i] ? 0 : 1, held[j] ? 0 : 1];
        if (!(ha + hb)) continue;
        const move = (((d - l) / d) * k) / (ha + hb);
        if (ha) { p[q]! += ex * move; p[q + 1]! += ey * move; p[q + 2]! += ez * move; }
        if (hb) { p[r]! -= ex * move; p[r + 1]! -= ey * move; p[r + 2]! -= ez * move; }
      }
      for (const ball of balls) {
        const at = typeof ball.at === 'function' ? ball.at(Math.max(0, t)) : ball.at;
        for (let i = 0; i < count; i++) { if (held[i]) continue; const o = i * 3, ex = p[o]! - at[0], ey = p[o + 1]! - at[1], ez = p[o + 2]! - at[2], d = Math.hypot(ex, ey, ez); if (d < ball.radius && d > 1e-6) { const k = ball.radius / d; p[o] = at[0] + ex * k; p[o + 1] = at[1] + ey * k; p[o + 2] = at[2] + ez * k; /* It holds on to what it lies on, or it would slide off anything round. */ for (const c of [o, o + 1, o + 2]) old[c]! += (p[c]! - old[c]!) * 0.5; } }
      }
      if (floor !== null) for (let i = 0; i < count; i++) if (p[i * 3 + 1]! < floor) { p[i * 3 + 1] = floor; old[i * 3] = p[i * 3]!; old[i * 3 + 2] = p[i * 3 + 2]!; }
    }
  }
  const geometry = new THREE.BufferGeometry(), index: number[] = [], uv: number[] = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) uv.push(i / nx, 1 - j / ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const c = j * w + i; index.push(c, c + w, c + 1, c + 1, c + w, c + w + 1); }
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  let shown = NaN;
  return {
    geometry,
    /** Moves the cloth to where it is at time `t`. */
    update(t: number) {
      if (t === shown) return;
      shown = t;
      const f = Math.max(0, Math.min(frames - 1.0001, t * RATE)), one = Math.floor(f), k = f - one, out = geometry.getAttribute('position') as THREE.BufferAttribute, o = one * count * 3, u = o + count * 3;
      for (let i = 0; i < count * 3; i++) (out.array as Float32Array)[i] = kept[o + i]! * (1 - k) + kept[u + i]! * k;
      out.needsUpdate = true;
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
    },
  };
}

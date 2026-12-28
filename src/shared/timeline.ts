// Turns the raw scene report into a timed scene document: presets, cues, plane state.
import { animProblem, easingProblem, evaluate, strayAnims, type Anim, type Easing, type Key } from './anim';
import { exactFps, fpsProblem } from './format';
import { gradeProblem, type Grade } from './grade';
import { speedProblem } from './timemap';
import type {
  Effects, Finding, ObjectSpec, PlaneDoc, PresetName, Prop, RawDocument, RawPlane, SceneDoc, Theme, Tracks, Vec3, VideoDoc,
} from './types';

/** "Stays until the end". The document crosses into the browser as JSON, which cannot hold Infinity. */
export const FOREVER = 1e9;
/** In seconds. Longer is a slip of the pen: milliseconds, or frames. */
const LONGEST = 12 * 3600;

/** Keyframes for a named entrance (`out = false`) or exit (`out = true`). */
export function preset(
  name: PresetName,
  duration: number,
  distance: number,
  easing: Easing,
  out: boolean,
): Tracks {
  const run = (from: number, rest: number, e: Easing = easing, d = duration): Anim => {
    const keys: Key[] = out ? [[0, rest], [d, from, 'inCubic']] : [[0, from], [d, rest, e]];
    return { keys };
  };
  const fade = run(0, 1, 'outCubic', out ? duration : duration * 0.7);
  switch (name) {
    case 'none': return {};
    case 'fade': return { opacity: fade };
    case 'rise': return { opacity: fade, y: run(distance, 0) };
    case 'drop': return { opacity: fade, y: run(-distance, 0) };
    case 'left': return { opacity: fade, x: run(-distance, 0) };
    case 'right': return { opacity: fade, x: run(distance, 0) };
    case 'scale': return { opacity: fade, scale: run(0.86, 1) };
    case 'pop': return { opacity: run(0, 1, 'outCubic', duration * 0.3), scale: run(0.6, 1, 'spring') };
    case 'blur': return { opacity: fade, blur: run(28, 0), scale: run(1.06, 1) };
    case 'reveal': return { reveal: run(0, 1, 'inOutExpo') };
    case 'tilt': return { opacity: fade, rotateX: run(55, 0), y: run(distance, 0), z: run(-160, 0) };
  }
}

export interface PlaneState {
  x: number; y: number; z: number; scaleX: number; scaleY: number;
  rotate: number; rotateX: number; rotateY: number;
  opacity: number; blur: number; glow: number; reveal: number;
}

/** State of a plane at `t` seconds from its scene's start; null while it is not on screen. */
export function planeState(p: PlaneDoc, t: number): PlaneState | null {
  if (t < p.start - 1e-6 || t >= p.end) return null;
  const get = (prop: Prop, fallback: number) => ({
    enter: evaluate(p.enter[prop], t - p.start, fallback),
    animate: evaluate(p.animate[prop], t - p.start, fallback),
    exit: evaluate(p.exit[prop], Math.max(0, t - p.exitStart), fallback),
  });
  const add = (prop: Prop) => { const v = get(prop, 0); return v.enter + v.animate + v.exit; };
  const mul = (prop: Prop) => { const v = get(prop, 1); return v.enter * v.animate * v.exit; };
  const scale = mul('scale');
  const reveal = get('reveal', 1);
  return {
    x: add('x'), y: add('y'), z: add('z'),
    scaleX: scale * mul('scaleX'), scaleY: scale * mul('scaleY'),
    rotate: add('rotate'), rotateX: add('rotateX'), rotateY: add('rotateY'),
    opacity: Math.min(1, Math.max(0, mul('opacity'))),
    blur: Math.max(0, add('blur')), glow: Math.max(0, add('glow')),
    reveal: Math.min(reveal.enter, reveal.animate, reveal.exit),
  };
}

/** Largest photograph the GPU can be asked to hold: a safe side for most graphics cards, and about 130 MB with its mipmaps. */
const MAX_TEXTURE = 8192;
const MAX_PIXELS = 24e6;

/**
 * How many pixels per CSS pixel a plane is photographed at. Always a whole number, so that texels and pixels line up:
 * 1 for an element that comes to rest at its own size (it is then exactly what Chrome draws, and a short overshoot is
 * not worth softening the rest for), otherwise the next whole number above its largest size on screen, at least 2,
 * because an element that keeps moving, turning or zooming is resampled in every frame. `parents` are the moving
 * elements it is inside of, whose scale it shares.
 */
export function photographScale(p: PlaneDoc, parents: PlaneDoc[], scene: Pick<SceneDoc, 'duration' | 'camera'>, height: number, tail = 0): number {
  const { camera } = scene;
  const end = Math.min(p.end, scene.duration + tail);
  const from = Math.max(0, p.start);
  const step = Math.max(1 / 120, (end - from) / 300);
  let peak = 0, seen = 0, large = 0, aligned = 0;
  let before = '';
  for (let t = from; t <= end + 1e-6; t += step) {
    let scale = 1 + (evaluate(camera.scale, t, 1) - 1) * (1 + p.depth);
    let x = evaluate(camera.x, t, 0) * (1 + p.depth), y = evaluate(camera.y, t, 0) * (1 + p.depth), z = 0;
    let turned = Math.abs(evaluate(camera.rotate, t, 0));
    let hidden = false;
    for (const q of [p, ...parents]) {
      const s = planeState(q, t);
      if (!s || s.opacity <= 0.001) { hidden = true; break; }
      scale *= Math.max(Math.abs(s.scaleX), Math.abs(s.scaleY));
      x += s.x; y += s.y; z += s.z;
      turned += Math.abs(s.rotate) + Math.abs(s.rotateX) + Math.abs(s.rotateY);
      // The near edge of a tilted element is closer to the lens than its middle.
      z += Math.abs(Math.sin((s.rotateX * Math.PI) / 180)) * q.box[3] / 2 + Math.abs(Math.sin((s.rotateY * Math.PI) / 180)) * q.box[2] / 2;
    }
    if (hidden) { before = ''; continue; }
    scale *= (2 * height) / Math.max(height / 5, 2 * height - z);
    const now = [scale, x, y, z, turned].map((v) => v.toFixed(3)).join();
    seen++;
    peak = Math.max(peak, scale);
    if (scale > 1.0005) large++;
    // At rest, unturned and on whole pixels: every texel falls on a pixel.
    if (now === before && turned < 0.001 && Math.abs(x - Math.round(x)) < 0.01 && Math.abs(y - Math.round(y)) < 0.01 && Math.abs(scale - 1) < 0.0005) aligned++;
    before = now;
  }
  const settles = seen === 0 || (aligned / seen >= 0.4 && large / seen < 0.25 && peak <= 1.35);
  const small = seen > 0 && peak < 0.9; // only ever shown shrunk
  const wanted = settles || small ? 1 : Math.max(2, Math.ceil(peak - 0.02));
  // As sharp as wanted, or as sharp as fits: still whole while possible.
  const fits = Math.min(MAX_TEXTURE / Math.max(1, p.rect[2], p.rect[3]), Math.sqrt(MAX_PIXELS / Math.max(1, p.rect[2] * p.rect[3])));
  return fits >= 1 ? Math.min(wanted, Math.floor(fits)) : Math.max(0.25, Math.floor(fits * 4) / 4);
}

const CUE = /^\s*([A-Za-z_][\w.-]*?)\s*(?:([+-])\s*(\d+(?:\.\d+)?|\.\d+))?\s*$/;

/** "title.land+0.2" → { name: "title.land", offset: 0.2 }; anything malformed is null. */
export function parseCue(value: string): { name: string; offset: number } | null {
  const m = CUE.exec(value);
  if (!m) return null;
  const offset = m[2] ? Number(m[3]) * (m[2] === '-' ? -1 : 1) : 0;
  return Number.isFinite(offset) ? { name: m[1]!, offset } : null;
}

/** Seconds from the start of the video for a number of seconds or a cue such as "title.land+0.5"; throws when there is no such cue. */
export function momentOf(doc: Pick<VideoDoc, 'cues'>, value: number | string): number {
  if (typeof value === 'number') return value;
  const seconds = value.trim() ? Number(value) : NaN;
  if (seconds < 0) throw new Error(`${value.trim()} is before the start of the video; times count from 0.`);
  if (Number.isFinite(seconds)) return seconds;
  const cue = parseCue(value);
  const base = cue ? doc.cues[cue.name] : undefined;
  if (base === undefined) throw new Error(`Unknown time or cue "${value}". Known cues: ${Object.keys(doc.cues).filter((k) => !k.startsWith('beat.')).join(', ')}, beat.<n>`);
  return base + cue!.offset;
}

export class ValidationError extends Error {
  constructor(readonly findings: Finding[]) {
    super(findings.map((f) => f.message).join('\n'));
  }
}

/** In the order the compositor's shader numbers them. */
export const TRANSITIONS = ['fade', 'dip', 'wipe', 'push', 'zoom', 'iris', 'slide', 'blur', 'whip', 'dissolve', 'glitch', 'ripple', 'blinds', 'clock'];
/** Properties that do nothing at 1; the others do nothing at 0. */
const ONES: readonly Prop[] = ['scale', 'scaleX', 'scaleY', 'opacity', 'reveal'];
const EFFECT_NAMES = ['bloom', 'grain', 'vignette', 'aberration', 'exposure', 'contrast', 'saturation', 'temperature', 'halation', 'letterbox', 'grade', 'lut', 'lutAmount'];
const PRESETS = ['none', 'fade', 'rise', 'drop', 'left', 'right', 'scale', 'pop', 'blur', 'reveal', 'tilt'];
const BACKDROPS = ['gradient', 'aurora', 'grid', 'spotlight'];
const PARTICLES = ['dust', 'bokeh', 'confetti', 'sparks'];

export function resolveDocument(raw: RawDocument): { doc: VideoDoc; findings: Finding[] } {
  const findings: Finding[] = [...raw.findings];
  const bad = (message: string, scene?: string, element?: string, fix?: string) =>
    findings.push({ level: 'error', code: 'invalid-value', scene, element, message, fix });
  const theme: Theme = raw.theme;
  const cues: Record<string, number> = {};

  const badFps = fpsProblem(raw.fps);
  if (badFps) throw new ValidationError([{ level: 'error', code: 'invalid-value', message: badFps }]);
  const fps = exactFps(raw.fps);
  if (![raw.width, raw.height].every((n) => Number.isInteger(n) && n >= 16 && n <= MAX_TEXTURE)) {
    throw new ValidationError([{ level: 'error', code: 'invalid-value', message: `The video size must be whole pixels from 16 to ${MAX_TEXTURE}, not ${raw.width}×${raw.height}.` }]);
  }
  const wrongEase = easingProblem(theme.motion.ease);
  if (wrongEase) { bad(`The theme has an ${wrongEase}.`); theme.motion.ease = 'outExpo'; }
  const bpm = Number.isFinite(theme.sound.bpm) && theme.sound.bpm > 0 ? theme.sound.bpm : 100;
  if (bpm !== theme.sound.bpm) bad(`The theme's bpm must be a positive number, not ${theme.sound.bpm}; 100 is used instead.`);

  /** Replaces an animation that cannot be evaluated, and says so. */
  const checked = <T extends object>(holder: T | undefined, key: keyof T, otherwise: number, what: string, scene: string, element?: string) => {
    if (!holder || holder[key] === undefined) return;
    const why = animProblem(holder[key]);
    if (!why) return;
    bad(`${what} ${why}.`, scene, element);
    holder[key] = otherwise as T[keyof T];
  };
  const graded = (grade: Grade | undefined, what: string, scene?: string, element?: string) => {
    const why = gradeProblem(grade);
    if (why) bad(`${what} ${why}.`, scene, element);
    return !!grade && !why;
  };
  const effects = (e: Effects, scene: string): Effects => {
    for (const key of ['halation', 'letterbox'] as const) if (e[key] !== undefined && !(Number.isFinite(e[key]) && e[key] >= 0)) { bad(`The effect ${key} is ${JSON.stringify(e[key])}: use a number${key === 'letterbox' ? ' like 2.39 (width by height)' : ' from 0 to 1'}.`, scene); delete e[key]; }
    for (const key of ['bloom', 'grain', 'vignette', 'aberration', 'exposure', 'contrast', 'saturation', 'temperature'] as const) number(e, key, 0, 'The effects', scene);
    number(e, 'lutAmount', 1, 'The effects', scene);
    const strange = Object.keys(e).filter((key) => !EFFECT_NAMES.includes(key));
    if (strange.length) findings.push({ level: 'warning', code: 'invalid-value', scene, message: `There is no effect "${strange.join('", "')}", so it does nothing.`, fix: `The effects: ${EFFECT_NAMES.join(', ')}.` });
    if (e.grade && !graded(e.grade, 'The grade', scene)) delete e.grade;
    return e;
  };
  /** A plain number that the compositor is handed as it is. What JSON cannot hold (NaN, Infinity) arrives as null. */
  const number = <T extends object>(holder: T, key: keyof T & string, otherwise: number, what: string, scene?: string, element?: string, [least, most] = [-Infinity, Infinity]) => {
    const v = holder[key] as unknown;
    if (v === undefined || (typeof v === 'number' && Number.isFinite(v) && v >= least && v <= most)) return;
    bad(`${what}: ${key} is ${v === null ? 'not a finite number' : JSON.stringify(v)}${typeof v === 'number' ? `: use ${most === Infinity ? `${least} or more` : `${least} to ${most}`}` : ''}.`, scene, element);
    holder[key] = otherwise as T[keyof T & string];
  };
  const triple = (v: Vec3 | undefined, what: string, scene: string, element: string) => {
    if (v) for (const k of [0, 1, 2] as const) checked(v, k, 0, `${what} ${'xyz'[k]}`, scene, element);
  };
  const object3d = (o: ObjectSpec, scene: string, element: string) => {
    const name = o.type === 'model' || o.type === 'world' || o.type === 'gltf' ? o.src : `a ${o.type}`;
    triple(o.position, `The position of ${name}:`, scene, element);
    triple(o.rotation, `The rotation of ${name}:`, scene, element);
    checked(o, 'scale', 1, `The scale of ${name}`, scene, element);
    if ('material' in o) checked(o.material, 'intensity', 2, `The intensity of ${name}`, scene, element);
    if (o.type === 'group') for (const child of o.children) object3d(child, scene, element);
    if (o.type === 'world') for (const [path, why] of strayAnims(o.props).slice(0, 6)) bad(`In the props of ${name}, ${path} ${why}.`, scene, element, 'A value it is made from is missing or is not a number.');
    if (o.type !== 'model') return;
    for (const [part, motion] of Object.entries(o.parts)) {
      triple(motion.position, `The position of "${part}":`, scene, element);
      triple(motion.rotation, `The rotation of "${part}":`, scene, element);
      for (const key of ['scale', 'glow', 'visible'] as const) checked(motion, key, 1, `The ${key} of "${part}"`, scene, element);
      triple(motion.reach, `The place that "${part}" reaches for:`, scene, element);
      for (const shape of Object.keys(motion.morphs ?? {})) checked(motion.morphs, shape, 0, `The shape "${shape}" of "${part}"`, scene, element);
    }
    for (const [finish, look] of Object.entries(o.materials)) checked(look, 'intensity', 2, `The intensity of "${finish}"`, scene, element);
  };

  // Scenes begin on whole frames: a cut between two frames has no picture of its own, and a scene's pictures must not
  // depend on where in the video it stands. The authored clock keeps running underneath, so rounding never adds up.
  let clock = 0;
  let edge = 0;
  const names = new Set<string>();
  const spans: { first: number; frames: number }[] = [];
  const starts = raw.scenes.map((s) => {
    if (!Number.isFinite(s.duration) || s.duration <= 0) {
      bad(`Scene "${s.id}" needs a duration above zero, not ${s.duration}; 1 second is used instead.`, s.id);
      s.duration = 1;
    }
    if (s.duration > LONGEST) { bad(`Scene "${s.id}" lasts ${s.duration} seconds; the longest scene is ${LONGEST / 3600} hours.`, s.id); s.duration = 1; }
    // Its cues, its sounds and the pictures of its elements go by its name.
    if (names.has(s.id)) findings.push({ level: 'error', code: 'duplicate-id', scene: s.id, message: `Two scenes are called "${s.id}": one would be drawn with the pictures of the other.`, fix: 'Give each scene its own id.' });
    names.add(s.id);
    if (s.transition?.type === 'glsl' && !/\bvec4\s+transition\s*\(\s*vec2/.test(s.transition.glsl ?? '')) {
      bad('A glsl transition needs `glsl` with a function `vec4 transition(vec2 uv)`.', s.id, undefined, 'Import the shader: import melt from "./melt.glsl"; transition={{ type: "glsl", glsl: melt }}.');
      s.transition = null;
    }
    const wrongEase = easingProblem(s.transition?.ease);
    if (wrongEase) { bad(`The transition has an ${wrongEase}.`, s.id); delete s.transition!.ease; }
    if (s.transition && s.transition.type !== 'glsl' && !TRANSITIONS.includes(s.transition.type)) {
      bad(`Unknown transition "${s.transition.type}".`, s.id, undefined, `Use one of: ${TRANSITIONS.join(', ')}.`);
      s.transition = null;
    }
    if (s.transition && !(s.transition.duration > 0)) { bad(`The transition into "${s.id}" needs a duration above zero.`, s.id); s.transition.duration = 0.6; }
    if (s.transition?.direction && !['left', 'right', 'up', 'down'].includes(s.transition.direction)) { bad(`Unknown direction "${s.transition.direction}".`, s.id, undefined, 'Use left, right, up or down.'); delete s.transition.direction; }
    // It would still be going on when its scene is over.
    if (s.transition && edge > 0 && s.transition.duration > s.duration + 1e-6) {
      findings.push({ level: 'warning', code: 'invalid-value', scene: s.id, message: `The transition into "${s.id}" takes ${s.transition.duration} s, but the scene lasts only ${s.duration} s; it is shortened to that.`, fix: 'Make the transition shorter or the scene longer.' });
      s.transition.duration = s.duration;
    }
    for (const key of ['x', 'y', 'scale', 'rotate'] as const) checked(s.camera, key, key === 'scale' ? 1 : 0, `The camera's ${key}`, s.id);
    for (const layer of s.layers) {
      if (layer.kind === 'backdrop' && !BACKDROPS.includes(layer.type)) bad(`Unknown backdrop "${layer.type}".`, s.id, layer.id, `Use one of: ${BACKDROPS.join(', ')}.`);
      if (layer.kind === 'particles' && !PARTICLES.includes(layer.type)) bad(`Unknown particle type "${layer.type}".`, s.id, layer.id, `Use one of: ${PARTICLES.join(', ')}.`);
      if (layer.kind === 'backdrop' || layer.kind === 'particles') {
        number(layer, 'speed', 1, `The ${layer.kind}`, s.id, layer.id);
        if (layer.kind === 'backdrop') number(layer, 'intensity', 1, 'The backdrop', s.id, layer.id);
        else {
          number(layer, 'count', 160, 'The particles', s.id, layer.id, [0, 200_000]);
          layer.count = Math.floor(layer.count);
          number(layer, 'size', 1, 'The particles', s.id, layer.id, [0, 1000]);
          number(layer, 'seed', 1, 'The particles', s.id, layer.id);
          number(layer, 'at', 0, 'The particles', s.id, layer.id);
        }
        if (!layer.colors.length) layer.colors = [theme.colors.text, theme.colors.accent, theme.colors.accent2];
      }
      if (layer.kind === '3d') {
        for (const note of layer.spec.notes ?? []) findings.push({ level: 'warning', code: 'scene3d', scene: s.id, element: layer.id, message: note });
        layer.spec.samples = Math.max(1, Math.min(64, Math.round(layer.spec.samples) || 1));
        const { camera, look, objects } = layer.spec;
        triple(camera.position, 'The camera position:', s.id, layer.id);
        triple(camera.target, 'The camera target:', s.id, layer.id);
        for (const key of ['radius', 'height', 'azimuth'] as const) checked(camera.orbit, key, key === 'radius' ? 8 : 0, `The camera's ${key}`, s.id, layer.id);
        checked(camera, 'fov', 35, "The camera's fov", s.id, layer.id);
        for (const key of ['exposure', 'glow', 'flare', 'streak'] as const) checked(look, key, 0, `The look's ${key}`, s.id, layer.id);
        for (const key of ['ink', 'paint', 'wash'] as const) if (look[key] !== undefined) checked(look, key, key === 'wash' ? 1 : 0, `The look's ${key}`, s.id, layer.id);
        for (const o of objects) object3d(o, s.id, layer.id);
      }
    }
    const first = edge;
    clock += s.duration;
    edge = Math.max(first + 1, Math.round(clock * fps));
    spans.push({ first, frames: edge - first });
    s.duration = (edge - first) / fps;
    cues[`${s.id}.start`] = first / fps;
    cues[`${s.id}.end`] = edge / fps;
    return first / fps;
  });
  const total = edge / fps;
  // Music gives the video a beat that anything can be placed on.
  const beat = 60 / bpm;
  for (let i = 0; i * beat < total && i < 20000; i++) cues[`beat.${i}`] = i * beat;

  // Staggered elements are offset by their position in document order within their group.
  const seen = new Map<string, number>();
  for (const scene of raw.scenes) {
    for (const layer of scene.layers) {
      if (layer.kind !== 'html') continue;
      for (const p of layer.planes) {
        const group = p.spec.stagger;
        if (!group) continue;
        const index = seen.get(group.group) ?? 0;
        seen.set(group.group, index + 1);
        p.spec.offset = (p.spec.offset ?? 0) + index * (group.step ?? theme.motion.stagger);
        delete p.spec.stagger;
      }
    }
  }

  const named = new Set<string>();
  for (const scene of raw.scenes) {
    for (const layer of scene.layers) {
      if (layer.kind !== 'html') continue;
      for (const p of layer.planes) {
        const m = p.spec;
        if (m.id) {
          if (named.has(m.id)) findings.push({ level: 'warning', code: 'duplicate-id', scene: scene.id, element: m.id, message: `Two elements are called "${m.id}", so their cues overwrite each other.`, fix: 'Give each element its own id.' });
          named.add(m.id);
        }
        for (const key of ['duration', 'exitDuration'] as const) {
          if (m[key] !== undefined && !(Number.isFinite(m[key]) && m[key]! > 0)) {
            bad(`${key} must be above zero, not ${m[key]}.`, scene.id, m.id ?? p.id);
            delete m[key];
          }
        }
        for (const key of Object.keys(m.animate ?? {}) as Prop[]) checked(m.animate, key, ONES.includes(key) ? 1 : 0, `The animated ${key}`, scene.id, m.id ?? p.id);
        if (m.until === null) delete m.until; // Infinity: never
        for (const key of ['offset', 'until', 'distance', 'depth'] as const) {
          if (m[key] !== undefined && !Number.isFinite(m[key])) { bad(`"${key}" is not a number.`, scene.id, m.id ?? p.id); delete m[key]; }
        }
        if (m.at === null || (typeof m.at === 'number' && !Number.isFinite(m.at))) { bad(`"at" is not a number.`, scene.id, m.id ?? p.id); m.at = 0; }
        for (const kind of ['enter', 'exit'] as const) {
          const name = m[kind];
          if (name !== undefined && !PRESETS.includes(name)) {
            bad(`Unknown ${kind} preset "${name}".`, scene.id, m.id ?? p.id, `Use one of: ${PRESETS.join(', ')}.`);
            delete m[kind];
          }
        }
      }
    }
  }

  // Entrance cues may depend on each other, so resolve until nothing changes.
  const resolved = new Map<RawPlane, number>();
  let pending = raw.scenes.flatMap((s, i) =>
    s.layers.flatMap((l) => (l.kind === 'html' ? l.planes.map((p) => ({ p, scene: i })) : [])),
  );
  while (pending.length) {
    const next: typeof pending = [];
    for (const item of pending) {
      const { p, scene } = item;
      const at = p.spec.at ?? 0;
      let start: number;
      if (typeof at === 'number') start = at - (p.spec.clock === 'video' ? starts[scene]! : 0);
      else {
        const cue = parseCue(at);
        const when = cue ? cues[cue.name] : undefined;
        if (when === undefined) { next.push(item); continue; }
        start = when + cue!.offset - starts[scene]!;
      }
      start += p.spec.offset ?? 0;
      resolved.set(p, start);
      if (p.spec.id) {
        const duration = p.spec.duration ?? theme.motion.duration;
        cues[`${p.spec.id}.enter`] = starts[scene]! + start;
        cues[`${p.spec.id}.land`] = starts[scene]! + start + (p.spec.enter ? duration : 0);
      }
    }
    if (next.length === pending.length) {
      for (const { p, scene } of next) {
        findings.push({
          level: 'error', code: 'unknown-cue', scene: raw.scenes[scene]!.id, element: p.id,
          message: `Cue "${p.spec.at}" does not exist or depends on itself.`,
          fix: 'Use a number, or a cue such as "<id>.land", "<scene>.start" or "beat.4".',
        });
        resolved.set(p, 0);
      }
      break;
    }
    pending = next;
  }

  const scenes = raw.scenes.map((s, i) => ({
    id: s.id,
    start: starts[i]!,
    duration: s.duration,
    ...spans[i]!,
    transition: i === 0 ? null : s.transition,
    effects: effects({ ...theme.effects, ...s.effects }, s.id),
    camera: s.camera,
    layers: s.layers.map((layer) => {
      if (layer.kind !== 'html') return layer;
      const elsewhere = (p: RawPlane) => p.spec.clock === 'video' && (resolved.get(p)! >= s.duration || (p.spec.until ?? FOREVER) - starts[i]! <= 0);
      const planes = layer.planes.filter((p) => !elsewhere(p)).map((p): PlaneDoc => {
        const m = p.spec;
        const duration = m.duration ?? theme.motion.duration;
        const exitDuration = m.exitDuration ?? Math.min(0.45, duration * 0.6);
        const distance = m.distance ?? theme.motion.distance;
        const start = resolved.get(p) ?? 0;
        const until = m.until === undefined ? (m.exit ? s.duration : FOREVER) : m.until - (m.clock === 'video' ? starts[i]! : 0);
        return {
          id: p.id, parent: p.parent, isBase: p.isBase, rect: p.rect, box: p.box, clips: p.clips,
          live: p.live, solid: p.solid, text: p.text, ...(m.spoken ? { spoken: m.spoken } : {}), start,
          end: until,
          enter: preset(m.enter ?? 'none', duration, distance, theme.motion.ease, false),
          animate: m.animate ?? {},
          exit: m.exit ? preset(m.exit, exitDuration, distance, theme.motion.ease, true) : {},
          exitStart: m.exit ? until - exitDuration : FOREVER,
          blend: m.blend ?? 'normal',
          ...(graded(m.grade, `The grade of "${p.id}"`, s.id, p.id) ? { grade: m.grade } : {}),
          depth: m.depth ?? 0,
          capture: { key: null, scale: 1 },
        };
      });
      const byId = new Map(planes.map((p) => [p.id, p]));
      const raws = new Map(layer.planes.map((p) => [p.id, p]));
      // An element inside a nearer or farther one moves with it.
      for (const p of planes) if (p.parent && raws.get(p.id)!.spec.depth === undefined) p.depth = byId.get(p.parent)?.depth ?? 0;
      const tail = raw.scenes[i + 1]?.transition?.duration ?? 0;
      for (const p of planes) {
        const parents: PlaneDoc[] = [];
        for (let q = p.parent ? byId.get(p.parent) : undefined; q; q = q.parent ? byId.get(q.parent) : undefined) parents.push(q);
        // A device screen is seen from any distance and angle: photograph it twice as fine where that is cheap.
        p.capture.scale = layer.texture ? (p.rect[2] * p.rect[3] * 4 <= 9e6 ? 2 : 1) : photographScale(p, parents, s, raw.height, tail);
      }
      return { ...layer, planes };
    }),
  }));

  const audio = [...raw.audio, ...raw.scenes.flatMap((s) => s.audio)].map((a) => {
    const name = `The sound ${a.src ?? a.sound ?? a.style ?? a.bus ?? a.type}`;
    for (const [key, otherwise] of [['gain', 1], ['pan', 0], ['pitch', 0], ['from', 0], ['fadeIn', 0], ['fadeOut', 0], ['seed', 1]] as const) number(a, key, otherwise, name, a.scene ?? undefined);
    if (a.arc?.some((p) => !Number.isFinite(p?.[0]) || !Number.isFinite(p?.[1]))) { bad(`${name}: arc is a list of [position, energy] pairs, both from 0 to 1.`, a.scene ?? undefined); delete a.arc; }
    if (a.volume?.some((p) => !Number.isFinite(p?.[0]) || !Number.isFinite(p?.[1]))) bad(`${name}: volume is a list of [seconds, level] points.`, a.scene ?? undefined);
    const wrong = speedProblem(a.speed);
    if (!wrong) return a;
    bad(`The speed of ${a.src ?? a.type} ${wrong}.`, a.scene ?? undefined);
    return { ...a, speed: undefined };
  }).map((a) => ({
    ...a,
    gain: Number.isFinite(a.gain) ? Math.max(0, Math.min(4, a.gain)) : 1,
    ...(a.pan === undefined ? {} : { pan: Number.isFinite(a.pan) ? Math.max(-1, Math.min(1, a.pan)) : 0 }),
    ...(a.pitch === undefined ? {} : { pitch: Number.isFinite(a.pitch) ? Math.max(-48, Math.min(48, a.pitch)) : 0 }),
    ...(a.volume === undefined ? {} : { volume: a.volume.filter((p) => Number.isFinite(p?.[0]) && Number.isFinite(p?.[1])) }),
  }));
  return {
    doc: { width: raw.width, height: raw.height, fps, duration: total, theme, scenes, audio, cues },
    findings,
  };
}

/** Index of the scene that frame number `frame` belongs to. */
export function sceneOf(doc: VideoDoc, frame: number): number {
  for (let i = doc.scenes.length - 1; i > 0; i--) if (frame >= doc.scenes[i]!.first) return i;
  return 0;
}

/** The share of a frame's time that the shutter is open when a video has motion blur. */
export const SHUTTER = 0.5;
/**
 * Whether the scene before is still seen `local` seconds into a scene: during the transition, and in the frame after it
 * while an open shutter reaches back. The engine loads by this and the compositor draws by it.
 */
export const overlaps = (scene: VideoDoc['scenes'][number], local: number, fps: number, motionBlur: number): boolean =>
  !!scene.transition && local - (motionBlur > 1 ? SHUTTER / 2 / fps : 0) < scene.transition.duration;

/** A small whole number from a name: the same scene gets the same grain and random numbers wherever it stands. */
export function seedOf(name: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
  return (h ^ (h >>> 15)) >>> 0;
}

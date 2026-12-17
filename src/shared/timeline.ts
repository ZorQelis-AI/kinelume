// Turns the raw scene report into a timed scene document: presets, cues, plane state.
import { evaluate, type Anim, type EaseName, type Key } from './anim';
import type {
  Finding, PlaneDoc, PresetName, Prop, RawDocument, RawPlane, SceneDoc, Theme, Tracks, VideoDoc,
} from './types';

/** "Stays until the end". The document crosses into the browser as JSON, which cannot hold Infinity. */
export const FOREVER = 1e9;

/** Keyframes for a named entrance (`out = false`) or exit (`out = true`). */
export function preset(
  name: PresetName,
  duration: number,
  distance: number,
  easing: EaseName,
  out: boolean,
): Tracks {
  const run = (from: number, rest: number, e: EaseName = easing, d = duration): Anim => {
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

/** Largest size a plane reaches on screen (its own scale and the camera's), so it is captured sharp enough. */
export function peakScale(p: PlaneDoc, duration: number, camera: SceneDoc['camera'] = {}): number {
  let peak = 1;
  const step = Math.max(0.05, duration / 400);
  for (let t = Math.max(0, p.start); t <= duration + 1e-6; t += step) {
    const s = planeState(p, t);
    const zoom = 1 + (evaluate(camera.scale, t, 1) - 1) * (1 + p.depth);
    if (s) peak = Math.max(peak, Math.max(s.scaleX, s.scaleY) * zoom);
  }
  const wanted = Math.min(3, Math.ceil(peak * 50 - 1e-6) / 50);
  // A photograph larger than the GPU's texture limit cannot be drawn.
  return Math.max(0.25, Math.min(wanted, MAX_TEXTURE / Math.max(1, p.rect[2], p.rect[3])));
}

const CUE = /^\s*([A-Za-z_][\w.-]*?)\s*(?:([+-])\s*(\d+(?:\.\d+)?|\.\d+))?\s*$/;

/** "title.land+0.2" → { name: "title.land", offset: 0.2 }; anything malformed is null. */
export function parseCue(value: string): { name: string; offset: number } | null {
  const m = CUE.exec(value);
  if (!m) return null;
  const offset = m[2] ? Number(m[3]) * (m[2] === '-' ? -1 : 1) : 0;
  return Number.isFinite(offset) ? { name: m[1]!, offset } : null;
}

export class ValidationError extends Error {
  constructor(readonly findings: Finding[]) {
    super(findings.map((f) => f.message).join('\n'));
  }
}

const TRANSITIONS = ['fade', 'dip', 'wipe', 'push', 'zoom', 'iris'];
const PRESETS = ['none', 'fade', 'rise', 'drop', 'left', 'right', 'scale', 'pop', 'blur', 'reveal', 'tilt'];
const BACKDROPS = ['gradient', 'aurora', 'grid', 'spotlight'];
const PARTICLES = ['dust', 'bokeh', 'confetti', 'sparks'];
/** Largest photograph the GPU can be asked to hold (a safe limit for most graphics cards). */
const MAX_TEXTURE = 8192;

export function resolveDocument(raw: RawDocument): { doc: VideoDoc; findings: Finding[] } {
  const findings: Finding[] = [...raw.findings];
  const bad = (message: string, scene?: string, element?: string, fix?: string) =>
    findings.push({ level: 'error', code: 'invalid-value', scene, element, message, fix });
  const theme: Theme = raw.theme;
  const cues: Record<string, number> = {};

  if (!Number.isInteger(raw.fps) || raw.fps < 1 || raw.fps > 240) {
    throw new ValidationError([{ level: 'error', code: 'invalid-value', message: `fps must be a whole number from 1 to 240, not ${raw.fps}.` }]);
  }
  if (![raw.width, raw.height].every((n) => Number.isInteger(n) && n >= 16 && n <= MAX_TEXTURE)) {
    throw new ValidationError([{ level: 'error', code: 'invalid-value', message: `The video size must be whole pixels from 16 to ${MAX_TEXTURE}, not ${raw.width}×${raw.height}.` }]);
  }
  const bpm = Number.isFinite(theme.sound.bpm) && theme.sound.bpm > 0 ? theme.sound.bpm : 100;
  if (bpm !== theme.sound.bpm) bad(`The theme's bpm must be a positive number, not ${theme.sound.bpm}; 100 is used instead.`);

  let clock = 0;
  const starts = raw.scenes.map((s) => {
    if (!Number.isFinite(s.duration) || s.duration <= 0) {
      bad(`Scene "${s.id}" needs a duration above zero, not ${s.duration}; 1 second is used instead.`, s.id);
      s.duration = 1;
    }
    if (s.transition && !TRANSITIONS.includes(s.transition.type)) {
      bad(`Unknown transition "${s.transition.type}".`, s.id, undefined, `Use one of: ${TRANSITIONS.join(', ')}.`);
      s.transition = null;
    }
    if (s.transition && !(s.transition.duration > 0)) s.transition.duration = 0.6;
    for (const layer of s.layers) {
      if (layer.kind === 'backdrop' && !BACKDROPS.includes(layer.type)) bad(`Unknown backdrop "${layer.type}".`, s.id, layer.id, `Use one of: ${BACKDROPS.join(', ')}.`);
      if (layer.kind === 'particles' && !PARTICLES.includes(layer.type)) bad(`Unknown particle type "${layer.type}".`, s.id, layer.id, `Use one of: ${PARTICLES.join(', ')}.`);
      if (layer.kind === 'backdrop' || layer.kind === 'particles') {
        if (!layer.colors.length) layer.colors = [theme.colors.text, theme.colors.accent, theme.colors.accent2];
      }
      if (layer.kind === '3d') {
        for (const note of layer.spec.notes ?? []) findings.push({ level: 'warning', code: 'scene3d', scene: s.id, element: layer.id, message: note });
        layer.spec.samples = Math.max(1, Math.min(64, Math.round(layer.spec.samples) || 1));
      }
    }
    const start = clock;
    clock += s.duration;
    cues[`${s.id}.start`] = start;
    cues[`${s.id}.end`] = clock;
    return start;
  });
  // Music gives the video a beat that anything can be placed on.
  const beat = 60 / bpm;
  for (let i = 0; i * beat < clock && i < 20000; i++) cues[`beat.${i}`] = i * beat;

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
        if (typeof m.at === 'number' && !Number.isFinite(m.at)) { bad(`"at" is not a number.`, scene.id, m.id ?? p.id); m.at = 0; }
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
      if (typeof at === 'number') start = at;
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
    transition: i === 0 ? null : s.transition,
    effects: { ...theme.effects, ...s.effects },
    camera: s.camera,
    layers: s.layers.map((layer) => {
      if (layer.kind !== 'html') return layer;
      return {
        ...layer,
        planes: layer.planes.map((p): PlaneDoc => {
          const m = p.spec;
          const duration = m.duration ?? theme.motion.duration;
          const exitDuration = m.exitDuration ?? Math.min(0.45, duration * 0.6);
          const distance = m.distance ?? theme.motion.distance;
          const start = resolved.get(p) ?? 0;
          const until = m.until ?? (m.exit ? s.duration : FOREVER);
          const plane: PlaneDoc = {
            id: p.id, parent: p.parent, isBase: p.isBase, rect: p.rect, box: p.box, clip: p.clip,
            live: p.live, text: p.text, start,
            end: until,
            enter: preset(m.enter ?? 'none', duration, distance, theme.motion.ease, false),
            animate: m.animate ?? {},
            exit: m.exit ? preset(m.exit, exitDuration, distance, theme.motion.ease, true) : {},
            exitStart: m.exit ? until - exitDuration : FOREVER,
            blend: m.blend ?? 'normal',
            depth: m.depth ?? 0,
            capture: { key: null, scale: 1 },
          };
          plane.capture.scale = peakScale(plane, s.duration, s.camera);
          return plane;
        }),
      };
    }),
  }));

  const audio = [...raw.audio, ...raw.scenes.flatMap((s) => s.audio)].map((a) => ({
    ...a,
    gain: Number.isFinite(a.gain) ? Math.max(0, Math.min(4, a.gain)) : 1,
  }));
  return {
    doc: { width: raw.width, height: raw.height, fps: raw.fps, duration: clock, theme, scenes, audio, cues },
    findings,
  };
}

/** Index of the scene on screen at frame time `t`. */
export function sceneAt(doc: VideoDoc, t: number): number {
  for (let i = doc.scenes.length - 1; i >= 0; i--) if (t >= doc.scenes[i]!.start - 1e-6) return i;
  return 0;
}

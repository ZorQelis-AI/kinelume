// `kinelume/edit`: cutting. An edit is data: tracks of clips, each a stretch of a file at a place in time. The operations
// here are those of an editing room (split, trim, ripple, roll, slip, slide, lift); every one takes an edit and returns a
// new one, so there is nothing to undo that cannot be undone. `<Sequence>` shows an edit, `kinelume edit` works on it from
// the command line, and the preview's timeline works on it by hand: all three do the same things.
import type { AudioFx, Blend, Duck, Effects, Tracks, TransitionSpec } from '../shared/types';
import type { Grade } from '../shared/grade';
import { sourceTime, type Speed } from '../shared/timemap';

export interface Clip {
  id: string;
  /** A file of the project; or, on a graphics track, `part`: the name of a component given to `<Sequence parts>`. */
  src?: string;
  part?: string;
  props?: Record<string, unknown>;
  /** Where it stands in the video, and how long, in seconds. */
  at: number;
  duration: number;
  /** Where it starts in its file, in seconds. */
  from?: number;
  speed?: Speed;
  keepPitch?: boolean;
  /** Clips with the same link are cut, moved and removed together: a picture and the sound recorded with it. */
  link?: string;
  /** How it takes over from the clip before it on its track. */
  transition?: TransitionSpec;
  /** Level (1 as it is, 0 silent), over time on top of it, and what is done to the sound. */
  gain?: number;
  volume?: [seconds: number, level: number][];
  fadeIn?: number;
  fadeOut?: number;
  fx?: AudioFx;
  pan?: number;
  /** Pictures: how they fill the frame, where they are, their colours. */
  fit?: 'cover' | 'contain' | 'fill';
  box?: { x: number; y: number; width: number; height: number };
  /** Changes over the clip's own time: `{ scale: keys([0, 1], [3, 1.1]) }`. */
  animate?: Tracks;
  grade?: Grade;
  effects?: Effects;
  blend?: Blend;
  chromaKey?: boolean | string;
  /** Left out of the video, but kept in the edit. */
  off?: boolean;
  note?: string;
}
export interface Track {
  id: string;
  kind: 'video' | 'graphics' | 'audio';
  clips: Clip[];
  /** For audio: what kind of sound, which decides about ducking. */
  role?: 'voice' | 'music' | 'sfx';
  gain?: number;
  fx?: AudioFx;
  duck?: Duck;
  muted?: boolean;
  hidden?: boolean;
  /** Not changed by ripples. */
  locked?: boolean;
}
export interface Edit {
  version: 1;
  /** Cuts fall on whole frames of this rate. */
  fps: number;
  tracks: Track[];
  markers?: { at: number; name: string }[];
}

export class EditError extends Error {}

const round = (edit: Edit, t: number) => Math.round(Math.round(t * edit.fps) / edit.fps * 1e6) / 1e6;
const frame = (edit: Edit) => 1 / edit.fps;
export const endOf = (clip: Clip) => clip.at + clip.duration;
/** How long the edit is. */
export const lengthOf = (edit: Edit) => Math.max(0, ...edit.tracks.flatMap((t) => t.clips.map(endOf)));

/** Starts an edit; `clips` may leave out `at` (one after another) and `id`. */
export function edit({ fps = 30, tracks, markers }: { fps?: number; tracks: (Omit<Track, 'clips'> & { clips: (Omit<Clip, 'id' | 'at'> & Partial<Pick<Clip, 'id' | 'at'>>)[] })[]; markers?: Edit['markers'] }): Edit {
  const made: Edit = { version: 1, fps, tracks: [], ...(markers ? { markers } : {}) }, names = new Set<string>();
  made.tracks = tracks.map((track) => {
    let next = 0;
    const clips = track.clips.map((c): Clip => {
      let id = c.id ?? (c.src ?? c.part ?? track.id).split('/').pop()!.replace(/\.\w+$/, '').replace(/[^\w-]+/g, '-');
      if (!c.id) for (let n = 2, base = id; names.has(id); n++) id = `${base}-${n}`;
      if (names.has(id)) throw new EditError(`Two clips are called "${id}".`);
      names.add(id);
      const at = round(made, c.at ?? next), clip = { ...c, id, at, duration: Math.max(frame(made), round(made, c.duration)) };
      next = endOf(clip);
      return clip;
    });
    return { ...track, clips };
  });
  return checked(made);
}
/** An edit read from a file: throws with what is wrong with it. */
export function checked(value: unknown): Edit {
  const e = value as Edit;
  if (!e || e.version !== 1 || !Array.isArray(e.tracks) || !(e.fps > 0)) throw new EditError('This is not an edit: it needs version 1, fps and tracks.');
  const seen = new Set<string>(), number = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (!number(e.fps) || e.fps > 1000) throw new EditError(`fps is ${JSON.stringify(e.fps)}: use a number of frames a second.`);
  for (const t of e.tracks) {
    if (typeof t?.id !== 'string' || !Array.isArray(t.clips)) throw new EditError('Every track needs an id, a kind and clips.');
    if (!['video', 'graphics', 'audio'].includes(t.kind)) throw new EditError(`Track "${t.id}" is of kind "${t.kind}": use video, graphics or audio.`);
    for (const c of t.clips) {
      if (typeof c?.id !== 'string' || !c.id) throw new EditError(`A clip on track "${t.id}" has no id.`);
      if (seen.has(c.id)) throw new EditError(`Two clips are called "${c.id}".`);
      seen.add(c.id);
      if (!number(c.at) || !number(c.duration) || !(c.at >= 0) || !(c.duration > 0)) throw new EditError(`Clip "${c.id}" needs a place (at) and a duration above zero.`);
      if (!c.src && !c.part) throw new EditError(`Clip "${c.id}" has neither a file (src) nor a component (part).`);
      if (c.from !== undefined && !(number(c.from) && c.from >= 0)) throw new EditError(`Clip "${c.id}" starts at ${JSON.stringify(c.from)} of its file (from): use seconds, 0 or more.`);
      const curve = (v: unknown) => Array.isArray(v) && v.length > 0 && v.every((p) => Array.isArray(p) && number(p[0]) && number(p[1]));
      if (c.speed !== undefined && !number(c.speed) && !curve(c.speed)) throw new EditError(`Clip "${c.id}" has a speed of ${JSON.stringify(c.speed)}: use a number, or [seconds, speed] points.`);
      if (c.volume !== undefined && !curve(c.volume)) throw new EditError(`The volume of clip "${c.id}" is a list of [seconds, level] points; for one level use gain.`);
    }
    const sorted = [...t.clips].sort((a, b) => a.at - b.at);
    sorted.forEach((c, i) => { const n = sorted[i + 1]; if (n && endOf(c) > n.at + 1e-4 && t.kind !== 'audio') throw new EditError(`"${c.id}" and "${n.id}" overlap on track ${t.id}. Put one on another track, or trim it.`); });
  }
  return e;
}

const find = (e: Edit, id: string) => {
  for (const track of e.tracks) { const clip = track.clips.find((c) => c.id === id); if (clip) return { track, clip }; }
  throw new EditError(`There is no clip "${id}". Clips: ${e.tracks.flatMap((t) => t.clips.map((c) => c.id)).join(', ') || 'none'}.`);
};
/** A track by its name. */
const named = (e: Edit, track: string) => { const found = e.tracks.find((t) => t.id === track); if (!found) throw new EditError(`There is no track "${track}". Tracks: ${e.tracks.map((t) => t.id).join(', ') || 'none'}.`); return found; };
/** The clip and the ones linked to it. */
const family = (e: Edit, id: string, alone = false) => { const { clip } = find(e, id); return alone || !clip.link ? [clip.id] : e.tracks.flatMap((t) => t.clips.filter((c) => c.link === clip.link).map((c) => c.id)); };
const map = (e: Edit, change: (c: Clip, t: Track) => Clip | Clip[] | null): Edit => ({ ...e, tracks: e.tracks.map((t) => ({ ...t, clips: t.clips.flatMap((c) => change(c, t) ?? []).sort((a, b) => a.at - b.at) })) });
const fresh = (e: Edit, base: string) => { const names = new Set(e.tracks.flatMap((t) => t.clips.map((c) => c.id))), stem = base.replace(/-\d+$/, ''); for (let n = 2; ; n++) if (!names.has(`${stem}-${n}`)) return `${stem}-${n}`; };
/** Moves everything after a moment, on every track that is not locked (or only on some). */
const shift = (e: Edit, from: number, by: number, only?: Set<string>, except?: Set<string>) => map(e, (c, t) => (t.locked || (only && !only.has(t.id)) || except?.has(c.id) || c.at < from - 1e-4 ? c : { ...c, at: Math.max(0, round(e, c.at + by)) }));
/** The part of a speed ramp or volume curve that is left after `cut` seconds were taken from its start. */
const later = (points: [number, number][], cut: number): [number, number][] => {
  const sorted = [...points].sort((a, b) => a[0] - b[0]), at = (t: number) => { let i = 0; while (i < sorted.length - 1 && t >= sorted[i + 1]![0]) i++; const [t0, a] = sorted[i]!, n = sorted[i + 1]; return t <= t0 || !n ? a : a + ((n[1] - a) * (t - t0)) / (n[0] - t0); };
  return [[0, at(cut)], ...sorted.filter(([t]) => t > cut).map(([t, v]): [number, number] => [t - cut, v])];
};
/** A clip without its first `cut` seconds. */
const headless = (e: Edit, c: Clip, cut: number): Clip => ({
  ...c, at: round(e, c.at + cut), duration: round(e, c.duration - cut),
  ...(c.src ? { from: Math.max(0, Math.round(sourceTime(cut, c.from ?? 0, c.speed) * 1e6) / 1e6) } : {}),
  ...(Array.isArray(c.speed) ? { speed: later(c.speed, cut) } : {}), ...(c.volume ? { volume: later(c.volume, cut) } : {}),
});

/** Cuts a clip in two (and what is linked to it), or with no clip every clip at that moment. */
export function split(e: Edit, at: number, { clip, alone }: { clip?: string; alone?: boolean } = {}): Edit {
  // At 23.976 frames a second a place and a length are rounded numbers, and their sum may miss a cut by a millionth.
  const t = round(e, at), under = (c: Clip) => c.at < t - 1e-4 && endOf(c) > t + 1e-4, hit = new Set(clip ? family(e, clip, alone) : e.tracks.filter((x) => !x.locked).flatMap((x) => x.clips.filter(under).map((c) => c.id)));
  if (clip && ![...hit].some((id) => under(find(e, id).clip))) throw new EditError(`"${clip}" is not there at ${t} s.`);
  let out = e;
  const links = new Map<string, string>();
  for (const id of hit) {
    const { clip: c } = find(out, id);
    if (!under(c)) continue;
    const name = fresh(out, c.id);
    if (c.link && !links.has(c.link)) links.set(c.link, `${c.link}'`);
    const { transition: _, fadeIn: __, ...rest } = headless(e, c, t - c.at);
    const second: Clip = { ...rest, id: name, ...(c.link ? { link: links.get(c.link)! } : {}) };
    const { fadeOut: ___, ...first } = c;
    out = map(out, (x) => (x.id === id ? [{ ...first, duration: round(e, t - c.at) }, second] : x));
  }
  return out;
}
/** Moves the start or the end of a clip. With `ripple` everything after it follows; without, a gap is left (or a neighbour is run into, which is refused). */
export function trim(e: Edit, id: string, { start, end, ripple = false, alone }: { start?: number; end?: number; ripple?: boolean; alone?: boolean }): Edit {
  const ids = new Set(family(e, id, alone)), { clip } = find(e, id);
  let out = e;
  if (end !== undefined) {
    const by = round(e, Math.max(clip.at + frame(e), end)) - endOf(clip), was = endOf(clip);
    out = map(out, (c) => (ids.has(c.id) ? { ...c, duration: Math.max(frame(e), round(e, c.duration + by)) } : c));
    if (ripple) out = shift(out, was, by, undefined, ids);
  }
  if (start !== undefined) {
    const cut = round(e, Math.min(endOf(clip) - frame(e), Math.max(0, start))) - clip.at, was = clip.at;
    if (clip.src && sourceTime(cut, clip.from ?? 0, clip.speed) < -1e-4) throw new EditError(`"${id}" cannot start earlier: its file begins there.`);
    out = map(out, (c) => (ids.has(c.id) ? headless(e, c, cut) : c));
    if (ripple) out = shift(map(out, (c) => (ids.has(c.id) ? { ...c, at: round(e, c.at - cut) } : c)), was + 1e-3, -cut, undefined, ids);
  }
  return checked(out);
}
/** Moves the cut between a clip and the next one: one gets longer, the other shorter, nothing else moves. */
export function roll(e: Edit, id: string, by: number): Edit {
  const { track, clip } = find(e, id), next = track.clips.filter((c) => c.at >= endOf(clip) - 1e-4).sort((a, b) => a.at - b.at)[0];
  if (!next || Math.abs(next.at - endOf(clip)) > 1e-3) throw new EditError(`Nothing follows directly after "${id}".`);
  const cut = round(e, Math.max(-(clip.duration - frame(e)), Math.min(next.duration - frame(e), by)));
  return checked(map(e, (c) => (c.id === clip.id ? { ...c, duration: round(e, c.duration + cut) } : c.id === next.id ? headless(e, c, cut) : c)));
}
/** Shows another stretch of the file in the same place: `by` seconds later in it. */
export function slip(e: Edit, id: string, by: number, { alone }: { alone?: boolean } = {}): Edit {
  const ids = new Set(family(e, id, alone)), { clip } = find(e, id);
  if (by < 0 && !(clip.from ?? 0)) throw new EditError(`"${id}" already starts at the beginning of its file.`);
  return checked(map(e, (c) => (ids.has(c.id) && c.src ? { ...c, from: Math.max(0, Math.round(((c.from ?? 0) + by) * 1e6) / 1e6) } : c)));
}
/** Moves a clip between its neighbours, which make room: the one before gets longer, the one after shorter (or the reverse). */
export function slide(e: Edit, id: string, by: number): Edit {
  const { track, clip } = find(e, id), sorted = [...track.clips].sort((a, b) => a.at - b.at), i = sorted.indexOf(clip), [before, after] = [sorted[i - 1], sorted[i + 1]];
  const free = [before && Math.abs(endOf(before) - clip.at) < 1e-3 ? before.duration - frame(e) : before ? clip.at - endOf(before) : clip.at, after && Math.abs(after.at - endOf(clip)) < 1e-3 ? after.duration - frame(e) : after ? after.at - endOf(clip) : Infinity] as const;
  const go = round(e, Math.max(-free[0], Math.min(free[1], by)));
  return checked(map(e, (c) => (c.id === id ? { ...c, at: round(e, c.at + go) }
    : c.id === before?.id && Math.abs(endOf(c) - clip.at) < 1e-3 ? { ...c, duration: round(e, c.duration + go) }
      : c.id === after?.id && Math.abs(c.at - endOf(clip)) < 1e-3 ? headless(e, c, go) : c)));
}
/** Puts a clip somewhere else in time or on another track. With `ripple` the gap it leaves closes, and room is made where it goes. */
export function move(e: Edit, id: string, { at, track, ripple = false, alone }: { at?: number; track?: string; ripple?: boolean; alone?: boolean }): Edit {
  const { clip, track: from } = find(e, id), ids = new Set(family(e, id, alone)), to = track ?? from.id;
  named(e, to);
  let target = round(e, Math.max(0, at ?? clip.at)), out = e;
  const by = () => target - clip.at;
  if (ripple) {
    out = map(e, (c) => (ids.has(c.id) ? null : c));
    out = shift(out, endOf(clip), -clip.duration, new Set([from.id]));
    if (target > clip.at) target = round(e, Math.max(0, target - clip.duration));
    // Between two clips, not in the middle of one.
    const row = out.tracks.find((t) => t.id === to)!.clips, under = row.find((c) => c.at < target - 1e-4 && endOf(c) > target + 1e-4);
    if (under) target = target - under.at < under.duration / 2 ? under.at : endOf(under);
    out = shift(out, target, clip.duration, new Set([to]));
  } else out = map(e, (c) => (ids.has(c.id) ? null : c));
  const moved = [...ids].map((i) => { const f = find(e, i); return { track: i === id ? to : f.track.id, clip: { ...f.clip, at: Math.max(0, round(e, f.clip.at + by())) } }; });
  return checked({ ...out, tracks: out.tracks.map((t) => ({ ...t, clips: [...t.clips, ...moved.filter((m) => m.track === t.id).map((m) => m.clip)].sort((a, b) => a.at - b.at) })) });
}
/** Takes a clip out: `ripple` closes the gap on every track (unless it is locked), otherwise it stays empty. */
export function remove(e: Edit, id: string, { ripple = false, alone }: { ripple?: boolean; alone?: boolean } = {}): Edit {
  const { clip } = find(e, id), ids = new Set(family(e, id, alone)), out = map(e, (c) => (ids.has(c.id) ? null : c));
  return ripple ? checked(shift(out, endOf(clip), -clip.duration)) : out;
}
/** Takes a stretch of time out of every track that is not locked, and closes it. */
export function cutOut(e: Edit, from: number, to: number): Edit {
  const [a, b] = [round(e, from), round(e, to)];
  if (!(b > a)) return e;
  const parts = split(split(e, a), b);
  return checked(shift(map(parts, (c, t) => (!t.locked && c.at >= a - 1e-4 && endOf(c) <= b + 1e-4 ? null : c)), b, a - b));
}
/** Adds a clip. `ripple` makes room for it; `overwrite` clears what is there. */
export function insert(e: Edit, track: string, clip: Omit<Clip, 'id'> & { id?: string }, { ripple = false, overwrite = false }: { ripple?: boolean; overwrite?: boolean } = {}): Edit {
  named(e, track);
  const names = new Set(e.tracks.flatMap((t) => t.clips.map((c) => c.id))), stem = clip.id ?? (clip.src ?? clip.part ?? 'clip').split('/').pop()!.replace(/\.\w+$/, '').replace(/[^\w-]+/g, '-');
  const made: Clip = { ...clip, id: names.has(stem) ? fresh(e, stem) : stem, at: round(e, clip.at), duration: Math.max(frame(e), round(e, clip.duration)) };
  let out = e;
  if (ripple) { const under = e.tracks.find((t) => t.id === track)!.clips.find((c) => c.at < made.at - 1e-4 && endOf(c) > made.at + 1e-4); if (under) out = split(out, made.at, { clip: under.id }); out = shift(out, made.at, made.duration); } else if (overwrite) {
    const one = (x: Edit): Edit => ({ ...x, tracks: x.tracks.map((t) => (t.id === track ? t : { ...t, locked: true })) }), cleared = split(split(one(out), made.at), endOf(made));
    out = { ...out, tracks: out.tracks.map((t) => (t.id === track ? { ...t, clips: cleared.tracks.find((x) => x.id === track)!.clips.filter((c) => !(c.at >= made.at - 1e-4 && endOf(c) <= endOf(made) + 1e-4)) } : t)) };
  }
  return checked({ ...out, tracks: out.tracks.map((t) => (t.id === track ? { ...t, clips: [...t.clips, made].sort((a, b) => a.at - b.at) } : t)) });
}
/** Changes the speed of a clip and, with it, how long it is: the same stretch of its file is shown. */
export function speed(e: Edit, id: string, value: number, { ripple = false, alone }: { ripple?: boolean; alone?: boolean } = {}): Edit {
  if (!value) throw new EditError('A speed of 0 is a still: use set(edit, id, { speed: 0 }).');
  const { clip } = find(e, id), ids = new Set(family(e, id, alone)), was = endOf(clip), seen = Math.abs(sourceTime(clip.duration, 0, clip.speed)), long = Math.max(frame(e), round(e, seen / Math.abs(value)));
  const start = clip.from ?? 0, from = value < 0 && !(typeof clip.speed === 'number' && clip.speed < 0) ? start + seen : start, by = long - clip.duration;
  const out = map(e, (c) => (ids.has(c.id) ? { ...c, speed: value, from, duration: long } : c));
  return checked(ripple ? shift(out, was, by, undefined, ids) : out);
}
/** Changes anything else about a clip. */
export function set(e: Edit, id: string, change: Partial<Omit<Clip, 'id'>>): Edit { find(e, id); return checked(map(e, (c) => (c.id === id ? { ...c, ...change } : c))); }
/** Lets a clip take over from the one before it (video), or fades both sounds into each other (audio). */
export function crossfade(e: Edit, id: string, seconds: number, type: TransitionSpec['type'] = 'fade'): Edit {
  const { track, clip } = find(e, id);
  const before = track.clips.filter((c) => c.at < clip.at).sort((a, b) => b.at - a.at)[0], longest = Math.min(clip.duration, before?.duration ?? Infinity);
  if (!(seconds > 0 && seconds <= longest)) throw new EditError(`A crossfade into "${id}" can take up to ${longest.toFixed(2)} s, the length of the shorter clip, not ${seconds} s.`);
  if (track.kind !== 'audio') return set(e, id, { transition: { type, duration: seconds } });
  return checked(map(e, (c) => (c.id === id ? { ...headless(e, c, -Math.min(seconds, c.from ?? 0, c.at)), fadeIn: seconds } : c.id === before?.id ? { ...c, fadeOut: seconds } : c)));
}
/** Pushes the clips of a track together. */
export function closeGaps(e: Edit, track: string): Edit { named(e, track); let next = 0; return { ...e, tracks: e.tracks.map((t) => (t.id !== track ? t : { ...t, clips: [...t.clips].sort((a, b) => a.at - b.at).map((c) => { const moved = { ...c, at: round(e, next) }; next = endOf(moved); return moved; }) })) }; }
/** Takes out stretches of a clip's own file: silences, coughs, words that nobody needs. Later stretches first, so that times stay true. */
export function cutFromSource(e: Edit, id: string, stretches: [from: number, to: number][]): Edit {
  const { clip } = find(e, id);
  if (clip.speed !== undefined && clip.speed !== 1) throw new EditError(`"${id}" does not run at normal speed: cut it before changing its speed.`);
  const start = clip.from ?? 0;
  return [...stretches].sort((a, b) => b[0] - a[0]).reduce((out, [a, b]) => {
    const [from, to] = [Math.max(clip.at, clip.at + a - start), Math.min(endOf(clip), clip.at + b - start)];
    return to - from > frame(e) ? cutOut(out, from, to) : out;
  }, e);
}
/** Moves cuts of a track to the nearest beat (or any list of moments), when one is near enough. */
export function toBeats(e: Edit, track: string, beats: number[], { within = 0.2 }: { within?: number } = {}): Edit {
  let out = e;
  const row = () => [...named(out, track).clips].sort((a, b) => a.at - b.at);
  for (let i = 0; i < row().length - 1; i++) {
    const c = row()[i]!, next = row()[i + 1]!, near = beats.reduce((best, b) => (Math.abs(b - endOf(c)) < Math.abs(best - endOf(c)) ? b : best), Infinity), by = near - endOf(c);
    if (Math.abs(by) > within || Math.abs(next.at - endOf(c)) > 1e-3) continue;
    try { out = roll(out, c.id, by); } catch { /* no picture left to show there: the cut stays */ }
  }
  return out;
}

/** The operations by name, as `kinelume edit` and the preview's timeline call them. */
export const OPERATIONS = { split, trim, roll, slip, slide, move, remove, cutOut, insert, speed, set, crossfade, closeGaps, cutFromSource, toBeats } as const;
export type OperationName = keyof typeof OPERATIONS;
export { fromEDL, fromOTIO, toEDL, toOTIO } from './exchange';

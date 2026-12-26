// Edits from and for other editors: OpenTimelineIO, which DaVinci Resolve, Premiere, Nuke and Avid tools read and write, and
// CMX 3600 lists, which everything reads.
import { checked, EditError, endOf, type Clip, type Edit, type Track } from './index';
import { sourceTime } from '../shared/timemap';

const time = (seconds: number, rate: number) => ({ OTIO_SCHEMA: 'RationalTime.1', rate, value: Math.round(seconds * rate) });
const range = (from: number, length: number, rate: number) => ({ OTIO_SCHEMA: 'TimeRange.1', start_time: time(from, rate), duration: time(length, rate) });

/** An edit as OpenTimelineIO. What it has no word for (grades, effects on sound) travels along as KineLume's metadata. */
export function toOTIO(e: Edit, { name = 'KineLume edit', url = (src: string) => src }: { name?: string; url?: (src: string) => string } = {}): string {
  const rate = e.fps;
  const track = (t: Track) => {
    const children: object[] = [];
    let at = 0;
    for (const c of [...t.clips].sort((a, b) => a.at - b.at)) {
      if (c.at > at + 1e-4) children.push({ OTIO_SCHEMA: 'Gap.1', source_range: range(0, c.at - at, rate) });
      if (c.transition && children.length) children.push({ OTIO_SCHEMA: 'Transition.1', name: c.transition.type, transition_type: c.transition.type === 'fade' ? 'SMPTE_Dissolve' : 'Custom_Transition', in_offset: time(0, rate), out_offset: time(c.transition.duration, rate) });
      const { id, src, part, at: _, duration, from = 0, speed, transition: __, note, ...rest } = c, used = Math.abs(sourceTime(duration, 0, speed));
      const effects = speed === undefined || speed === 1 ? [] : [{ OTIO_SCHEMA: 'LinearTimeWarp.1', name: 'speed', effect_name: 'LinearTimeWarp', time_scalar: typeof speed === 'number' ? speed : used / duration }];
      children.push({
        OTIO_SCHEMA: 'Clip.2', name: id, enabled: !c.off, source_range: range(typeof speed === 'number' && speed < 0 ? from - used : from, duration, rate), effects,
        media_references: { DEFAULT_MEDIA: src ? { OTIO_SCHEMA: 'ExternalReference.1', target_url: url(src) } : { OTIO_SCHEMA: 'MissingReference.1', name: part } }, active_media_reference_key: 'DEFAULT_MEDIA',
        metadata: { kinelume: { ...rest, ...(part ? { part } : {}), ...(speed === undefined ? {} : { speed, from }), ...(note ? { note } : {}) } },
      });
      at = endOf(c);
    }
    const { clips: ___, id, kind, ...rest } = t;
    return { OTIO_SCHEMA: 'Track.1', name: id, kind: kind === 'audio' ? 'Audio' : 'Video', children, metadata: { kinelume: { kind, ...rest } } };
  };
  return JSON.stringify({
    OTIO_SCHEMA: 'Timeline.1', name, global_start_time: time(0, rate),
    tracks: { OTIO_SCHEMA: 'Stack.1', name: 'tracks', children: e.tracks.map(track), markers: (e.markers ?? []).map((m) => ({ OTIO_SCHEMA: 'Marker.2', name: m.name, color: 'RED', marked_range: range(m.at, 0, rate) })) },
  }, null, 2);
}

/** An address as a path; a name that only looks like one ("100%.mp4") stays as it is. */
const plain = (url: string) => { try { return decodeURIComponent(url); } catch { return url; } };
/** An edit from OpenTimelineIO. `file` turns a media address into a path of the project. */
export function fromOTIO(text: string, { file = (url: string) => plain(url.replace(/^file:\/\/(localhost)?\/?/, '')) }: { file?: (url: string) => string } = {}): Edit {
  let json: any;
  try { json = JSON.parse(text); } catch { throw new EditError('This is not an OpenTimelineIO file (JSON).'); }
  if (!String(json.OTIO_SCHEMA).startsWith('Timeline')) throw new EditError(`This file holds a ${json.OTIO_SCHEMA ?? 'thing of an unknown kind'}, not a timeline.`);
  const seconds = (t: any) => (t ? t.value / t.rate : 0), names = new Set<string>();
  const rates: number[] = [], look = (v: any) => { if (v && typeof v === 'object') { if (String(v.OTIO_SCHEMA).startsWith('RationalTime') && v.rate > 0) rates.push(v.rate); Object.values(v).forEach(look); } };
  look(json.tracks);
  const fps = rates.find((r) => r <= 240) ?? 30, counts: Record<string, number> = {};
  const tracks = (json.tracks?.children ?? []).map((t: any): Track => {
    const own = t.metadata?.kinelume ?? {}, kind: Track['kind'] = own.kind ?? (t.kind === 'Audio' ? 'audio' : 'video'), letter = kind === 'audio' ? 'A' : kind === 'graphics' ? 'G' : 'V', clips: Clip[] = [];
    counts[letter] = (counts[letter] ?? 0) + 1;
    let at = 0, coming: Clip['transition'];
    for (const child of t.children ?? []) {
      const schema = String(child.OTIO_SCHEMA);
      if (schema.startsWith('Transition')) { coming = { type: ['SMPTE_Dissolve', undefined].includes(child.transition_type) ? 'fade' : child.name, duration: seconds(child.in_offset) + seconds(child.out_offset) } as Clip['transition']; continue; }
      const reference = child.media_references?.[child.active_media_reference_key ?? 'DEFAULT_MEDIA'] ?? child.media_reference, area = child.source_range ?? reference?.available_range, duration = seconds(area?.duration);
      if (schema.startsWith('Gap')) { at += duration; continue; }
      if (!schema.startsWith('Clip')) { at += duration; continue; }
      const mine = child.metadata?.kinelume ?? {}, warp = (child.effects ?? []).find((x: any) => x.time_scalar !== undefined)?.time_scalar;
      let id = String(child.name || 'clip').replace(/\.\w{2,4}$/, '').replace(/[^\w'-]+/g, '-');
      for (let n = 2, base = id; names.has(id); n++) id = `${base}-${n}`;
      names.add(id);
      if (duration > 0) clips.push({ id, ...(reference?.target_url ? { src: file(reference.target_url) } : { part: mine.part ?? reference?.name ?? 'missing' }), at, duration, from: seconds(area.start_time), ...(warp !== undefined && warp !== 1 ? { speed: warp } : {}), ...mine, ...(coming ? { transition: coming } : {}), ...(child.enabled === false ? { off: true } : {}) });
      coming = undefined;
      at += duration;
    }
    return { ...own, id: t.name || `${letter}${counts[letter]}`, kind, clips };
  });
  const markers = (json.tracks?.markers ?? []).map((m: any) => ({ at: seconds(m.marked_range?.start_time), name: String(m.name ?? '') }));
  return checked({ version: 1, fps, tracks, ...(markers.length ? { markers } : {}) });
}

const code = (seconds: number, fps: number) => {
  const whole = Math.round(fps), n = Math.round(seconds * fps), pad = (v: number) => String(v).padStart(2, '0');
  return `${pad(Math.floor(n / whole / 3600))}:${pad(Math.floor(n / whole / 60) % 60)}:${pad(Math.floor(n / whole) % 60)}:${pad(n % whole)}`;
};
/** The first video track (or another) as a CMX 3600 list. */
export function toEDL(e: Edit, { title = 'KINELUME', track }: { title?: string; track?: string } = {}): string {
  const from = track ? e.tracks.find((t) => t.id === track) : e.tracks.find((t) => t.kind === 'video') ?? e.tracks[0], lines = [`TITLE: ${title}`, 'FCM: NON-DROP FRAME', ''];
  if (!from) throw new EditError(`There is no track "${track}".`);
  [...from.clips].sort((a, b) => a.at - b.at).forEach((c, i) => {
    const used = Math.abs(sourceTime(c.duration, 0, c.speed)), n = String(i + 1).padStart(3, '0'), kind = from.kind === 'audio' ? 'A ' : 'V ';
    const how = c.transition && i ? `D    ${String(Math.round(c.transition.duration * e.fps)).padStart(3, '0')}` : 'C        ';
    lines.push(`${n}  AX       ${kind}    ${how} ${code(c.from ?? 0, e.fps)} ${code((c.from ?? 0) + used, e.fps)} ${code(c.at, e.fps)} ${code(endOf(c), e.fps)}`, `* FROM CLIP NAME: ${(c.src ?? c.part ?? c.id).split('/').pop()}`);
    if (typeof c.speed === 'number' && c.speed !== 1) lines.push(`M2   AX       ${(c.speed * e.fps).toFixed(1).padStart(5, '0')}                ${code(c.from ?? 0, e.fps)}`);
    lines.push('');
  });
  return lines.join('\n');
}
/** An edit from a CMX 3600 list. `file` finds the media for a clip or reel name. */
export function fromEDL(text: string, { fps = 30, file = (name: string) => name }: { fps?: number; file?: (name: string) => string } = {}): Edit {
  const whole = Math.round(fps), seconds = (t: string) => { const [h, m, s, f] = t.split(/[:;]/).map(Number) as [number, number, number, number]; return ((h * 3600 + m * 60 + s) * whole + f) / fps; };
  const rows: { track: string; clip: Clip }[] = [], names = new Set<string>();
  let first = Infinity;
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(\d+)\s+(\S+)\s+(\S+)\s+([CDW]\S*)\s*(\d+)?\s+(\d\d:\d\d:\d\d[:;]\d\d)\s+(\d\d:\d\d:\d\d[:;]\d\d)\s+(\d\d:\d\d:\d\d[:;]\d\d)\s+(\d\d:\d\d:\d\d[:;]\d\d)/.exec(line);
    if (m) {
      const [, n, reel, kind, how, length, a, b, c, d] = m, at = seconds(c!), duration = seconds(d!) - at, used = seconds(b!) - seconds(a!);
      if (!(duration > 0)) continue;
      first = Math.min(first, at);
      let id = `e${Number(n)}`; for (let k = 2; names.has(id); k++) id = `e${Number(n)}-${k}`;
      names.add(id);
      rows.push({ track: kind!.startsWith('A') ? 'A1' : 'V1', clip: { id, src: file(reel!), at, duration, from: seconds(a!), ...(Math.abs(used - duration) > 1.5 / fps ? { speed: used / duration } : {}), ...(how !== 'C' && length ? { transition: { type: how!.startsWith('W') ? 'wipe' : 'fade', duration: Number(length) / fps } } : {}) } });
    }
    const name = /^\*\s*FROM CLIP NAME:\s*(.+?)\s*$/i.exec(line);
    if (name && rows.length) rows[rows.length - 1]!.clip.src = file(name[1]!);
  }
  if (!rows.length) throw new EditError('No events were found in this list (CMX 3600 is expected).');
  // Lists usually start at one hour.
  for (const r of rows) r.clip.at = Math.round((r.clip.at - first) * 1e6) / 1e6;
  return checked({ version: 1, fps, tracks: ['V1', 'A1'].filter((id) => rows.some((r) => r.track === id)).map((id): Track => ({ id, kind: id === 'A1' ? 'audio' : 'video', clips: rows.filter((r) => r.track === id).map((r) => r.clip) })) });
}

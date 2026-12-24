// Catches defects (not bad taste): first from the document, then from rendered frames.
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { audioStart } from '../audio/mix';
import { SessionError } from '../engine/errors';
import { atomicWrite } from '../engine/fsutil';
import { modelFindings } from '../engine/findings';
import { hash, type Session } from '../engine/session';
import { planeState } from '../shared/timeline';
import type { Finding, ObjectSpec, PlaneDoc, Rect, SceneDoc, VideoDoc } from '../shared/types';

const lastKey = (p: PlaneDoc) =>
  Math.max(0, ...Object.values(p.enter).map((a) => (typeof a === 'object' && 'keys' in a ? a.keys[a.keys.length - 1]![0] : 0)));

/** Seconds (from scene start) during which a plane is fully readable. */
function readable(p: PlaneDoc, scene: SceneDoc): [number, number] {
  return [p.start + lastKey(p), Math.min(p.exitStart, p.end, scene.duration)];
}

const textPlanes = (scene: SceneDoc) =>
  scene.layers.flatMap((l) => (l.kind === 'html' && !l.texture ? l.planes.filter((p) => p.text) : []));

const overlapArea = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) *
  Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));

export function documentChecks(doc: VideoDoc): Finding[] {
  const out: Finding[] = [];
  const { width, height } = doc;
  const margin = { x: width * 0.035, y: height * 0.035 };
  const minText = Math.round((Math.min(width, height) / 1080) * 22);

  for (const scene of doc.scenes) {
    const texts = textPlanes(scene);
    const words = new Map<string, { words: number; from: number; to: number; time: number }>();
    for (const layer of scene.layers) {
      if (layer.kind !== 'html') continue;
      for (const p of layer.planes) {
        if (p.start >= scene.duration) out.push({ level: 'warning', code: 'never-visible', scene: scene.id, element: p.id, time: p.start, message: 'Starts after its scene has ended.' });
      }
    }
    for (const p of texts) {
      const text = p.text!;
      const label = text.content.slice(0, 40);
      const at = { scene: scene.id, element: p.id };
      if (text.clipped) out.push({ level: 'error', code: 'text-clipped', ...at, message: `"${label}" does not fit its box.`, fix: 'Shorten the text, shrink the font or enlarge the box.' });
      // Each piece of text is judged on its own, so one caption line does not stand for the whole frame.
      const pieces = text.runs?.length ? text.runs : [{ content: text.content, fontSize: text.fontSize, color: text.color, rect: text.rect }];
      const off = pieces.find(({ rect: [x, y, w, h] }) => x < -2 || y < -2 || x + w > width + 2 || y + h > height + 2);
      const near = pieces.find(({ rect: [x, y, w, h] }) => x < margin.x || y < margin.y || x + w > width - margin.x || y + h > height - margin.y);
      if (off) {
        out.push({ level: 'error', code: 'text-offscreen', ...at, message: `"${off.content.slice(0, 40)}" extends outside the frame.`, fix: 'Move it inward or reduce the font size.' });
      } else if (near) {
        out.push({ level: 'warning', code: 'safe-area', ...at, message: `"${near.content.slice(0, 40)}" is closer than 3.5% to the edge.` });
      }
      if (text.fontSize < minText) out.push({ level: 'warning', code: 'text-small', ...at, message: `"${label}" is ${Math.round(text.fontSize)}px; use at least ${minText}px.` });
      if (p.spoken) continue; // as fast as it is said
      // Words that arrive one by one are read as one line.
      const [from, to] = readable(p, scene);
      const line = text.words === 1 ? `${Math.round(text.rect[1] / 20)}:${text.fontSize}` : p.id;
      const group = words.get(line) ?? { words: 0, from, to, time: from };
      words.set(line, { words: group.words + text.words, from: Math.max(group.from, from), to: Math.min(group.to, to), time: group.time });
    }
    for (const [, group] of words) {
      const need = Math.max(0.8, group.words * 0.25);
      if (group.to - group.from < need) {
        out.push({ level: 'warning', code: 'reading-time', scene: scene.id, time: scene.start + group.time, message: `${group.words} words are fully visible for ${Math.max(0, group.to - group.from).toFixed(1)}s; allow ${need.toFixed(1)}s.` });
      }
    }
    const pieces = (p: PlaneDoc) => p.text!.runs?.length ? p.text!.runs : [{ rect: p.text!.rect, content: p.text!.content }];
    for (let i = 0; i < texts.length; i++) {
      for (let j = i + 1; j < texts.length; j++) {
        const a = texts[i]!, b = texts[j]!;
        // A caption's words take turns in one place; other things on top of a caption are still a clash.
        if (a.parent === b.id || b.parent === a.id || (a.spoken && b.spoken)) continue;
        const [a0, a1] = readable(a, scene);
        const [b0, b1] = readable(b, scene);
        if (Math.min(a1, b1) <= Math.max(a0, b0)) continue;
        let clash: { a: string; b: string } | null = null;
        for (const ra of pieces(a)) {
          for (const rb of pieces(b)) {
            const area = overlapArea(ra.rect, rb.rect);
            const smaller = Math.min(ra.rect[2] * ra.rect[3], rb.rect[2] * rb.rect[3]);
            if (area > smaller * 0.25) clash ??= { a: ra.content, b: rb.content };
          }
        }
        if (clash) out.push({ level: 'warning', code: 'text-overlap', scene: scene.id, element: a.id, message: `"${clash.a.slice(0, 24)}" overlaps "${clash.b.slice(0, 24)}".` });
      }
    }
  }

  for (const spec of doc.audio) {
    if (spec.type === 'bus') continue;
    const start = audioStart(doc, spec);
    if (start === null) out.push({ level: 'error', code: 'unknown-cue', scene: spec.scene ?? undefined, message: `Sound placed on unknown cue "${spec.at}".` });
    else if (start >= doc.duration) out.push({ level: 'warning', code: 'sound-after-end', message: `A ${spec.type} element starts after the video ends.` });
  }
  return out;
}

/** WCAG relative luminance of an sRGB colour. */
function luminance([r, g, b]: number[]) {
  const linear = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * linear(r!) + 0.7152 * linear(g!) + 0.0722 * linear(b!);
}

/** Raise when a rendered check starts to judge differently, so that remembered verdicts are not reused. */
const JUDGEMENT = 'checks-3';

const holdsModel = (objects: ObjectSpec[]): boolean => objects.some((o) => o.type === 'model' || (o.type === 'group' && holdsModel(o.children)));

/** Judges one scene by its drawn frames. Times are in seconds from the scene's start. */
async function sceneChecks(session: Session, sceneIndex: number): Promise<Finding[]> {
  const out: Finding[] = [];
  const { doc } = session;
  const scene = doc.scenes[sceneIndex]!;
  const frameAt = (t: number) => scene.first + Math.min(scene.frames - 1, Math.max(0, Math.round(t * doc.fps)));
  const at = (frame: number) => (frame - scene.first) / doc.fps;
  const middle = frameAt(scene.duration * 0.6);
  // A transparent overlay is meant to be mostly empty.
  if (!session.transparent) {
    await session.draw(middle, [], true);
    if ((await session.measure(null)).deviation < 0.004) {
      out.push({ level: 'warning', code: 'blank-frame', scene: scene.id, time: at(middle), message: 'The frame is almost a single flat colour.' });
    }
  }
  if (scene.layers.some((l) => l.kind === '3d' && holdsModel(l.spec.objects))) {
    for (const { src, report } of await session.models(sceneIndex)) out.push(...modelFindings(src, report).map((f) => ({ ...f, scene: scene.id })));
  }
  let word = false;
  for (const plane of textPlanes(scene)) {
    // The words of captions look alike: one stands for all.
    if (plane.spoken === 'word') { if (word) continue; word = true; }
    const text = plane.text!;
    const [from, to] = readable(plane, scene);
    if (to <= from) continue;
    const t = Math.min(to - 1 / doc.fps, from + (to - from) * 0.5);
    if (!planeState(plane, t)) continue;
    const frame = frameAt(t);
    // What is actually behind the text: the same frame with its letters removed, its own fill kept.
    let drawn = false;
    // A live element lays out differently over time, so read its text where and when it is judged.
    const here = plane.live ? (await session.textAt(frame, sceneIndex, plane)) ?? text : text;
    let worstRun: { ratio: number; worst: number; need: number; content: string } | null = null;
    for (const run of here.runs ?? [{ content: here.content, fontSize: here.fontSize, color: here.color, rect: here.rect }]) {
      if (run.color[3] < 0.1) continue; // gradient-filled text has no single colour
      if (!drawn) { await session.drawWithoutText(frame, sceneIndex, plane); drawn = true; }
      const behind = await session.measure(run.rect);
      const ink = luminance(run.color);
      const contrast = (background: number) => (Math.max(ink, background) + 0.05) / (Math.min(ink, background) + 0.05);
      const large = run.fontSize >= (Math.min(doc.width, doc.height) / 1080) * 36;
      const need = large ? 3 : 4.5;
      // The darkest and brightest tenth of what is behind the text: a glow can hide part of a word.
      const candidate = { ratio: contrast(behind.mean), worst: Math.min(contrast(behind.p10), contrast(behind.p90)), need, content: run.content };
      if (!worstRun || candidate.ratio / candidate.need < worstRun.ratio / worstRun.need) worstRun = candidate;
    }
    if (!worstRun) continue;
    const { ratio, worst, need, content } = worstRun;
    const where = { scene: scene.id, element: plane.id, time: at(frame) };
    if (ratio < need) {
      out.push({ level: ratio < 2 ? 'error' : 'warning', code: 'contrast', ...where, message: `"${content.slice(0, 40)}" has contrast ${ratio.toFixed(1)}:1; aim for ${need}:1.`, fix: 'Change the text colour or darken what is behind it.' });
    } else if (worst < need * 0.6) {
      out.push({ level: 'warning', code: 'contrast', ...where, message: `Part of the background behind "${content.slice(0, 40)}" leaves only ${worst.toFixed(1)}:1 contrast.`, fix: 'Dim the glow or particle behind the text, or move the text.' });
    }
  }
  return out;
}

/** What the drawn frames show. Verdicts are remembered under the key of the pictures they are about. */
export async function renderedChecks(session: Session): Promise<Finding[]> {
  const out: Finding[] = [];
  const folder = session.cacheDir('checks');
  for (const [index, scene] of session.doc.scenes.entries()) {
    const file = () => { const pictures = session.pictureKey(index); return pictures && join(folder, `${hash(JUDGEMENT, pictures)}.json`); };
    const known = file();
    let findings: Finding[] | null = null;
    if (known && session.caching) try { findings = JSON.parse(await readFile(known, 'utf8')) as Finding[]; } catch { /* not judged yet */ }
    if (!findings) {
      try {
        findings = await sceneChecks(session, index);
      } catch (error) {
        // A scene that cannot be built is a finding like any other; the rest of the video is still checked.
        if (!(error instanceof SessionError) || error.findings.some((f) => f.code === 'gpu')) throw error;
        out.push(...error.findings.filter((f) => !session.findings.includes(f)));
        continue;
      }
      const verdict = file();
      if (verdict) { await mkdir(folder, { recursive: true }); await atomicWrite(verdict, JSON.stringify(findings)); }
    }
    out.push(...findings.map((f) => (f.time === undefined ? f : { ...f, time: scene.start + f.time })));
  }
  return out;
}

/** Looks at the mixed soundtrack: silent or far too hot. */
export async function audioChecks(session: Session): Promise<Finding[]> {
  if (!session.doc.audio.length) return [];
  // An unknown cue is already reported by documentChecks; mixing would only repeat it.
  if (session.doc.audio.some((spec) => audioStart(session.doc, spec) === null)) return [];
  try {
    const { peak, loudest = 0, short = 0 } = (await session.soundtrack())!;
    if (peak < 0.02) return [{ level: 'warning', code: 'audio-silent', message: 'The soundtrack is almost silent.', fix: 'Raise the gain of the Sfx or Music elements.' }];
    if (short > 1.5) {
      return [{ level: 'warning', code: 'audio-peak', time: loudest, message: `One moment is so much louder than the rest that the whole video comes out ${short.toFixed(1)} dB quieter than others.`, fix: 'Lower the gain of what plays there, or raise what is quiet.' }];
    }
    return [];
  } catch (error) {
    return [{ level: 'error', code: 'audio', message: (error as Error).message }];
  }
}

export async function runChecks(session: Session): Promise<Finding[]> {
  const [sound, rendered] = await Promise.all([audioChecks(session), renderedChecks(session)]);
  return sorted(session, sound, rendered);
}

/**
 * The checks before a render. The soundtrack is being mixed meanwhile, and nobody waits for it: the pictures can be drawn
 * while it is finished. What is wrong with it (a file that is missing) is mostly known by now all the same.
 */
export async function checksBeforeRender(session: Session): Promise<Finding[]> {
  const sound = audioChecks(session), rendered = await renderedChecks(session);
  return sorted(session, await Promise.race([sound, Promise.resolve([])]), rendered);
}

function sorted(session: Session, sound: Finding[], rendered: Finding[]): Finding[] {
  const findings = [...session.findings, ...documentChecks(session.doc), ...sound, ...rendered];
  const unique = new Map(findings.map((f) => [`${f.code}|${f.scene}|${f.element}|${f.message}`, f]));
  const order = { error: 0, warning: 1, info: 2 };
  return [...unique.values()].sort((a, b) => order[a.level] - order[b.level]);
}

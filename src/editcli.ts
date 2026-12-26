// `kinelume edit`: cutting from the command line. Everything it does can be undone, also after the computer was restarted.
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cutFromSource, EditError, endOf, fromEDL, fromOTIO, insert, lengthOf, move, split, toBeats, toEDL, toOTIO, type Clip, type Edit } from './edit';
import { tempoIn } from './engine/assets';
import { contained } from './engine/server';
import { sourceTime } from './shared/timemap';
import { assembled, change, historyOf, mediaFacts, operate, readEdit, said, shotChanges, silences, startedLater, travel, written } from './engine/editing';

export const EDIT_HELP = `KineLume edit: a cut as data (edit.json), shown by <Sequence edit={edit} />

  kinelume edit cut.json                              what is in it
  kinelume edit cut.json new a.mp4 b.mp4 music.wav    start one from files of the project

  split <time> [clip]              cut in two (without a clip: everything there)
  trim <clip> [--start s] [--end s] [--ripple]        move its ends
  roll <clip> <by>                 move the cut between it and the next one
  slip <clip> <by>                 show another part of its file
  slide <clip> <by>                move it between its neighbours
  move <clip> [--to s] [--track V2] [--ripple]
  remove <clip> [--ripple]         lift it out, or close the gap
  cut <from> <to>                  take that time out of every track
  insert <file> --track V1 [--to s] [--start s] [--length s] [--ripple | --overwrite]
  speed <clip> <n> [--ripple]      0.5 is slow motion, -1 backwards
  set <clip> gain=0.5 fit=contain  anything else about a clip (also as JSON)
  crossfade <clip> <seconds> [type]
  close <track>                    push its clips together

  silence <clip> [--below dB] [--longer 0.5] [--pad 0.12]     take out pauses
  words <clip> <transcript> --drop "um,uh,you know"            take out what is said
  shots <clip> [--threshold 10]    cut finished footage at its own cuts
  beats <track> <music clip>       move cuts to the beat of the music
  sync <clip> <to clip>            line up two recordings of one moment by their sound

  undo | redo | history
  export <file.otio | file.edl>    for DaVinci Resolve, Premiere, Avid and others
  import <file.otio | file.edl>    from them

  Times are seconds of the video. Linked clips (a picture and its sound) go together; --alone changes one.`;

type Values = Record<string, string | boolean | undefined>;
/** Splits the words after `kinelume edit cut.json` into operands and options, for callers without a command line. */
export function editArguments(words: string[]): { values: Values; positionals: string[] } {
  const switches = ['ripple', 'overwrite', 'alone', 'force'], named = ['start', 'end', 'length', 'to', 'track', 'drop', 'below', 'longer', 'pad', 'threshold', 'fps'], values: Values = {}, positionals: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const m = /^--([a-z-]+)(?:=(.*))?$/.exec(words[i]!);
    if (!m) { positionals.push(words[i]!); continue; }
    if (switches.includes(m[1]!)) values[m[1]!] = true;
    else if (named.includes(m[1]!)) { const v = m[2] ?? words[++i]; if (v === undefined) throw new Wrong(`--${m[1]} needs a value.`); values[m[1]!] = v; } else throw new Wrong(`There is no option --${m[1]} for kinelume edit.`);
  }
  return { values, positionals };
}
class Wrong extends Error {}
/** What `set` changes: `gain=0.5 fit=contain`, or one JSON object (whose quotes Windows PowerShell takes away). */
function changes(words: string[]): Record<string, unknown> {
  if (!words.length) throw new Wrong('kinelume edit set needs what to change, such as gain=0.5.');
  if (words.every((w) => /^\w+=/.test(w))) {
    return Object.fromEntries(words.map((w) => {
      const at = w.indexOf('='), text = w.slice(at + 1);
      let value: unknown = text;
      try { value = JSON.parse(text); } catch { /* a word, not a number */ }
      return [w.slice(0, at), value];
    }));
  }
  let what: unknown;
  try { what = JSON.parse(words.join(' ')); } catch (error) { throw new Wrong(`What to change is not valid JSON: ${(error as Error).message}. Write name=value instead, such as gain=0.5.`); }
  if (!what || typeof what !== 'object' || Array.isArray(what)) throw new Wrong('What to change must be a JSON object, or name=value.');
  return what as Record<string, unknown>;
}

export async function editCommand(path: string, action: string | undefined, rest: string[], values: Values, log: (message: string) => void): Promise<unknown> {
  const file = resolve(path), project = dirname(file), ripple = !!values.ripple, alone = !!values.alone;
  if (extname(file).toLowerCase() !== '.json') throw new Wrong(`An edit is a .json file, not ${basename(file)}.`);
  const need = (value: string | undefined, what: string) => { if (value === undefined) throw new Wrong(`kinelume edit ${action} needs ${what}.`); return value; };
  const number = (value: string | undefined, what: string) => { const n = Number(need(value, what)); if (value!.trim() === '' || !Number.isFinite(n)) throw new Wrong(`${what[0]!.toUpperCase()}${what.slice(1)} must be a number of seconds, not "${value}".`); return n; };
  const optional = (name: string) => (values[name] === undefined ? undefined : number(String(values[name]), `--${name}`));
  /** A file of the project, named from where the person is or from the project. */
  const inProject = (name: string) => {
    const here = [resolve(project, name), resolve(name)].find((p) => existsSync(p));
    if (!here) throw new Wrong(`There is no file ${name}.`);
    const within = relative(project, here).replace(/\\/g, '/');
    if (within.startsWith('..') || /^[a-z]:/i.test(within)) throw new Wrong(`${name} is outside the project. Bring it in first: kinelume add ${project} ${name}`);
    return within;
  };
  const source = (e: Edit, id: string): Clip & { src: string } => {
    const clip = e.tracks.flatMap((t) => t.clips).find((c) => c.id === id);
    if (!clip) throw new EditError(`There is no clip "${id}". Clips: ${e.tracks.flatMap((t) => t.clips.map((c) => c.id)).join(', ')}.`);
    if (!clip.src) throw new EditError(`"${id}" is a component, not a recording.`);
    return clip as Clip & { src: string };
  };
  /** Where a clip's file is: only inside the project, wherever the edit came from, and never a list that names other files. */
  const media = async (src: string) => {
    const path = /\.(m3u8?|ffconcat|sdp|txt|xspf|pls)$/i.test(src) ? null : await contained(project, src);
    if (!path) throw new EditError(`"${src}" is not a media file inside the project.`);
    return path;
  };
  const heard = (clip: Clip) => ({ from: clip.from ?? 0, seconds: clip.duration });
  /** Clips that go on after their file has ended: a still picture, or silence. */
  const short = async (e: Edit) => {
    const lengths = new Map<string, Promise<number>>(), notes: string[] = [];
    for (const c of e.tracks.flatMap((t) => t.clips)) if (c.src) {
      const long = await (lengths.get(c.src) ?? lengths.set(c.src, media(c.src).then(mediaFacts).then((f) => f.seconds, () => 0)).get(c.src)!);
      const over = sourceTime(c.duration, c.from ?? 0, c.speed) - long;
      if (long > 0.1 && over > 1.5 / e.fps) notes.push(`${c.id} runs ${over.toFixed(2)} s past the end of ${c.src}.`);
    }
    return notes;
  };
  const done = async (e: Edit, what: string) => { const notes = await short(e); log([what, show(e), ...notes].join('\n')); return { ok: true, did: what, notes, duration: lengthOf(e), edit: e }; };
  const op = async (name: string, args: unknown[], what: string) => done(await operate(file, name, args), what);

  switch (action) {
    case undefined: case 'show': { const e = await readEdit(file); log(show(e)); return { ok: true, duration: lengthOf(e), edit: e }; }
    case 'new': {
      if (existsSync(file)) throw new Wrong(`${file} is there already.`);
      const e = await assembled(project, rest.map(inProject));
      await mkdir(project, { recursive: true });
      await writeFile(file, written(e), { flag: 'wx' });
      return done(e, `Made ${file}. Show it with: import cut from './${basename(file)}';  <Sequence edit={cut} />`);
    }
    case 'split': { const t = number(rest[0], 'a time'); return op('split', [t, { ...(rest[1] ? { clip: rest[1] } : {}), alone }], `Cut ${rest[1] ?? 'everything'} at ${t} s.`); }
    case 'trim': {
      const id = need(rest[0], 'a clip'), start = optional('start'), end = optional('end');
      if (start === undefined && end === undefined) throw new Wrong('kinelume edit trim needs --start, --end or both.');
      return op('trim', [id, { ...(start === undefined ? {} : { start }), ...(end === undefined ? {} : { end }), ripple, alone }], `Trimmed ${id}.`);
    }
    case 'roll': case 'slide': case 'slip': { const id = need(rest[0], 'a clip'), by = number(rest[1], 'how far'); return op(action, action === 'slip' ? [id, by, { alone }] : [id, by], `${action === 'roll' ? 'Rolled the cut after' : action === 'slip' ? 'Slipped' : 'Slid'} ${id} by ${by} s.`); }
    case 'move': {
      const id = need(rest[0], 'a clip'), at = optional('to'), track = values.track as string | undefined;
      if (at === undefined && !track) throw new Wrong('kinelume edit move needs --to, --track or both.');
      return op('move', [id, { ...(at === undefined ? {} : { at }), ...(track ? { track } : {}), ripple, alone }], `Moved ${id}.`);
    }
    case 'remove': { const id = need(rest[0], 'a clip'); return op('remove', [id, { ripple, alone }], `Removed ${id}.`); }
    case 'cut': { const [a, b] = [number(rest[0], 'where the cut starts'), number(rest[1], 'where it ends')]; if (!(b > a)) throw new Wrong('The end of a cut comes after its start.'); return op('cutOut', [a, b], `Took out ${a} to ${b} s.`); }
    case 'insert': {
      const src = inProject(need(rest[0], 'a file')), e = await readEdit(file), facts = await mediaFacts(resolve(project, src)), track = (values.track as string | undefined) ?? e.tracks.find((t) => (t.kind === 'audio') === !facts.picture)?.id;
      if (!track) throw new Wrong('Say where with --track.');
      const from = optional('start') ?? 0, long = optional('length') ?? (facts.seconds > 0.1 ? facts.seconds - from : 4), row = e.tracks.find((t) => t.id === track)?.clips ?? [], at = optional('to') ?? Math.max(0, ...row.map(endOf));
      if (facts.seconds > 0.1 && from + long > facts.seconds + 0.05) throw new Wrong(`${src} is ${facts.seconds.toFixed(2)} s long.`);
      return done(await change(file, `insert ${src}`, (x) => insert(x, track, { src, at, duration: long, ...(from ? { from } : {}) }, { ripple, overwrite: !!values.overwrite })), `Put ${src} on ${track} at ${at} s.`);
    }
    case 'speed': { const id = need(rest[0], 'a clip'), v = number(rest[1], 'a speed'); return op('speed', [id, v, { ripple, alone }], `${id} runs at ${v}×.`); }
    case 'set': {
      const id = need(rest[0], 'a clip');
      const what = changes(rest.slice(1));
      return op('set', [id, what], `Changed ${id}.`);
    }
    case 'crossfade': { const id = need(rest[0], 'a clip'), s = number(rest[1], 'how many seconds'); return op('crossfade', [id, s, ...(rest[2] ? [rest[2]] : [])], `${id} takes over in ${s} s.`); }
    case 'close': { const t = need(rest[0], 'a track'); return op('closeGaps', [t], `Closed the gaps on ${t}.`); }
    case 'silence': {
      const id = need(rest[0], 'a clip'), clip = source(await readEdit(file), id), found = await silences(await media(clip.src), { ...heard(clip), below: optional('below'), longer: optional('longer'), pad: optional('pad') });
      if (!found.length) return done(await readEdit(file), `${id} has no pauses to take out.`);
      const total = found.reduce((s, [a, b]) => s + b - a, 0);
      return done(await change(file, `silence ${id}`, (e) => cutFromSource(e, id, found)), `Took ${found.length} pauses out of ${id}, ${total.toFixed(1)} s in all.`);
    }
    case 'words': {
      const id = need(rest[0], 'a clip'), transcript = await readFile(resolve(need(rest[1], 'a transcript (srt, vtt or JSON with word times)')), 'utf8'), drop = String(need(values.drop as string | undefined, '--drop "um,uh"')).split(',').map((w) => w.trim()).filter(Boolean);
      source(await readEdit(file), id);
      const found = said(transcript, drop);
      if (!found.length) return done(await readEdit(file), `None of that is said in ${rest[1]}.`);
      return done(await change(file, `words ${id} --drop ${drop.join(',')}`, (e) => cutFromSource(e, id, found.map((w) => [w.from, w.to]))), `Took out: ${found.map((w) => `"${w.text}" at ${w.from.toFixed(2)}`).join(', ')}.`);
    }
    case 'shots': {
      const id = need(rest[0], 'a clip'), clip = source(await readEdit(file), id), found = await shotChanges(await media(clip.src), { ...heard(clip), threshold: optional('threshold') });
      const at = found.map((t) => clip.at + t - (clip.from ?? 0)).filter((t) => t > clip.at && t < endOf(clip)).sort((a, b) => b - a);
      return done(await change(file, `shots ${id}`, (e) => at.reduce((x, t) => split(x, t, { clip: id }), e)), `Found ${at.length} cuts in ${id}.`);
    }
    case 'beats': {
      const track = need(rest[0], 'a track'), music = source(await readEdit(file), need(rest[1], 'the music clip')), tempo = await tempoIn(await media(music.src));
      if (!tempo) throw new EditError(`No steady beat was found in ${music.src}.`);
      const beat = 60 / tempo.bpm, beats: number[] = [];
      for (let t = tempo.first; t < (music.from ?? 0) + music.duration; t += beat) if (t >= (music.from ?? 0)) beats.push(music.at + t - (music.from ?? 0));
      return done(await change(file, `beats ${track}`, (e) => toBeats(e, track, beats, { within: beat / 2 })), `Moved the cuts of ${track} to the beat (${tempo.bpm} a minute).`);
    }
    case 'sync': {
      const e = await readEdit(file), a = source(e, need(rest[0], 'the clip to move')), b = source(e, need(rest[1], 'the clip it belongs to')), { seconds, sure } = await startedLater(await media(b.src), await media(a.src));
      if (!sure && !values.force) throw new EditError(`${a.src} and ${b.src} do not seem to have recorded the same thing (best guess: ${seconds.toFixed(3)} s apart). --force lines them up all the same.`);
      // `a` began `seconds` after `b` did: the same moment is at the same place when its own start is that much later.
      const at = b.at - (b.from ?? 0) + seconds + (a.from ?? 0);
      return done(await change(file, `sync ${a.id} ${b.id}`, (x) => (at >= 0 ? move(x, a.id, { at, alone }) : move({ ...x, tracks: x.tracks.map((t) => ({ ...t, clips: t.clips.map((c) => (c.id === a.id ? { ...c, from: (c.from ?? 0) - at, duration: c.duration + at } : c)) })) }, a.id, { at: 0, alone: true }))), `${a.id} started ${seconds.toFixed(3)} s ${seconds >= 0 ? 'after' : 'before'} ${b.id}: lined up.`);
    }
    case 'undo': case 'redo': { const { edit, what } = await travel(file, action === 'undo' ? -1 : 1); return done(edit, `${action === 'undo' ? 'Undone' : 'Done again'}: ${what}.`); }
    case 'history': { const { now, steps } = await historyOf(file); log(steps.map((s, i) => `${i === now ? '>' : ' '} ${s.when.replace('T', ' ').slice(0, 19)}  ${s.what}`).join('\n')); return { ok: true, now, steps: steps.map(({ what, when }) => ({ what, when })) }; }
    case 'export': {
      const out = resolve(need(rest[0], 'a file (.otio or .edl)')), e = await readEdit(file), name = basename(file, '.json');
      const kind = extname(out).toLowerCase(), url = (src: string) => pathToFileURL(resolve(project, src)).href;
      if (kind !== '.otio' && kind !== '.edl') throw new Wrong('Edits are exported as .otio or .edl.');
      await mkdir(dirname(out), { recursive: true });
      await writeFile(out, kind === '.edl' ? toEDL(e, { title: name.toUpperCase(), track: values.track as string | undefined }) : toOTIO(e, { name, url }));
      log(out);
      return { ok: true, out };
    }
    case 'import': {
      if (existsSync(file)) throw new Wrong(`${file} is there already.`);
      const from = resolve(need(rest[0], 'a file (.otio or .edl)')), text = await readFile(from, 'utf8'), missing = new Set<string>();
      const local = (name: string) => {
        let plain = name;
        try { if (/^file:/i.test(name)) plain = fileURLToPath(name); } catch { plain = name.replace(/^file:\/*(localhost\/)?/i, ''); /* an address from another kind of computer */ }
        const found = [resolve(project, plain), resolve(project, basename(plain)), ...['footage', 'audio', 'images', 'media'].map((f) => resolve(project, f, basename(plain)))].find((p) => existsSync(p) && !relative(project, p).startsWith('..') && !/^[a-z]:/i.test(relative(project, p)));
        if (!found) { missing.add(plain); return `footage/${basename(plain)}`; }
        return relative(project, found).replace(/\\/g, '/');
      };
      const e = extname(from).toLowerCase() === '.edl' ? fromEDL(text, { fps: optional('fps'), file: local }) : fromOTIO(text, { file: local });
      await mkdir(project, { recursive: true });
      await writeFile(file, written(e), { flag: 'wx' });
      return { ...await done(e, `Made ${file}.${missing.size ? `\nNot in the project yet: ${[...missing].join(', ')}\nBring them in with: kinelume add ${project} <file>` : ''}`), missing: [...missing] };
    }
    default: throw new Wrong(`There is no "kinelume edit ${action}".\n\n${EDIT_HELP}`);
  }
}
export { Wrong as EditUsage };

const time = (s: number) => s.toFixed(2).padStart(7);
function show(e: Edit) {
  const rows = e.tracks.map((t) => `${t.id}  ${t.kind}${t.role ? ` (${t.role})` : ''}${t.muted ? ', muted' : ''}${t.hidden ? ', hidden' : ''}${t.locked ? ', locked' : ''}\n${t.clips.map((c) => `  ${time(c.at)} ${time(endOf(c))}  ${c.id}${c.src ? `  ${c.src}` : `  <${c.part}>`}${c.from ? ` from ${c.from.toFixed(2)}` : ''}${c.speed !== undefined && c.speed !== 1 ? ` at ${typeof c.speed === 'number' ? `${c.speed}×` : 'a ramp'}` : ''}${c.transition ? `, ${c.transition.type} ${c.transition.duration} s` : ''}${c.off ? ', off' : ''}`).join('\n') || '  empty'}`);
  return `${lengthOf(e).toFixed(2)} s at ${e.fps} frames a second\n${rows.join('\n')}`;
}

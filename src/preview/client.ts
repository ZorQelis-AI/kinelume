// The preview page: shows frames the server draws, keeps time by the sound, and follows the video as it is edited.
import type { Finding } from '../shared/types';
import type { PreviewEvent, PreviewState } from './protocol';
import { cuttingTable } from './timeline';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const token = document.querySelector<HTMLMetaElement>('meta[name=token]')!.content;
const canvas = $<HTMLCanvasElement>('frame');
const line = $('line');
const PLAY = 'M7 4.5v15l12.5-7.5z', PAUSE = 'M6 4.5h4.2v15H6zM13.8 4.5H18v15h-4.2z';

let video: PreviewState | null = null;
/** The playhead, in frames; whole while paused. */
let at = 0;
const stored = { get: (key: string) => { try { return sessionStorage.getItem(key); } catch { return null; } }, set: (key: string, value: string) => { try { sessionStorage.setItem(key, value); } catch { /* private window */ } } };

const make = (tag: string, props: Record<string, unknown> = {}, ...children: (Node | string)[]) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
};
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(2).padStart(5, '0')}`;
const sceneAt = (frame: number) => { const { scenes } = video!; let i = scenes.length - 1; while (i > 0 && frame < scenes[i]!.first) i--; return i; };
const post = (path: string, data: unknown) => fetch(path, { method: 'POST', headers: { 'x-kinelume-token': token, 'content-type': 'application/json' }, body: JSON.stringify(data) });

// ---- frames ----
/** Frames already drawn, newest last, so that a passage played twice is smooth the second time. */
const kept = new Map<number, Blob>();
let keptBytes = 0;
const forget = () => { kept.clear(); keptBytes = 0; };
async function fetchFrame(frame: number): Promise<Blob | null> {
  const known = kept.get(frame);
  if (known) return known;
  const version = video!.version;
  const response = await fetch(`/frame?f=${frame}&v=${version}`).catch(() => null);
  if (!response?.ok || version !== video!.version) return null;
  const blob = await response.blob();
  kept.set(frame, blob);
  keptBytes += blob.size;
  for (const [old, b] of kept) { if (keptBytes < 150e6) break; kept.delete(old); keptBytes -= b.size; }
  return blob;
}
async function paint(blob: Blob) {
  const image = await createImageBitmap(blob);
  if (canvas.width !== image.width || canvas.height !== image.height) { canvas.width = image.width; canvas.height = image.height; }
  canvas.getContext('2d')!.drawImage(image, 0, 0);
  image.close();
}

/** Shows the frame at the playhead while paused; only the newest wish counts. */
let wanted = -1, showing = false;
async function show(frame = Math.round(at)) {
  wanted = frame;
  if (showing) return;
  showing = true;
  while (wanted >= 0 && !playing) {
    const now = wanted;
    wanted = -1;
    const blob = await fetchFrame(now);
    if (blob) await paint(blob);
    else if (!video!.broken && !video!.busy && wanted < 0) { await new Promise((done) => setTimeout(done, 60)); if (wanted < 0) wanted = Math.round(at); }
  }
  showing = false;
}

// ---- sound ----
let audio: AudioContext | null = null;
let track: AudioBuffer | null = null;
let voice: AudioBufferSourceNode | null = null;
let volume: GainNode | null = null;
let muted = stored.get('muted') === '1';
async function loadSound() {
  const { version, sound } = video!;
  track = null;
  drawWave();
  if (!sound) return;
  const response = await fetch(`/sound?v=${version}`).catch(() => null);
  if (!response?.ok) return;
  audio ??= new AudioContext();
  const made = await audio.decodeAudioData(await response.arrayBuffer()).catch(() => null);
  if (version !== video!.version) return;
  track = made;
  drawWave();
  if (playing) startClock();
}
function silence() { voice?.stop(); voice = null; }

// ---- playing ----
let playing = false, speed = 1, looping = false;
/** The moment and the frame that playing is counted from. */
let base = { time: 0, frame: 0, bySound: false };
/** Sound sets the pace: what is heard now left the speakers a little after it was started. */
const elapsed = () => (base.bySound ? audio!.currentTime - (audio!.outputLatency || audio!.baseLatency || 0) : performance.now() / 1000) - base.time;
function startClock() {
  silence();
  const wanted = !!(audio && track && speed === 1), bySound = wanted && audio!.state === 'running';
  // Waking the sound device can take a second: the picture goes on meanwhile, and the sound joins in.
  if (wanted && !bySound) void audio!.resume().then(() => { if (playing && !base.bySound && audio!.state === 'running') startClock(); });
  if (bySound) {
    volume ??= new GainNode(audio!);
    volume.connect(audio!.destination);
    volume.gain.value = muted ? 0 : 1;
    voice = new AudioBufferSourceNode(audio!, { buffer: track! });
    voice.connect(volume);
    voice.start(0, at / video!.fps);
  }
  base = { time: bySound ? audio!.currentTime : performance.now() / 1000, frame: at, bySound };
}
function play(on = !playing) {
  if (on === playing || !video || (on && video.broken)) return;
  playing = on;
  $('play').setAttribute('aria-label', on ? 'Pause' : 'Play');
  $('play').querySelector('path')!.setAttribute('d', on ? PAUSE : PLAY);
  if (!on) { silence(); at = Math.round(at); $('rate').textContent = ''; mark(); void show(); return; }
  if (at >= video.frames - 1) at = 0;
  startClock();
  void run();
}
/** Keeps two frames on their way: one is drawn while the other travels. Frames that come too late are left out. */
async function run() {
  let delay = 0.03, shown = -1, count = 0, since = performance.now();
  const lap = async () => {
    while (playing) {
      const [first, end] = looping ? [video!.scenes[loopScene]!.first, video!.scenes[loopScene]!.first + video!.scenes[loopScene]!.frames] : [0, video!.frames];
      if (base.frame + elapsed() * video!.fps * speed >= end) {
        if (!looping) { at = video!.frames - 1; play(false); return; }
        at = first; startClock();
      }
      const next = Math.min(end - 1, Math.max(shown + 1, Math.floor(at + delay * video!.fps * speed)));
      if (next <= shown && next >= end - 1) { await new Promise((done) => setTimeout(done, 5)); shown = looping ? -1 : shown; continue; }
      shown = next;
      const asked = performance.now();
      const blob = await fetchFrame(next);
      if (!blob) { await new Promise((done) => setTimeout(done, 40)); continue; }
      const took = (performance.now() - asked) / 1000;
      delay = delay * 0.9 + took * 0.1;
      // A frame that is early waits for its moment.
      const early = (next - (base.frame + elapsed() * video!.fps * speed)) / (video!.fps * speed);
      if (early > 0.002 && early < 1) await new Promise((done) => setTimeout(done, early * 1000));
      if (!playing) return;
      await paint(blob);
      count++;
      if (performance.now() - since > 700) { $('rate').textContent = `${Math.round((count * 1000) / (performance.now() - since))} fps`; count = 0; since = performance.now(); }
      if (looping && shown > end) shown = -1;
    }
  };
  // The playhead keeps time even while a slow frame is awaited.
  const tick = () => { if (!playing) return; at = Math.min(video!.frames - 0.001, base.frame + Math.max(0, elapsed()) * video!.fps * speed); mark(); requestAnimationFrame(tick); };
  tick();
  await Promise.all([lap(), lap()]);
}
let loopScene = 0;
function seek(frame: number) {
  if (!video) return;
  at = Math.max(0, Math.min(video.frames - 1, Math.round(frame)));
  loopScene = sceneAt(at);
  if (playing) startClock();
  mark();
  if (!playing) void show();
}

// ---- the desk ----
let marked = -1;
function mark() {
  if (!video) return;
  const { fps, frames, scenes, duration } = video;
  const frame = Math.min(frames - 1, Math.floor(at + 1e-6));
  $('head').style.left = `${(at / frames) * 100}%`;
  if (frame === marked) return;
  marked = frame;
  const scene = sceneAt(frame);
  $('time').textContent = clock(frame / fps);
  $('where').textContent = `of ${clock(duration)}   frame ${frame}   ${scenes[scene]!.id} +${((frame - scenes[scene]!.first) / fps).toFixed(2)}`;
  line.setAttribute('aria-valuenow', String(frame));
  line.setAttribute('aria-valuetext', `${clock(frame / fps)}, scene ${scenes[scene]!.id}`);
  [...$('strip').children].forEach((el, i) => el.classList.toggle('now', i === scene));
  let current = -1;
  video.cues.forEach((cue, i) => { if (cue.time <= frame / fps + 1e-6) current = i; });
  [...$('cuelist').children].forEach((el, i) => el.classList.toggle('now', i === current));
  stored.set('frame', String(frame));
}
function drawWave() {
  const wave = $<HTMLCanvasElement>('wave');
  wave.hidden = !video?.sound;
  const w = (wave.width = Math.max(1, Math.round(wave.clientWidth * devicePixelRatio))), h = (wave.height = Math.max(1, Math.round(wave.clientHeight * devicePixelRatio)));
  if (!track) return;
  const c = wave.getContext('2d')!, samples = track.getChannelData(0), length = video!.duration * track.sampleRate;
  c.fillStyle = getComputedStyle(document.body).getPropertyValue('--soft');
  for (let x = 0; x < w; x++) {
    const from = Math.floor((x / w) * length), to = Math.min(samples.length, Math.floor(((x + 1) / w) * length));
    let peak = 0;
    for (let i = from; i < to; i += 8) peak = Math.max(peak, Math.abs(samples[i]!));
    const size = Math.max(devicePixelRatio, peak * h);
    c.fillRect(x, (h - size) / 2, 1, size);
  }
}

function finding(f: Finding) {
  const seconds = f.time ?? (f.scene ? (video!.scenes.find((s) => s.id === f.scene)?.first ?? 0) / video!.fps : undefined);
  const el = make('button', { className: `finding ${f.level}`, type: 'button' },
    make('span', { className: 'what' }, make('b', { textContent: f.code }), [f.scene, seconds === undefined ? '' : clock(seconds)].filter(Boolean).join(', ')),
    make('p', { textContent: f.message }), ...(f.element ? [make('p', { className: 'fix', textContent: f.element })] : []), ...(f.fix ? [make('p', { className: 'fix', textContent: f.fix })] : []));
  if (seconds !== undefined) el.addEventListener('click', () => { play(false); seek(seconds * video!.fps); });
  return el;
}

/** A small picture for each scene, drawn when nothing else is asked for. */
async function thumbnails(version: number) {
  for (const [i, scene] of video!.scenes.entries()) {
    while (playing || showing) await new Promise((done) => setTimeout(done, 300));
    if (version !== video!.version) return;
    const blob = await fetchFrame(scene.first + Math.floor(scene.frames * 0.5));
    if (!blob || version !== video!.version) continue;
    const image = await createImageBitmap(blob, { resizeHeight: 116, resizeQuality: 'high' });
    const small = new OffscreenCanvas(image.width, image.height);
    small.getContext('2d')!.drawImage(image, 0, 0);
    const url = URL.createObjectURL(await small.convertToBlob({ type: 'image/jpeg', quality: 0.8 }));
    const el = $('strip').children[i] as HTMLElement | undefined;
    if (el) el.style.backgroundImage = `url(${url})`;
  }
}

function update(next: PreviewState) {
  const before = video;
  if (!before || before.version !== next.version || JSON.stringify(before.edit) !== JSON.stringify(next.edit)) table.update(next.edit);
  const fresh = !before || before.version !== next.version;
  video = next;
  document.title = `${next.name}, preview`;
  $('name').textContent = next.name;
  $('facts').textContent = `${next.width}×${next.height}   ${+next.fps.toFixed(3)} fps   ${clock(next.duration)}`;
  $<HTMLSelectElement>('scale').value = String(next.scale);

  const list = next.findings?.filter((f) => f.level !== 'info') ?? [];
  const errors = list.filter((f) => f.level === 'error').length;
  const status = $('status');
  status.className = `status ${next.busy || (!next.findings && !next.broken) ? 'busy' : next.broken || errors ? 'bad' : list.length ? 'warn' : ''}`;
  status.textContent = next.busy ? { reading: 'Reading your changes', props: 'Applying the props', scale: 'Changing the size' }[next.busy]
    : next.broken ? 'Cannot be drawn' : !next.findings ? 'Checking' : list.length ? `${list.length} ${list.length === 1 ? 'problem' : 'problems'}` : 'No problems';

  const fault = $('fault');
  $('view').classList.toggle('broken', !!next.broken);
  fault.hidden = !next.broken;
  if (next.broken) { fault.replaceChildren(make('h2', { textContent: 'The video cannot be drawn. It comes back when the file is fixed.' }), ...next.broken.map(finding)); if (playing) play(false); }
  $('problems').replaceChildren(...(next.findings?.length ? next.findings.map(finding)
    : [make('div', { className: 'empty', textContent: next.broken ? 'Fix the error first; the checks run after that.' : next.findings ? 'The checks found nothing wrong.' : 'The checks are running.' })]));
  $('marks').replaceChildren(...list.filter((f) => f.time !== undefined).map((f) => { const i = make('i', { className: f.level, title: f.message }); i.style.left = `${(f.time! / next.duration) * 100}%`; return i; }));
  if (!fresh) return;

  if (before && before.version !== next.version) forget();
  if (!before) at = Number(stored.get('frame')) || 0;
  at = Math.min(at, next.frames - 1);
  marked = -1;
  line.setAttribute('aria-valuemax', String(next.frames - 1));
  $('strip').replaceChildren(...next.scenes.map((s) => { const el = make('div', { className: 'scene', title: s.id }, make('span', { textContent: s.id })); el.style.flex = `${s.frames} 1 0`; return el; }));
  $('cues').replaceChildren(...next.cues.map(({ time }) => { const i = make('i'); i.style.left = `${(time / next.duration) * 100}%`; return i; }));
  $('cuelist').replaceChildren(...next.cues.map(({ name, time }) => {
    const el = make('button', { className: 'cue', type: 'button', title: 'Go there' }, name, make('span', { className: 'num', textContent: clock(time) }));
    el.addEventListener('click', () => { play(false); seek(Math.round(time * next.fps)); });
    return el;
  }));
  if (document.activeElement !== $('json')) $<HTMLTextAreaElement>('json').value = Object.keys(next.props).length ? JSON.stringify(next.props, null, 2) : '';
  loopScene = sceneAt(at);
  mark();
  if (next.broken) return;
  if (playing) startClock(); else void show();
  void loadSound();
  void thumbnails(next.version);
}

// ---- controls ----
$('play').addEventListener('click', () => play());
$('loop').addEventListener('click', () => { looping = !looping; loopScene = sceneAt(at); $('loop').setAttribute('aria-pressed', String(looping)); });
const mute = (on = !muted) => { muted = on; stored.set('muted', on ? '1' : '0'); $('mute').setAttribute('aria-pressed', String(on)); if (volume) volume.gain.value = on ? 0 : 1; };
mute(muted);
$('mute').addEventListener('click', () => mute());
$<HTMLSelectElement>('speed').addEventListener('change', (e) => { speed = Number((e.target as HTMLSelectElement).value); if (playing) startClock(); });
$<HTMLSelectElement>('scale').addEventListener('change', (e) => void post('/scale', Number((e.target as HTMLSelectElement).value)));
const panel = () => { const hidden = document.body.classList.toggle('wide'); $('panel').setAttribute('aria-pressed', String(!hidden)); drawWave(); };
$('panel').addEventListener('click', panel);

const tabs = [...document.querySelectorAll<HTMLElement>('[role=tab]')];
const panels = [$('problems'), $('cuelist'), $('propspanel'), $('clippanel')];
const choose = (i: number) => { tabs.forEach((tab, k) => { tab.setAttribute('aria-selected', String(k === i)); tab.tabIndex = k === i ? 0 : -1; panels[k]!.hidden = k !== i; }); };
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => choose(i));
  tab.addEventListener('keydown', (e) => { const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!step) return; e.stopPropagation(); const to = (i + step + tabs.length) % tabs.length; choose(to); tabs[to]!.focus(); });
});

$('props').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $<HTMLTextAreaElement>('json').value.trim();
  try { await post('/props', text ? JSON.parse(text) : null); $('say').textContent = ''; } catch (error) { $('say').textContent = (error as Error).message; }
});
$('defaults').addEventListener('click', () => { $('say').textContent = ''; void post('/props', null); });

const frameAt = (e: PointerEvent) => { const box = line.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * (video?.frames ?? 0); };
let resume = false;
line.addEventListener('pointerdown', (e) => { line.setPointerCapture(e.pointerId); resume = playing; play(false); seek(Math.floor(frameAt(e))); });
line.addEventListener('pointermove', (e) => {
  if (!video) return;
  const frame = Math.min(video.frames - 1, Math.floor(frameAt(e))), hover = $('hover');
  const near = video.cues.find((cue) => Math.abs(cue.time * video!.fps - frame) < (video!.frames / line.clientWidth) * 4);
  hover.hidden = false;
  hover.style.left = `${(frame / video.frames) * 100}%`;
  hover.textContent = near ? `${clock(near.time)}  ${near.name}` : clock(frame / video.fps);
  if (line.hasPointerCapture(e.pointerId)) seek(near ? near.time * video.fps : frame);
});
line.addEventListener('pointerup', () => { if (resume) play(true); });
line.addEventListener('pointerleave', () => { $('hover').hidden = true; });

addEventListener('keydown', (e) => {
  if (video && !e.altKey && !(e.target as HTMLElement).matches('textarea, select, input') && table.key(e)) { e.preventDefault(); return; }
  if (!video || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).matches('textarea, select, input')) return;
  const step = e.shiftKey ? Math.round(video.fps) : 1, scene = sceneAt(at), { scenes } = video;
  const action: Record<string, () => void> = {
    ' ': () => play(), k: () => play(), ArrowLeft: () => { play(false); seek(at - step); }, ArrowRight: () => { play(false); seek(at + step); },
    Home: () => seek(0), End: () => seek(video!.frames - 1),
    '[': () => seek(at - scenes[scene]!.first > video!.fps * 0.3 ? scenes[scene]!.first : scenes[Math.max(0, scene - 1)]!.first), ']': () => seek(scenes[scene + 1]?.first ?? video!.frames - 1),
    l: () => $('loop').click(), m: () => mute(), p: panel,
  };
  const act = action[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  // Space on a focused button would press it as well.
  if (!act || (e.key === ' ' && (e.target as HTMLElement).matches('button:not(#play)'))) return;
  e.preventDefault();
  act();
});
addEventListener('resize', drawWave);

const table = cuttingTable({ now: () => Math.round(at) / (video?.fps ?? 30), pause: () => play(false), post, openClip: () => { document.body.classList.remove('wide'); choose(3); } });

const events = new EventSource('/events');
events.onmessage = (e) => { const event = JSON.parse(e.data as string) as PreviewEvent; update(event.state); };
events.onerror = () => { $('status').className = 'status bad'; $('status').textContent = 'The preview has stopped'; };

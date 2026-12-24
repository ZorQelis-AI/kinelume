// The cutting table under the picture, for videos made from an edit: clips are dragged, trimmed, slipped and split by hand.
// Every gesture is one of the operations of kinelume/edit; the server does it to the file, so that nothing here can differ
// from what the command line does, and a cut made here is a change in version control like any other.
import { endOf, lengthOf, OPERATIONS, type Clip, type Edit, type OperationName, type Track } from '../edit';
import { sourceTime } from '../shared/timemap';
import type { PreviewState } from './protocol';

interface Desk {
  /** Seconds at the playhead. */
  now(): number;
  pause(): void;
  post(path: string, data: unknown): Promise<Response>;
  /** Shows the panel for the chosen clip. */
  openClip(): void;
}
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string)[]) => { const el = Object.assign(document.createElement(tag), props); el.append(...children); return el as HTMLElementTagNameMap[K]; };

export function cuttingTable(desk: Desk) {
  let shown: PreviewState['edit'] = null, edit: Edit | null = null, chosen: string | null = null, ripple = false, zoom = 1, dragging = false;
  const rows = $('rows'), names = $('names'), line = $('line'), scroll = $('scroll');
  const waves = new Map<string, Promise<Uint8Array | null>>();
  const find = (id: string | null) => { for (const track of edit?.tracks ?? []) { const clip = track.clips.find((c) => c.id === id); if (clip) return { track, clip }; } return null; };
  const say = (text: string) => { $('editsay').textContent = text; };

  /** Sends an operation; the picture follows when the server has read the changed file. */
  async function run(name: OperationName, ...args: unknown[]) {
    if (!edit) return;
    say('');
    // Shown at once; the server's answer is the truth.
    try { edit = (OPERATIONS[name] as (e: Edit, ...rest: unknown[]) => Edit)(edit, ...args); draw(); } catch (error) { say((error as Error).message); draw(); return; }
    await send('/edit', { do: name, args });
  }
  async function send(path: string, data: unknown) {
    const response = await desk.post(path, data).catch(() => null);
    if (response?.ok) return;
    say(response ? await response.text() : 'The preview has stopped.');
    edit = shown?.edit ?? null;
    draw();
  }

  const percent = (seconds: number, whole: number) => `${(seconds / whole) * 100}%`;
  function wave(canvas: HTMLCanvasElement, clip: Clip) {
    const load = waves.get(clip.src!) ?? fetch(`/peaks?src=${encodeURIComponent(clip.src!)}`).then(async (r) => (r.ok ? new Uint8Array(await r.arrayBuffer()) : null), () => null);
    waves.set(clip.src!, load);
    void load.then((peaks) => {
      if (!peaks || !canvas.isConnected) return;
      const w = (canvas.width = Math.min(8000, Math.max(1, Math.round(canvas.clientWidth * devicePixelRatio)))), h = (canvas.height = Math.max(1, Math.round(canvas.clientHeight * devicePixelRatio))), c = canvas.getContext('2d')!;
      c.fillStyle = getComputedStyle(canvas).color;
      for (let x = 0; x < w; x++) {
        const [a, b] = [x, x + 1].map((p) => sourceTime((p / w) * clip.duration, clip.from ?? 0, clip.speed) * 50).sort((p, q) => p - q) as [number, number];
        let top = 0;
        for (let i = Math.floor(a); i <= Math.floor(Math.max(a, b - 1e-6)); i++) top = Math.max(top, peaks[i] ?? 0);
        const size = Math.max(1, ((top / 255) ** 1.4) * h * Math.min(1.2, clip.gain ?? 1));
        c.fillRect(x, (h - size) / 2, 1, size);
      }
    });
  }

  function draw() {
    const on = !!edit;
    document.body.classList.toggle('editing', on);
    for (const id of ['editbar', 'tab-clip']) $(id).hidden = !on;
    if (!edit) return;
    const length = Math.max(lengthOf(edit), 1e-3), e = edit;
    names.replaceChildren(...e.tracks.map((t) => make('div', { className: `name ${t.kind}`, title: `${t.id}, ${t.kind}` }, t.id)));
    rows.replaceChildren(...e.tracks.map((track) => {
      const row = make('div', { className: `row ${track.kind}${track.locked ? ' locked' : ''}${track.muted || track.hidden ? ' quiet' : ''}` });
      row.dataset.track = track.id;
      for (const clip of track.clips) {
        const el = make('button', { type: 'button', className: `clip${clip.id === chosen ? ' chosen' : ''}${clip.off ? ' off' : ''}`, title: `${clip.id}\n${clip.src ?? clip.part}\n${clip.at.toFixed(2)} to ${endOf(clip).toFixed(2)} s` }, make('span', { textContent: clip.id }));
        el.dataset.clip = clip.id;
        el.setAttribute('aria-pressed', String(clip.id === chosen));
        el.style.left = percent(clip.at, length);
        el.style.width = percent(clip.duration, length);
        if (clip.transition) { const t = make('i', { className: 'turn', title: `${clip.transition.type}, ${clip.transition.duration} s` }); t.style.width = percent(clip.transition.duration, clip.duration); el.prepend(t); }
        if (clip.src && track.kind === 'audio') { const canvas = make('canvas'); el.prepend(canvas); queueMicrotask(() => wave(canvas, clip)); }
        row.append(el);
      }
      return row;
    }));
    $<HTMLButtonElement>('undo').disabled = !shown?.undo; $<HTMLButtonElement>('redo').disabled = !shown?.redo;
    $('undo').title = shown?.undo ? `Undo: ${shown.undo} (Ctrl+Z)` : 'Nothing to undo'; $('redo').title = shown?.redo ? `Do again: ${shown.redo} (Ctrl+Y)` : 'Nothing to do again';
    for (const id of ['remove', 'slower']) $<HTMLButtonElement>(id).disabled = !find(chosen);
    form();
  }

  // ---- the chosen clip ----
  const FIELDS: { key: string; name: string; step?: number; min?: number; max?: number; of?: 'grade' | 'transition'; only?: 'picture' | 'sound'; plain: number }[] = [
    { key: 'at', name: 'Starts at', step: 0.01, plain: 0 }, { key: 'duration', name: 'Length', step: 0.01, plain: 0 }, { key: 'from', name: 'From, in its file', step: 0.01, plain: 0 },
    { key: 'gain', name: 'Level', min: 0, max: 2, step: 0.01, only: 'sound', plain: 1 }, { key: 'fadeIn', name: 'Fade in', step: 0.05, only: 'sound', plain: 0 }, { key: 'fadeOut', name: 'Fade out', step: 0.05, only: 'sound', plain: 0 },
    ...([['exposure', 'Exposure', -2, 2], ['contrast', 'Contrast', -1, 1], ['shadows', 'Shadows', -1, 1], ['highlights', 'Highlights', -1, 1], ['temperature', 'Warmth', -1, 1], ['tint', 'Tint', -1, 1], ['saturation', 'Saturation', -1, 1], ['vibrance', 'Vibrance', -1, 1]] as const)
      .map(([key, name, min, max]) => ({ key, name, min, max, step: 0.01, of: 'grade' as const, only: 'picture' as const, plain: 0 })),
  ];
  function form() {
    const panel = $('clipform'), found = find(chosen);
    if (panel.contains(document.activeElement) && panel.dataset.clip === chosen) return;
    panel.dataset.clip = chosen ?? '';
    if (!found) { panel.replaceChildren(make('div', { className: 'empty', textContent: 'Choose a clip to change it.' })); return; }
    const { clip, track } = found, sound = track.kind === 'audio';
    const set = (key: string, value: number, of?: 'grade' | 'transition') => {
      if (key === 'at') return run('move', clip.id, { at: value, ripple: false });
      if (key === 'duration') return run('trim', clip.id, { end: clip.at + value, ripple });
      if (key === 'from') return run('slip', clip.id, value - (clip.from ?? 0));
      if (of === 'grade') { const grade = { ...find(clip.id)?.clip.grade, [key]: value }; return run('set', clip.id, { grade: Object.values(grade).some((v) => v) ? grade : undefined }); }
      return run('set', clip.id, { [key]: value });
    };
    panel.replaceChildren(make('h3', { textContent: clip.id }), make('p', { className: 'soft', textContent: clip.src ?? `<${clip.part}>` }), ...FIELDS.filter((f) => !(f.only === 'sound' && !sound) && !(f.only === 'picture' && sound) && !(f.key === 'from' && !clip.src)).map((f) => {
      const value = Number((f.of ? (clip[f.of] as Record<string, unknown> | undefined) : (clip as unknown as Record<string, unknown>))?.[f.key] ?? f.plain), slides = f.max !== undefined;
      const input = make('input', { type: slides ? 'range' : 'number', step: f.step, ...(slides ? { min: f.min, max: f.max } : { min: 0 }), value: slides ? value : +value.toFixed(3) }), out = make('output', { className: 'num', textContent: slides ? value.toFixed(2) : 's' });
      input.addEventListener('input', () => { if (slides) out.textContent = Number(input.value).toFixed(2); });
      input.addEventListener('change', () => { if (input.value !== '' && Number.isFinite(Number(input.value))) void set(f.key, Number(input.value), f.of); });
      const label = make('label', { className: slides ? 'slide' : 'type' }, make('span', { textContent: f.name }), input, out);
      if (slides) label.addEventListener('dblclick', () => void set(f.key, f.plain, f.of));
      return label;
    }));
  }

  // ---- gestures ----
  const NEAR = 7;
  /** Edges, the playhead and markers pull at what is dragged past them. */
  function snapped(t: number, scale: number, except: Set<string>) {
    const places = [0, desk.now(), ...(edit!.markers ?? []).map((m) => m.at), ...edit!.tracks.flatMap((k) => k.clips.filter((c) => !except.has(c.id)).flatMap((c) => [c.at, endOf(c)]))];
    let best = t, gap = NEAR / scale;
    for (const p of places) if (Math.abs(p - t) < gap) { gap = Math.abs(p - t); best = p; }
    return best;
  }
  const family = (clip: Clip) => new Set(clip.link ? edit!.tracks.flatMap((t) => t.clips.filter((c) => c.link === clip.link).map((c) => c.id)) : [clip.id]);
  rows.addEventListener('pointerdown', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('.clip');
    if (!el || e.button || !edit) return;
    e.stopPropagation();
    desk.pause();
    const { clip, track } = find(el.dataset.clip!)!, box = el.getBoundingClientRect(), scale = line.getBoundingClientRect().width / lengthOf(edit), x = e.clientX - box.left;
    const edge = Math.min(9, box.width / 4), part = x < edge ? 'start' : x > box.width - edge ? 'end' : e.altKey ? 'slip' : 'body', base = edit, ids = family(clip);
    chosen = clip.id;
    for (const c of rows.querySelectorAll('.clip')) c.classList.toggle('chosen', (c as HTMLElement).dataset.clip === chosen);
    if (track.locked) { say(`${track.id} is locked.`); return draw(); }
    rows.setPointerCapture(e.pointerId);
    dragging = true;
    let wish: [OperationName, ...unknown[]] | null = null, moved = false;
    const go = (m: PointerEvent) => {
      const by = (m.clientX - e.clientX) / scale;
      if (!moved && Math.abs(m.clientX - e.clientX) < 3 && Math.abs(m.clientY - e.clientY) < 6) return;
      moved = true;
      if (part === 'body') {
        const a = snapped(clip.at + by, scale, ids), b = snapped(endOf(clip) + by, scale, ids) - clip.duration, at = Math.max(0, Math.abs(a - clip.at - by) <= Math.abs(b - clip.at - by) && a !== clip.at + by ? a : b);
        const over = [...rows.children].find((r) => { const q = r.getBoundingClientRect(); return m.clientY >= q.top && m.clientY < q.bottom; }) as HTMLElement | undefined, to = edit!.tracks.find((t) => t.id === over?.dataset.track);
        wish = ['move', clip.id, { at, ...(to && to.id !== track.id && !to.locked && (to.kind === 'audio') === (track.kind === 'audio') ? { track: to.id } : {}), ripple }];
      } else if (part === 'slip') wish = ['slip', clip.id, -by];
      else {
        const t = snapped((part === 'end' ? endOf(clip) : clip.at) + by, scale, ids);
        // With Ctrl the neighbour gives way: the cut is rolled.
        const before = track.clips.find((c) => Math.abs(endOf(c) - clip.at) < 1e-3);
        wish = m.ctrlKey || m.metaKey ? ['roll', part === 'end' ? clip.id : before?.id ?? clip.id, t - (part === 'end' ? endOf(clip) : clip.at)] : ['trim', clip.id, { [part]: t, ripple }];
      }
      try { edit = (OPERATIONS[wish[0]] as (x: Edit, ...rest: unknown[]) => Edit)(base, ...wish.slice(1)); say(''); draw(); } catch (error) { say((error as Error).message); wish = null; edit = base; draw(); }
    };
    const end = (m: PointerEvent) => {
      rows.removeEventListener('pointermove', go); rows.removeEventListener('pointerup', end); rows.removeEventListener('pointercancel', end);
      dragging = false;
      edit = base;
      if (m.type === 'pointerup' && wish && moved) void run(...(wish as [OperationName, ...unknown[]]));
      else { draw(); if (!moved) desk.openClip(); }
    };
    rows.addEventListener('pointermove', go); rows.addEventListener('pointerup', end); rows.addEventListener('pointercancel', end);
  });
  rows.addEventListener('pointermove', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('.clip');
    if (!el || e.buttons) return;
    const box = el.getBoundingClientRect(), edge = Math.min(9, box.width / 4), x = e.clientX - box.left;
    el.style.cursor = x < edge || x > box.width - edge ? 'ew-resize' : e.altKey ? 'col-resize' : 'grab';
  });
  rows.addEventListener('focusin', (e) => { const id = (e.target as HTMLElement).dataset?.clip; if (id && id !== chosen && (e.target as HTMLElement).matches(':focus-visible')) { chosen = id; for (const c of rows.querySelectorAll('.clip')) c.classList.toggle('chosen', (c as HTMLElement).dataset.clip === id); form(); } });

  const cut = () => { const t = desk.now(), found = find(chosen); return run('split', t, found && found.clip.at < t && endOf(found.clip) > t ? { clip: chosen } : {}); };
  const remove = () => { if (find(chosen)) { const id = chosen; chosen = null; void run('remove', id, { ripple }); } };
  $('split').addEventListener('click', () => void cut());
  $('remove').addEventListener('click', remove);
  $('ripple').addEventListener('click', () => { ripple = !ripple; $('ripple').setAttribute('aria-pressed', String(ripple)); });
  $('undo').addEventListener('click', () => void send('/undo', -1));
  $('redo').addEventListener('click', () => void send('/undo', 1));
  $<HTMLSelectElement>('slower').addEventListener('change', (e) => { const box = e.target as HTMLSelectElement, v = Number(box.value); box.value = ''; if (v && chosen) void run('speed', chosen, v, { ripple }); });
  const setZoom = (to: number, around = 0.5) => {
    const before = scroll.scrollLeft + around * scroll.clientWidth, was = zoom;
    zoom = Math.max(1, Math.min(60, to));
    line.style.width = `${zoom * 100}%`;
    scroll.scrollLeft = (before * zoom) / was - around * scroll.clientWidth;
    draw();
    dispatchEvent(new Event('resize'));
  };
  scroll.addEventListener('wheel', (e) => { if (!edit || !(e.ctrlKey || e.metaKey)) return; e.preventDefault(); const box = scroll.getBoundingClientRect(); setZoom(zoom * Math.exp(-e.deltaY / 300), (e.clientX - box.left) / box.width); }, { passive: false });
  $('closer').addEventListener('click', () => setZoom(zoom * 1.6));
  $('wider').addEventListener('click', () => setZoom(zoom / 1.6));

  return {
    update(next: PreviewState['edit']) { shown = next; if (dragging) return; edit = next?.edit ?? null; if (!find(chosen)) chosen = null; draw(); },
    /** Handles a key; true when it was one of its own. */
    key(e: KeyboardEvent): boolean {
      if (!edit) return false;
      const key = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) { if (key === 'z' && !e.shiftKey) $('undo').click(); else if (key === 'y' || key === 'z') $('redo').click(); else return false; return true; }
      if (key === 's') void cut();
      else if (key === 'delete' || key === 'backspace') remove();
      else if (key === 'r') $('ripple').click();
      else if ((key === ',' || key === '.') && chosen) void run('move', chosen, { at: find(chosen)!.clip.at + (key === ',' ? -1 : 1) / edit.fps });
      else if (key === '+' || key === '=') setZoom(zoom * 1.6);
      else if (key === '-') setZoom(zoom / 1.6);
      else return false;
      return true;
    },
  };
}

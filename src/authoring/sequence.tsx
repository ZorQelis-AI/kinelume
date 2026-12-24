// An edit (see kinelume/edit) as scenes: every cut of the main track is a scene of its own, so all transitions work between
// clips, and after a change only the clips that changed are drawn again.
import { createElement, type ComponentType } from 'react';
import { checked, endOf, lengthOf, type Clip, type Edit, type Track } from '../edit';
import type { Anim } from '../shared/anim';
import type { Effects } from '../shared/types';
import { Layer, Motion, Music, Scene, Sfx, Video, Voice, asset } from './components';

const PICTURES = /\.(png|jpe?g|webp|gif|avif|svg)$/i;

/** The same movement for an element that began `by` seconds ago. */
const underway = (v: Anim, by: number): Anim => (typeof v === 'number' ? v : 'keys' in v ? { keys: v.keys.map(([t, ...rest]) => [t - by, ...rest] as typeof v.keys[number]) } : 'curve' in v ? { curve: v.curve.map(([t, x]): [number, number] => [t - by, x]) } : { ...v, from: v.from + v.spin * by });

/** What one clip shows inside a scene that starts at `start` and lasts `length`. `id` is its own in the scene it begins in, and another one in every other. */
function Shown({ clip, id, start, length, parts }: { clip: Clip; id: string; start: number; length: number; parts: Record<string, ComponentType<any>> }) {
  const at = clip.at - start, until = Math.min(length, endOf(clip) - start), { box } = clip;
  const place = box ? { position: 'absolute' as const, left: box.x, top: box.y, width: box.width, height: box.height } : { position: 'absolute' as const, inset: 0 };
  // An element that began in an earlier scene goes on where it was: its own times count from its own start.
  const motion = { id, at: Math.max(0, at), until, style: place, grade: clip.grade, blend: clip.blend, animate: at < 0 && clip.animate ? Object.fromEntries(Object.entries(clip.animate).map(([k, v]) => [k, underway(v, -at)])) as Clip['animate'] : clip.animate };
  if (clip.part) {
    const Part = Object.hasOwn(parts, clip.part) ? parts[clip.part] : undefined;
    if (!Part) throw new Error(`The edit uses a component "${clip.part}" that <Sequence parts> was not given. It has: ${Object.keys(parts).join(', ') || 'none'}.`);
    return <Layer id={`${id}-layer`}>{createElement(Part, { ...clip.props, id, at: Math.max(0, at), until, began: at })}</Layer>;
  }
  if (PICTURES.test(clip.src!)) return <Layer id={`${id}-layer`}><Motion {...motion}><img src={asset(clip.src!)} alt="" style={{ width: '100%', height: '100%', objectFit: clip.fit ?? 'cover', display: 'block' }} /></Motion></Layer>;
  return <Layer id={`${id}-layer`}><Video {...motion} src={clip.src!} from={clip.from} speed={clip.speed} timelineAt={at} fit={clip.fit} chromaKey={clip.chromaKey} /></Layer>;
}

/**
 * Shows an edit: the first video track is cut into scenes, further tracks lie over it, and all sound plays at its own
 * place. `parts` are your own components for graphics tracks (titles, lower thirds); they are given the clip's `props`,
 * an `id` for their `Motion`, `at` and `until` in seconds of the scene, and `began`, which is below 0 when the clip began in an
 * earlier scene: such a part should not enter again.
 */
export function Sequence({ edit: given, parts = {}, effects }: { edit: Edit | unknown; parts?: Record<string, ComponentType<any>>; effects?: Effects }) {
  const edit = checked(given), end = lengthOf(edit), on = (t: Track) => t.clips.filter((c) => !c.off).sort((a, b) => a.at - b.at);
  const pictures = edit.tracks.filter((t) => t.kind !== 'audio' && !t.hidden), main = pictures.find((t) => t.kind === 'video') ?? pictures[0];
  if (!main) throw new Error('This edit has no video or graphics track to show.');
  // Gaps of the main track are scenes too: black, with whatever lies above.
  const cuts: { id: string; from: number; to: number; clip?: Clip }[] = [];
  let at = 0;
  for (const clip of on(main)) { if (clip.at > at + 1e-4) cuts.push({ id: `gap-${cuts.length}`, from: at, to: clip.at }); cuts.push({ id: clip.id, from: clip.at, to: endOf(clip), clip }); at = endOf(clip); }
  if (end > at + 1e-4) cuts.push({ id: `gap-${cuts.length}`, from: at, to: end });
  return (
    <>
      {cuts.map(({ id, from, to, clip }, i) => {
        // The next scene's transition still shows this one: what lies above has to be there that long.
        const tail = cuts[i + 1]?.clip?.transition?.duration ?? 0;
        return (
          <Scene key={id} id={id} duration={to - from} transition={i ? clip?.transition : undefined} effects={{ ...effects, ...clip?.effects }}>
            {clip ? <Shown id={clip.id} clip={{ ...clip, duration: clip.duration + tail }} start={from} length={to - from + tail} parts={parts} /> : null}
            {pictures.filter((t) => t !== main).flatMap((t) => on(t).filter((c) => c.at < to + tail - 1e-4 && endOf(c) > from + 1e-4).map((c) => <Shown key={c.id} id={c.at >= from - 1e-4 && c.at < to - 1e-4 ? c.id : `${c.id}-in-${id}`} clip={c} start={from} length={to - from + tail} parts={parts} />))}
          </Scene>
        );
      })}
      {edit.tracks.flatMap((t) => (t.muted ? [] : on(t).filter((c) => c.src && !PICTURES.test(c.src) && (t.kind === 'audio' ? c.gain !== 0 : (c.gain ?? 0) > 0)).map((c) => {
        const Sound = t.role === 'voice' ? Voice : t.role === 'music' ? Music : Sfx;
        const fx = [t.fx, c.fx].flat().filter((x) => x !== undefined);
        return <Sound key={`${c.id}-sound`} src={c.src!} at={c.at} from={c.from} duration={c.duration} speed={c.speed} keepPitch={c.keepPitch} gain={(c.gain ?? 1) * (t.gain ?? 1)} volume={c.volume} fadeIn={c.fadeIn ?? 0.01} fadeOut={c.fadeOut ?? 0.01} pan={c.pan} fx={fx.length ? fx : undefined} duck={t.duck} />;
      })))}
    </>
  );
}

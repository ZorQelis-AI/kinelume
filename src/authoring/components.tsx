// Structure and timing in React; appearance in whatever HTML and CSS you put inside.
import {
  Fragment, useContext, useId, useLayoutEffect, useMemo, useRef, useSyncExternalStore,
  type CSSProperties, type ElementType, type ReactNode, type Ref,
} from 'react';
import type { AudioSpec, Effects, MotionSpec, MusicStyle, PresetName, SceneDoc, SfxName, TransitionName, TransitionSpec } from '../shared/types';
import type { Score } from '../score';
import { EFFECTS } from '../score/effects';
import { STYLES } from '../score/instruments';
import { mediaUrl } from '../shared/media';
import { SceneContext, StaggerContext, liveClock, seekers, useVideo } from './context';

const cls = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ');

/** URL of a file inside the project folder. */
export const asset = (path: string) => mediaUrl(path);

export function Scene({ id, duration, transition, effects, camera, children }: {
  id: string;
  duration: number;
  transition?: TransitionName | (Omit<TransitionSpec, 'duration'> & { duration?: number });
  effects?: Effects;
  camera?: SceneDoc['camera'];
  children?: ReactNode;
}) {
  const move = typeof transition === 'string' ? { type: transition, duration: 0.6 } : transition ? { duration: 0.6, ...transition } : null;
  const spec = { id, duration, transition: move, effects: effects ?? {}, camera: camera ?? {} };
  return (
    <SceneContext.Provider value={{ id, duration }}>
      <div className="kl-scene" data-kl="scene" data-kl-spec={JSON.stringify(spec)}>{children}</div>
    </SceneContext.Provider>
  );
}

/** A full-frame HTML surface. Layers stack in the order they appear in the scene. */
export function Layer({ id, texture, size, className, style, children }: {
  id?: string;
  /** Not drawn on screen; used as a 3D screen material. */
  texture?: boolean;
  size?: [width: number, height: number];
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  const box = texture && size ? { width: size[0], height: size[1], ...style } : style;
  return (
    <div
      className={cls('kl-layer', texture && 'kl-texture', className)}
      style={box}
      data-kl="layer"
      data-kl-spec={JSON.stringify({ id, texture: !!texture })}
    >
      {children}
    </div>
  );
}

export interface MotionProps extends MotionSpec {
  as?: ElementType;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  elementRef?: Ref<HTMLElement>;
}

/** The offset itself is worked out from document order after layout, so re-renders cannot shift it. */
function useStagger() {
  const group = useContext(StaggerContext);
  return group ? { at: group.at, stagger: { group: group.id, step: group.step } } : null;
}

/** An element that moves as one piece. It is photographed once and animated on the GPU. The stage names it if you do not. */
export function Motion({ as: Tag = 'div', className, style, children, elementRef, ...spec }: MotionProps) {
  const stagger = useStagger();
  const merged: MotionSpec = stagger
    ? { ...spec, at: spec.at ?? stagger.at, stagger: spec.stagger ?? stagger.stagger }
    : spec;
  return (
    <Tag
      ref={elementRef}
      className={className}
      style={style}
      data-kl="plane"
      data-kl-id={spec.id}
      data-kl-spec={JSON.stringify(merged)}
    >
      {/* Children of a staggered element do not take their own stagger slots. */}
      <StaggerContext.Provider value={null}>{children}</StaggerContext.Provider>
    </Tag>
  );
}

export function Stagger({ at = 0, step, children }: { at?: number | string; step?: number; children?: ReactNode }) {
  const id = useId();
  const value = useMemo(() => ({ id, at, step }), [id, at, step]);
  return <StaggerContext.Provider value={value}>{children}</StaggerContext.Provider>;
}

/** Kinetic typography: each word is its own moving element. */
export function Words({ text, id, at = 0, step, enter = 'rise', className, style, wordClassName, ...motion }:
  Omit<MotionProps, 'children'> & { text: string; step?: number; wordClassName?: string; enter?: PresetName }) {
  const { theme } = useVideo();
  const gap = step ?? theme.motion.stagger;
  const words = text.split(/\s+/).filter(Boolean);
  return (
    <span className={className} style={style}>
      <StaggerContext.Provider value={null}>
      {words.map((word, i) => (
        <Fragment key={i}>
          {i ? ' ' : ''}
          <Motion as="span" {...motion} id={i === 0 ? id : undefined} at={at} offset={i * gap} enter={enter}
            className={wordClassName} style={{ display: 'inline-block' }}>
            {word}
          </Motion>
        </Fragment>
      ))}
      </StaggerContext.Provider>
    </span>
  );
}

/** A GSAP timeline, for motion that changes the pixels themselves. */
export function Gsap({ build, timelineAt = 0, children, ...motion }: MotionProps & {
  build: (root: HTMLElement) => { pause(): unknown; seek(time: number, suppressEvents?: boolean): unknown };
  timelineAt?: number;
}) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = ref.current!;
    const timeline = build(element);
    timeline.pause();
    const seeker = { element, seek: (t: number) => void timeline.seek(Math.max(0, t - timelineAt), false) };
    seekers.add(seeker);
    seeker.seek(0);
    return () => {
      seekers.delete(seeker);
      (timeline as { kill?: () => void }).kill?.();
    };
    // The timeline is built once; the stage renders a single time.
  }, []);
  return <Motion {...motion} live elementRef={ref}>{children}</Motion>;
}

/** Frame-driven React: the children are a function of time. */
export function Live({ children, ...motion }: Omit<MotionProps, 'children'> & {
  children: (state: { time: number; frame: number; progress: number }) => ReactNode;
}) {
  const time = useSyncExternalStore(liveClock.subscribe, liveClock.read);
  const { fps } = useVideo();
  const scene = useContext(SceneContext);
  return (
    <Motion {...motion} live>
      {children({ time, frame: Math.round(time * fps), progress: scene && scene.duration > 0 ? time / scene.duration : 0 })}
    </Motion>
  );
}

interface ClipWindow extends Window {
  kinelume?: { seek?: (time: number) => void };
  __timelines?: Record<string, { pause(): void; seek(t: number, suppress?: boolean): void }>;
}

function seekClip(frame: HTMLIFrameElement, t: number) {
  const win = frame.contentWindow as ClipWindow | null;
  if (!win) return;
  win.kinelume?.seek?.(t);
  for (const timeline of Object.values(win.__timelines ?? {})) {
    timeline.pause();
    timeline.seek(t, false);
  }
  for (const el of win.document.querySelectorAll<HTMLElement>('.clip[data-start]')) {
    const start = Number(el.dataset.start);
    const length = Number(el.dataset.duration) || Infinity;
    el.style.visibility = t >= start && t < start + length ? '' : 'hidden';
  }
  for (const animation of win.document.getAnimations()) {
    animation.pause();
    animation.currentTime = t * 1000;
  }
}

/** A plain HTML/CSS/JS file: GSAP timelines, CSS animations or `window.kinelume.seek`. */
export function HtmlClip({ src, timelineAt = 0, style, ...motion }: MotionProps & { src: string; timelineAt?: number }) {
  const ref = useRef<HTMLIFrameElement>(null);
  useLayoutEffect(() => {
    const frame = ref.current!;
    const seeker = { element: frame, seek: (t: number) => seekClip(frame, Math.max(0, t - timelineAt)) };
    seekers.add(seeker);
    return () => void seekers.delete(seeker);
  }, []);
  return (
    <Motion {...motion} live style={{ position: 'absolute', inset: 0, ...style }}>
      <iframe ref={ref} className="kl-clip" src={asset(src)} />
    </Motion>
  );
}

/** Footage. It is seeked to the exact time of every frame, so playback is frame-accurate. */
export function Video({ src, from = 0, loop = false, timelineAt = 0, sound = 0, style, className, ...motion }: MotionProps & {
  src: string;
  /** Where in the file to start, in seconds. */
  from?: number;
  loop?: boolean;
  /** When it starts playing, in seconds from the start of the scene. */
  timelineAt?: number;
  /** Plays the file's own sound: its gain, or `true` for 1. It is heard until the scene, or the element's `until`, is over. */
  sound?: number | boolean;
}) {
  const scene = useContext(SceneContext);
  const end = Math.min(scene?.duration ?? Infinity, motion.until ?? Infinity);
  return (
    <Motion {...motion} live style={style} className={className}>
      <video
        src={asset(src)} muted playsInline preload="auto" data-kl-video=""
        data-kl-from={from} data-kl-at={timelineAt} data-kl-loop={loop ? '1' : '0'}
        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
      />
      {sound ? <AudioMarker type="sfx" src={src} at={timelineAt} from={from} loop={loop} gain={Number(sound)} fadeIn={0.02} fadeOut={0.05} duration={Number.isFinite(end) ? Math.max(0, end - timelineAt) : undefined} /> : null}
    </Motion>
  );
}

export function Backdrop({ id = 'backdrop', type = 'aurora', colors, speed = 1, intensity = 1 }: {
  id?: string;
  type?: 'gradient' | 'aurora' | 'grid' | 'spotlight';
  colors?: string[];
  speed?: number;
  intensity?: number;
}) {
  const { theme } = useVideo();
  const palette = colors ?? [theme.colors.bg, theme.colors.accent, theme.colors.accent2];
  return <div data-kl="backdrop" data-kl-spec={JSON.stringify({ kind: 'backdrop', id, type, colors: palette, speed, intensity })} />;
}

export function Particles({ id = 'particles', type = 'dust', count = 160, seed = 1, colors, size = 1, speed = 1, at = 0 }: {
  id?: string;
  type?: 'dust' | 'bokeh' | 'confetti' | 'sparks';
  count?: number;
  seed?: number;
  colors?: string[];
  size?: number;
  speed?: number;
  at?: number;
}) {
  const { theme } = useVideo();
  const palette = colors ?? [theme.colors.text, theme.colors.accent, theme.colors.accent2];
  return <div data-kl="particles" data-kl-spec={JSON.stringify({ kind: 'particles', id, type, count, seed, colors: palette, size, speed, at })} />;
}

function AudioMarker(spec: Omit<AudioSpec, 'scene'>) {
  const scene = useContext(SceneContext);
  return <span hidden data-kl="audio" data-kl-spec={JSON.stringify({ ...spec, scene: scene?.id ?? null })} />;
}

interface FileSound {
  /** A sound or video file: "audio/hit.wav", or an imported one. */
  src?: string;
  /** For files: where in the file to start, in seconds. */
  from?: number;
  /** Seconds to play. */
  duration?: number;
  /** Repeats the file until its duration, its scene or the video is over. */
  loop?: boolean;
  /** Seconds of fading at the start and at the end. */
  fadeIn?: number;
  fadeOut?: number;
  /** Semitones up or down (a file gets shorter or longer with it, like a record). */
  pitch?: number;
  /** -1 left to 1 right. */
  pan?: number;
  /** Level over time, on top of `gain`: [seconds from its start, level] points. */
  volume?: [seconds: number, level: number][];
  at?: number | string;
  gain?: number;
}

const known = (what: string, name: string, names: readonly string[]) => { if (!names.includes(name)) throw new Error(`There is no ${what} "${name}". Use ${names.join(', ')}.`); };

/** A sound effect by name, or your own file. Every use of a name is another take of it; `seed` picks one. */
export const Sfx = ({ at = 0, gain = 1, ...sound }: { sound?: SfxName; seed?: number } & FileSound) => {
  if (sound.sound !== undefined) known('sound effect', sound.sound, Object.keys(EFFECTS));
  return <AudioMarker type="sfx" at={at} gain={gain} {...sound} />;
};

/**
 * Music: a score written with `kinelume/score`, your own file, or a piece that KineLume writes in a `style`. It ends with
 * its scene (or the video) and fades by itself.
 */
export const Music = ({ style = 'ambient', arc, seed, score, src, at = 0, gain = 0.5, ...file }: {
  score?: Score;
  style?: MusicStyle;
  /** How intense a style is over its length, as [position 0-1, energy 0-1] pairs. */
  arc?: [position: number, energy: number][];
  /** Another number, another piece in the same style. Left out, the piece belongs to the theme. */
  seed?: number;
} & FileSound) => {
  const written = !src && !score;
  if (written) known('music style', style, STYLES);
  return <AudioMarker type="music" {...(written ? { style, arc, seed } : { score, src })} at={at} gain={gain} {...file} />;
};

/** A recording of someone speaking. Music plays quieter under it. */
export const Voice = ({ at = 0, gain = 1, ...file }: FileSound & { src: string }) => <AudioMarker type="voice" at={at} gain={gain} {...file} />;

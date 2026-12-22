// Captions that follow a recording. Every line (or word) is an element of its own that is photographed once, so they
// cost next to nothing to draw.
import { useContext, useMemo, type CSSProperties } from 'react';
import { splitCaptions, parseCaptions, type Caption } from '../shared/captions';
import { keys } from '../shared/anim';
import type { MotionSpec, PresetName } from '../shared/types';
import { Layer, Motion } from './components';
import { SceneContext, StaggerContext, useVideo } from './context';

export interface CaptionsProps {
  /** The contents of an .srt or .vtt file (`import talk from './talk.srt'`), a speech tool's JSON, or captions. */
  source: string | object;
  /** When the recording starts, in seconds from the start of the scene (give the same `at` as its `<Voice>`). */
  at?: number;
  /** `video` counts `at` from the start of the video: put the same `<Captions>` in every scene, and each shows its part. */
  clock?: 'scene' | 'video';
  /**
   * `line` shows whole lines; `word` marks the word being said; `karaoke` marks all that has been said; `build` adds
   * the words as they are said.
   */
  mode?: 'line' | 'word' | 'karaoke' | 'build';
  /** Longest line, in words and in letters. Files that come in lines keep them unless one of these is given. */
  maxWords?: number;
  maxCharacters?: number;
  position?: 'top' | 'middle' | 'bottom';
  /** How a line comes in (or a word, in `build`). */
  enter?: PresetName;
  /** The colour of marked words; `activeStyle` can say more (it must not change the size of the word). */
  color?: string;
  activeStyle?: CSSProperties;
  id?: string;
  className?: string;
  /** Style of a line: font, size, background. */
  style?: CSSProperties;
}

export function Captions({
  source, at = 0, clock = 'scene', mode = 'line', maxWords, maxCharacters, position = 'bottom', enter, color = 'var(--kl-accent)', activeStyle, id = 'captions', className, style,
}: CaptionsProps) {
  const { width, height } = useVideo();
  const scene = useContext(SceneContext);
  const lines = useMemo(() => {
    const all = parseCaptions(source);
    return maxWords || maxCharacters ? splitCaptions(all, { words: maxWords ?? 99, characters: maxCharacters ?? 999 }) : all;
  }, [source, maxWords, maxCharacters]);
  const tall = height > width;
  const box: CSSProperties = {
    gridArea: '1 / 1', maxWidth: '100%', padding: '0.28em 0.7em', borderRadius: '0.35em', textAlign: 'center', textWrap: 'balance',
    background: 'color-mix(in srgb, var(--kl-bg) 78%, transparent)', color: 'var(--kl-text)',
    fontFamily: 'var(--kl-display)', fontWeight: 700, lineHeight: 1.25, fontSize: Math.round(Math.min(width, height) * (tall ? 0.062 : 0.05)), ...style,
  };
  const seen = (from: number, to: number) => clock === 'video' || (at + to > 0 && at + from < (scene?.duration ?? Infinity));
  const span = (from: number, to: number): MotionSpec => ({ at: at + from, until: at + to, clock });
  const marked: CSSProperties = { color, ...activeStyle };

  const words = (line: Caption) => line.words.map((word, i) => {
    const from = word.from, to = mode === 'karaoke' ? line.to : Math.max(word.to, Math.min(line.words[i + 1]?.from ?? line.to, word.to + 0.25));
    const gap = i ? ' ' : '';
    if (mode === 'build') {
      return <span key={i}>{gap}<Motion as="span" style={{ display: 'inline-block' }} spoken="word" {...span(from, line.to)} enter={enter ?? 'none'} duration={0.18}>{word.text}</Motion></span>;
    }
    // The word and its marked twin take turns, so neither shines through at the other's edges.
    // A hair early, because an element is on screen from its first instant on and a key counts only after its own.
    const off = from - line.from - 1e-6, back = to - line.from - 1e-6;
    return (
      <span key={i}>{gap}
        <span style={{ position: 'relative', display: 'inline-block' }}>
          <Motion as="span" style={{ display: 'inline-block' }} spoken="word" {...span(line.from, line.to)}
            animate={{ opacity: keys([-1, 1], [off, 1], [off, 0], [back, 0], [back, to < line.to - 1e-6 ? 1 : 0]) }}>{word.text}</Motion>
          <Motion as="span" style={{ position: 'absolute', inset: 0, ...marked }} spoken="word" {...span(from, to)}><span aria-hidden="true">{word.text}</span></Motion>
        </span>
      </span>
    );
  });

  return (
    <Layer id={id} style={{
      display: 'grid', justifyItems: 'center', alignItems: position === 'top' ? 'start' : position === 'middle' ? 'center' : 'end',
      padding: `${Math.round(height * (tall ? 0.16 : 0.08))}px ${Math.round(width * 0.08)}px`,
    }}>
      <StaggerContext.Provider value={null}>
        {lines.filter((line) => seen(line.from, line.to)).map((line, i) => (
          <Motion key={i} as="p" className={className} style={box} spoken="line" {...span(line.from, line.to)} enter={mode === 'build' ? 'none' : enter ?? 'none'} duration={0.2}>
            {mode === 'line' ? line.text : words(line)}
          </Motion>
        ))}
      </StaggerContext.Provider>
    </Layer>
  );
}

// Direction: poster (cobalt blocks, off-white type, yellow, black outlines). Copy this file and style.css over the starter's theme.ts and style.css to use it.
import { defineTheme } from 'kinelume';

export const theme = defineTheme({
  name: 'poster',
  colors: { bg: '#1f3cff', surface: '#f6f1e6', text: '#f6f1e6', muted: '#f6f1e6', accent: '#ffd400', accent2: '#0d0d0d' },
  // No bloom or glow in this direction; a little grain keeps flat colour from looking like a slide.
  effects: { grain: 0.03, vignette: 0, bloom: 0 },
  lighting: 'soft',
  // A bar is 4 beats, 240 / bpm seconds (2 s at 120 bpm): make scene lengths whole bars so cuts land on the beat.
  sound: { bpm: 124, root: 48, tone: 'bright' },
});

/** Flat background: no gradient, no aurora. */
export const flat = [theme.colors.bg, theme.colors.bg, theme.colors.bg];

/** How hard the music plays over the film: [position 0-1, energy 0-1]. Quiet start, lift in the middle, soft end. */
export const ARC: [number, number][] = [[0, 0.2], [0.3, 0.45], [0.5, 0.8], [0.85, 0.85], [1, 0.2]];

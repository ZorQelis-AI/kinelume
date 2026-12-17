// Direction: mono night (near-black, off-white, one acid lime). Copy this file and style.css over the starter's theme.ts and style.css to use it.
import { defineTheme } from 'kinelume';

export const theme = defineTheme({
  name: 'mono-night',
  colors: { bg: '#0b0c0d', surface: '#141517', text: '#ecebe6', muted: '#a3a39b', accent: '#c8ff3e', accent2: '#ecebe6' },
  // No bloom or glow in this direction; a little grain keeps flat colour from looking like a slide.
  effects: { grain: 0.035, vignette: 0.18, bloom: 0 },
  lighting: 'studio',
  // A bar is 4 beats, 240 / bpm seconds (2 s at 120 bpm): make scene lengths whole bars so cuts land on the beat.
  sound: { bpm: 112, root: 43, tone: 'deep' },
});

/** Flat background: no gradient, no aurora. */
export const flat = [theme.colors.bg, theme.colors.bg, theme.colors.bg];

/** How hard the music plays over the film: [position 0-1, energy 0-1]. Quiet start, lift in the middle, soft end. */
export const ARC: [number, number][] = [[0, 0.2], [0.3, 0.45], [0.5, 0.8], [0.85, 0.85], [1, 0.2]];

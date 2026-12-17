// Direction: soft studio (warm light gray, deep navy, one blue, soft shadows). Copy this file and style.css over the starter's theme.ts and style.css to use it.
import { defineTheme } from 'kinelume';

export const theme = defineTheme({
  name: 'soft-studio',
  colors: { bg: '#e9e6e1', surface: '#ffffff', text: '#1c2330', muted: '#4a5260', accent: '#2a5cf0', accent2: '#ffd36e' },
  // No bloom or glow in this direction; a little grain keeps flat colour from looking like a slide.
  effects: { grain: 0.025, vignette: 0.06, bloom: 0 },
  lighting: 'soft',
  // A bar is 4 beats, 240 / bpm seconds (2 s at 120 bpm): make scene lengths whole bars so cuts land on the beat.
  sound: { bpm: 100, root: 48, tone: 'soft' },
});

/** Flat background: no gradient, no aurora. */
export const flat = [theme.colors.bg, theme.colors.bg, theme.colors.bg];

/** How hard the music plays over the film: [position 0-1, energy 0-1]. Quiet start, lift in the middle, soft end. */
export const ARC: [number, number][] = [[0, 0.2], [0.3, 0.45], [0.5, 0.8], [0.85, 0.85], [1, 0.2]];

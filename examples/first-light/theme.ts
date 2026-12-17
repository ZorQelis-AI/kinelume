import { defineTheme } from 'kinelume';

export const INK = '#f6efe4';
export const WARM = '#ffc27a';

export default defineTheme({
  name: 'first-light',
  colors: { bg: '#020203', surface: '#0c0c0f', text: INK, muted: '#b9b0a2', accent: WARM, accent2: '#8fb2ff' },
  motion: { duration: 1.1, ease: 'outExpo', distance: 26, stagger: 0.07 },
  effects: { bloom: 0, grain: 0.022, vignette: 0.22, aberration: 0.12, contrast: 0.05, saturation: 0.06 },
  lighting: 'studio',
  sound: { bpm: 120, root: 45, tone: 'deep' },
});

import { defineTheme } from 'kinelume';

/** Ash, clay, and one warm colour that belongs to the fire. */
export default defineTheme({
  name: 'twice-fired',
  colors: { bg: '#050404', surface: '#171210', text: '#f1e6d6', muted: '#a8988a', accent: '#ff8a3a', accent2: '#8fc3ad' },
  fonts: { display: 'Garamond', body: 'Garamond', mono: 'monospace' },
  motion: { duration: 1.4, ease: 'outCubic', distance: 10, stagger: 0.1 },
  effects: { grain: 0.016, vignette: 0.22, bloom: 0.1, halation: 0.35, letterbox: 2.39 },
  lighting: 'none',
  sound: { bpm: 80, root: 38, tone: 'deep' },
});

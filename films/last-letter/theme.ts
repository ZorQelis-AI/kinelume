import { defineTheme } from 'kinelume';

export default defineTheme({
  name: 'storybook',
  colors: { bg: '#f1e8d6', surface: '#e6dabf', text: '#2b211b', muted: '#7a6d5b', accent: '#b0472f', accent2: '#6f8563' },
  motion: { duration: 1.4, ease: 'outCubic', distance: 14, stagger: 0.1 },
  effects: { grain: 0.016, vignette: 0.15, bloom: 0, exposure: 0.14, contrast: 0.07 },
  sound: { bpm: 72, root: 43, tone: 'soft' },
});

import { defineTheme } from 'kinelume';

export default defineTheme({
  name: 'first-light',
  colors: { bg: '#020203', surface: '#0c0c0f', text: '#f6efe4', muted: '#c9c0b2', accent: '#ffc27a', accent2: '#8fb2ff' },
  motion: { duration: 1, ease: 'outExpo', distance: 36, stagger: 0.12 },
  effects: { grain: 0.022, vignette: 0.18, bloom: 0 },
  sound: { bpm: 120, root: 45, tone: 'deep' },
});

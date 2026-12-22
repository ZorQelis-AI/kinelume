import { defineTheme } from 'kinelume';

export default defineTheme({
  name: 'water',
  colors: { bg: '#010409', surface: '#04111f', text: '#eef6f4', muted: '#9fb9bf', accent: '#7fd0cd', accent2: '#ff7a55' },
  motion: { duration: 1.0, ease: 'outExpo', distance: 36, stagger: 0.12 },
  effects: { grain: 0.024, vignette: 0.16, bloom: 0 },
  sound: { bpm: 120, root: 40, tone: 'deep' },
});

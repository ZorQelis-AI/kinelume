import { defineTheme } from 'kinelume';

export default defineTheme({
  name: 'winter',
  colors: { bg: '#04070e', surface: '#16243f', text: '#fbf4ea', muted: '#b9c4d8', accent: '#ffb27a', accent2: '#8fb2f0' },
  motion: { duration: 0.9, ease: 'outExpo', distance: 40, stagger: 0.12 },
  effects: { grain: 0.028, vignette: 0.2, bloom: 0 },
  sound: { bpm: 120, root: 38, tone: 'deep' },
});

import { defineTheme } from 'kinelume';
import { colours } from '../../brand/mark';

export default defineTheme({
  name: 'dusk',
  colors: { bg: colours.ink, surface: colours.graphite, text: colours.porcelain, muted: '#b9bcc2', accent: colours.flare, accent2: colours.heat[1] },
  motion: { duration: 0.7, ease: 'outExpo', distance: 48, stagger: 0.09 },
  effects: { grain: 0.022, vignette: 0.12, bloom: 0 },
  // At 120 beats a minute a bar is 2 seconds: one step of the building per bar.
  sound: { bpm: 120, root: 43, tone: 'deep' },
});

import { defineTheme } from 'kinelume';
import { colours } from '../../brand/mark';

export default defineTheme({
  name: 'machine',
  colors: { bg: colours.flare, surface: colours.porcelain, text: colours.ink, muted: colours.slate, accent: colours.ink, accent2: colours.heat[1] },
  motion: { duration: 0.7, ease: 'outExpo', distance: 48, stagger: 0.09 },
  effects: { grain: 0.015, vignette: 0.05, bloom: 0 },
  sound: { bpm: 120, root: 38, tone: 'soft' },
});

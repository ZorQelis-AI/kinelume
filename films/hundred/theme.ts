import { defineTheme } from 'kinelume';
import { colours } from '../../brand/mark';

export default defineTheme({
  name: 'gallery',
  colors: { bg: colours.ink, surface: colours.graphite, text: colours.porcelain, muted: '#b9bcc2', accent: colours.flare, accent2: colours.heat[1] },
  motion: { duration: 0.7, ease: 'outExpo', distance: 48, stagger: 0.09 },
  effects: { grain: 0.018, vignette: 0.1, bloom: 0 },
  sound: { bpm: 120, root: 45, tone: 'bright' },
});

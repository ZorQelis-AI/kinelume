import { defineTheme } from 'kinelume';
import { colours } from '../../brand/mark';

export default defineTheme({
  name: 'race',
  colors: { bg: colours.ink, surface: colours.graphite, text: colours.porcelain, muted: '#8d939d', accent: colours.flare, accent2: colours.porcelain },
  motion: { duration: 0.55, ease: 'outExpo', distance: 60, stagger: 0.06 },
  effects: { grain: 0, vignette: 0, bloom: 0 },
  sound: { bpm: 120, root: 45, tone: 'bright' },
});

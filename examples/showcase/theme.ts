import { defineTheme } from 'kinelume';
import { colours } from '../../brand/mark';

export default defineTheme({
  name: 'daylight',
  colors: { bg: colours.porcelain, surface: colours.white, text: colours.ink, muted: colours.slate, accent: colours.flare, accent2: colours.ink },
  motion: { duration: 0.8, ease: 'outExpo', distance: 56, stagger: 0.09 },
  effects: { grain: 0.018, vignette: 0.03, bloom: 0 },
  lighting: 'soft',
  // At 120 beats a minute a bar is exactly 2 seconds, and every cut of the film is on a bar.
  sound: { bpm: 120, root: 45, tone: 'soft' },
});

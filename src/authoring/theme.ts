// A theme drives 2D, 3D, effects and sound together, so they read as one piece.
import type { Theme } from '../shared/types';

const fonts = {
  display: "'Space Grotesk Variable', system-ui, sans-serif",
  body: "'Inter Variable', system-ui, sans-serif",
  mono: "ui-monospace, 'Cascadia Code', Consolas, monospace",
};

const defaults: Theme = {
  name: 'custom',
  colors: { bg: '#07080d', surface: '#12141d', text: '#f4f5fb', muted: '#9aa0b8', accent: '#7c6cff', accent2: '#27d3c3' },
  fonts,
  motion: { duration: 0.8, ease: 'outExpo', distance: 48, stagger: 0.08 },
  effects: { grain: 0.035, vignette: 0.25 },
  lighting: 'studio',
  sound: { bpm: 100, root: 45, tone: 'soft' },
};

export interface ThemeInput {
  name?: string;
  colors?: Partial<Theme['colors']>;
  fonts?: Partial<Theme['fonts']>;
  motion?: Partial<Theme['motion']>;
  effects?: Theme['effects'];
  lighting?: Theme['lighting'];
  sound?: Partial<Theme['sound']>;
}

/** Any part you leave out keeps its default, so a partial theme cannot wipe the rest. */
export function defineTheme(theme: ThemeInput): Theme {
  return {
    name: theme.name ?? defaults.name,
    colors: { ...defaults.colors, ...theme.colors },
    fonts: { ...defaults.fonts, ...theme.fonts },
    motion: { ...defaults.motion, ...theme.motion },
    effects: theme.effects ?? defaults.effects,
    lighting: theme.lighting ?? defaults.lighting,
    sound: { ...defaults.sound, ...theme.sound },
  };
}

export const themes = {
  aurora: defineTheme({
    name: 'aurora',
    colors: { bg: '#07080d', surface: '#12141d', text: '#f4f5fb', muted: '#9aa0b8', accent: '#7c6cff', accent2: '#27d3c3' },
    effects: { grain: 0.035, vignette: 0.3, bloom: 0.25 },
  }),
  paper: defineTheme({
    name: 'paper',
    colors: { bg: '#f4f1ea', surface: '#ffffff', text: '#17181c', muted: '#5d606b', accent: '#e8542f', accent2: '#1f6feb' },
    effects: { grain: 0.025, vignette: 0.08 },
    lighting: 'soft',
    sound: { bpm: 92, root: 48, tone: 'bright' },
  }),
  neon: defineTheme({
    name: 'neon',
    colors: { bg: '#05030f', surface: '#130b26', text: '#fdf7ff', muted: '#b7a6d6', accent: '#ff2e88', accent2: '#22e0ff' },
    effects: { grain: 0.04, vignette: 0.35, bloom: 0.55, aberration: 0.25 },
    lighting: 'neon',
    sound: { bpm: 112, root: 43, tone: 'deep' },
  }),
};

// One set of surfaces for everything on the bench, by name: worlds swap them for materials of their own.
import { finish, form, type Vec2 } from 'kinelume/kiln';

export const INK = finish.metal('#23272e', { rough: 0.42, name: 'ink' });
export const BLACK = finish.enamel('#14171c', { coat: 0.6, rough: 0.36, name: 'black' });
export const STEEL = finish.metal('#c9ccd1', { rough: 0.26, name: 'steel' });
export const PORCELAIN = finish.enamel('#f7f4ee', { coat: 0.9, rough: 0.26, name: 'porcelain' });
export const BRICK = finish.matte('#eadfcd', { rough: 0.95, name: 'brick' });
export const FLARE = finish.enamel('#ff5a2b', { coat: 0.8, rough: 0.32, name: 'flare' });
export const HOT = finish.glow('#ff6a2a', 1, { base: '#2a0d04', name: 'hot' });
export const LIGHT = finish.glow('#fff1d6', 1, { base: '#fff1d6', name: 'light' });
export const GLASS = finish.glass({ name: 'glass' });

export const range = (n: number) => Array.from({ length: n }, (_, i) => i);
export const DEG = Math.PI / 180;
/** Turned about the bench's own axis, x. */
export const turned = (profile: Vec2[], segments = 96, closed = false) => form.lathe(profile, { segments, closed, axis: 'z' }).rotate(0, 90, 0);
/** Turned about an axis that points at the viewer. */
export const facing = (profile: Vec2[], segments = 64, closed = false) => form.lathe(profile, { segments, closed, axis: 'z' });

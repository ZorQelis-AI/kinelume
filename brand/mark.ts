// The KineLume mark, in one place: the films, the images, the 3D mark and the SVG files are all made from it.
//
// A K made of a bar and two rays: light meets the bar at one point and leaves it as two beams. The upper one is lit.

export type Point = [x: number, y: number];

/** The mark's three pieces on a 100 x 100 grid, y downwards as in SVG. */
export const bar: Point[] = [[18, 10], [34, 10], [34, 90], [18, 90]];
export const lit: Point[] = [[40, 50], [62, 10], [88, 10]];
export const ray: Point[] = [[40, 50], [88, 90], [62, 90]];
/** The box around it. */
export const box = { x: 18, y: 10, width: 70, height: 80 };

const path = (points: Point[]) => `M${points.map((p) => p.join(' ')).join('L')}Z`;
/** The same as SVG paths: `body` takes the ink (or porcelain on dark), `beam` the flare. */
export const mark = { body: path(bar) + path(ray), beam: path(lit) };

/** KineLume's colours. Flare is light: it marks one thing at a time. */
export const colours = {
  ink: '#14171c',
  graphite: '#2b3038',
  slate: '#5a606b',
  mist: '#d9d6ce',
  porcelain: '#f3f1ec',
  white: '#ffffff',
  flare: '#ff5a2b',
  /** Flare as small text on a light ground (5:1 on porcelain). */
  ember: '#c23a0f',
  /** The kiln: from white heat to the last glow. */
  heat: ['#fff1d6', '#ffb066', '#ff5a2b', '#8a220b'],
} as const;

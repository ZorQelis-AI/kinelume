// How footage and its sound run through their file: at one speed, faster and slower (a speed ramp), standing still, or
// backwards. The picture and the sound read the same map, so they stay together.

/** One speed (1 is normal, 0.5 half, -1 backwards, 0 a still), or [seconds, speed] points with smooth changes between them. */
export type Speed = number | [seconds: number, speed: number][];

/** The moment of the file, in seconds, `t` seconds after it starts to play from `from`. */
export function sourceTime(t: number, from: number, speed: Speed = 1): number {
  if (typeof speed === 'number') return from + t * speed;
  const points = [...speed].sort((a, b) => a[0] - b[0]);
  if (!points.length) return from + t;
  let at = 0, sum = 0, v = points[0]![1];
  for (const [when, next] of points) {
    const end = Math.min(t, when), span = when - at;
    if (end > at) {
      // Between two points the speed changes evenly: the way travelled is the mean of the speeds times the time.
      const reached = span > 0 ? v + ((next - v) * (end - at)) / span : next;
      sum += ((v + reached) / 2) * (end - at);
    }
    if (t <= when) return from + sum;
    at = when; v = next;
  }
  return from + sum + v * (t - at);
}
/** What is wrong with a speed; null when it is one. */
export function speedProblem(speed: unknown): string | null {
  if (speed === undefined || (typeof speed === 'number' && Number.isFinite(speed))) return null;
  if (Array.isArray(speed) && speed.length && speed.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))) return null;
  return `is ${JSON.stringify(speed)}: use a number (0.5 is slow motion, -1 backwards) or [seconds, speed] points`;
}
/** Whether every speed is one at which speech can keep its pitch. */
export const gentle = (speed: Speed) => (typeof speed === 'number' ? [speed] : speed.map((p) => p[1])).every((v) => v >= 0.4 && v <= 2.5);

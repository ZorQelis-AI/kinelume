// Runs before any project code. Time, randomness and animation frames come from the render clock,
// so a frame looks the same however the video is seeked.
const BASE = Date.UTC(2000, 0, 1);
let nowMs = 0;
let seed = 1;

function next() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const RealDate = Date;
class RenderDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(BASE + nowMs);
    else super(...(args as [number]));
  }
  static override now() {
    return BASE + nowMs;
  }
}
// `Date()` without `new` gives the time as text.
(globalThis as { Date: DateConstructor }).Date = new Proxy(RenderDate, { apply: () => new RenderDate().toString() }) as unknown as DateConstructor;
Object.defineProperty(RenderDate.prototype, 'constructor', { value: Date });
for (const name of ['format', 'formatToParts'] as const) {
  const own = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, name)!, write = (of: Intl.DateTimeFormat) => (own.get ? own.get.call(of) : own.value.bind(of)) as (date?: Date | number) => unknown;
  // Without a date it would write the computer's own time.
  Object.defineProperty(Intl.DateTimeFormat.prototype, name, { configurable: true, get(this: Intl.DateTimeFormat) { const run = write(this); return (date?: Date | number) => run(date ?? BASE + nowMs); } });
}
Math.random = next;
performance.now = () => nowMs;
Object.defineProperty(performance, 'timeOrigin', { value: BASE });
crypto.getRandomValues = (<T extends ArrayBufferView | null>(array: T): T => {
  if (array) {
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(next() * 256);
  }
  return array;
}) as typeof crypto.getRandomValues;
crypto.randomUUID = () => {
  const hex = [...crypto.getRandomValues(new Uint8Array(16))].map((b, i) => (i === 6 ? (b & 0x0f) | 0x40 : i === 8 ? (b & 0x3f) | 0x80 : b).toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

let frameId = 0;
let callbacks: { id: number; run: (time: number) => void }[] = [];
const realFrame = window.requestAnimationFrame.bind(window);
window.requestAnimationFrame = (run) => {
  callbacks.push({ id: ++frameId, run });
  return frameId;
};
window.cancelAnimationFrame = (id) => {
  callbacks = callbacks.filter((c) => c.id !== id);
};

(window as unknown as Record<string, unknown>).__klClock = {
  /** Moves the clock to `seconds` and restarts the random stream from `reseed`. */
  set(seconds: number, reseed: number) {
    nowMs = seconds * 1000;
    seed = reseed;
  },
  /** Runs the animation-frame callbacks queued so far, once. */
  tick() {
    const batch = callbacks;
    callbacks = [];
    for (const c of batch) c.run(nowMs);
  },
  /** A real animation frame, for waiting until the browser has painted; a page behind another one gets none, so not for ever. */
  paint: () => new Promise<void>((done) => { realFrame(() => realFrame(() => done())); setTimeout(done, 250); }),
};

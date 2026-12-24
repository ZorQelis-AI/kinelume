// What the page holds on the graphics card. WebGL cannot say how much memory is left, so every allocation is written
// down here: the engine keeps scenes within a budget by it, and a render that ran out can say what was too big.

/** Bytes of one texel in memory, by sized internal format. Three-channel formats take four, as cards store them. */
const TEXEL: Record<number, number> = {
  0x8229: 1, 0x8f94: 1, 0x822b: 2, 0x8051: 4, 0x8c41: 4, 0x8058: 4, 0x8c43: 4, 0x8c3a: 4, 0x8059: 4, 0x8c3d: 4, // R8, RG8, RGB8, SRGB8, RGBA8, SRGB8_A8, R11F_G11F_B10F, RGB10_A2, RGB9_E5
  0x822d: 2, 0x822f: 4, 0x881b: 8, 0x881a: 8, 0x822e: 4, 0x8230: 8, 0x8815: 16, 0x8814: 16, // R16F, RG16F, RGB16F, RGBA16F, R32F, RG32F, RGB32F, RGBA32F
  0x81a5: 2, 0x81a6: 4, 0x8cac: 4, 0x88f0: 4, 0x8cad: 8, // DEPTH16, DEPTH24, DEPTH32F, DEPTH24_STENCIL8, DEPTH32F_STENCIL8
};
/** For unsized formats (RGBA with a type), by type. */
const TYPED: Record<number, number> = { 0x1401: 4, 0x140b: 8, 0x1406: 16, 0x1405: 4, 0x1403: 2 };

interface Entry { bytes: number; what: string }

export interface MemoryReport { bytes: number; peak: number; largest: { what: string; bytes: number; count: number }[] }

export function createLedger(gl: WebGL2RenderingContext) {
  const held = new Map<object, Entry>();
  let total = 0, peak = 0;
  const own = gl as unknown as Record<string, (...args: any[]) => any>;
  const note = (thing: object | null, bytes: number, what: string) => {
    if (!thing) return;
    total += bytes - (held.get(thing)?.bytes ?? 0);
    if (bytes) held.set(thing, { bytes, what }); else held.delete(thing);
    if (total > peak) peak = total;
  };
  const after = (name: string, record: (args: any[]) => void) => {
    const original = own[name]!;
    own[name] = function counted(this: unknown, ...args: any[]) {
      const result = original.apply(gl, args);
      record(args);
      return result;
    };
  };
  const BINDING: Record<number, number> = { 0x0de1: 0x8069, 0x8513: 0x8514, 0x806f: 0x806a, 0x8c1a: 0x8c1d };
  const bound = (target: number) => gl.getParameter(BINDING[target >= 0x8515 && target <= 0x851a ? 0x8513 : target] ?? 0x8069) as WebGLTexture | null;
  const texels = (w: number, h: number, levels: number) => { let sum = 0; for (let i = 0; i < levels; i++) sum += Math.max(1, w >> i) * Math.max(1, h >> i); return sum; };
  after('texStorage2D', ([target, levels, format, w, h]) => note(bound(target), texels(w, h, levels) * (TEXEL[format] ?? 4) * (target === 0x8513 ? 6 : 1), `texture ${w}x${h}`));
  after('texStorage3D', ([target, levels, format, w, h, d]) => note(bound(target), texels(w, h, levels) * d * (TEXEL[format] ?? 4), `texture ${w}x${h}x${d}`));
  after('texImage2D', (args) => {
    // (target, level, internal, width, height, border, format, type, data) or (target, level, internal, format, type, source)
    const [target, level, format] = args;
    if (level > 0) return;
    const [w, h, type] = args.length > 6 ? [args[3], args[4], args[7]] : [args[5]?.width ?? 0, args[5]?.height ?? 0, args[4]];
    note(bound(target), w * h * (TEXEL[format] ?? TYPED[type] ?? 4) * (target >= 0x8515 ? 6 : 1), `texture ${w}x${h}`);
  });
  after('generateMipmap', ([target]) => { const texture = bound(target), known = texture && held.get(texture); if (known && !known.what.endsWith('mips')) note(texture, known.bytes * 4 / 3, `${known.what} mips`); });
  after('deleteTexture', ([texture]) => note(texture, 0, ''));
  after('renderbufferStorage', ([, format, w, h]) => note(gl.getParameter(0x8ca7), w * h * (TEXEL[format] ?? 4), `buffer ${w}x${h}`));
  after('renderbufferStorageMultisample', ([, samples, format, w, h]) => note(gl.getParameter(0x8ca7), w * h * (TEXEL[format] ?? 4) * Math.max(1, samples), `buffer ${w}x${h} x${samples}`));
  after('deleteRenderbuffer', ([buffer]) => note(buffer, 0, ''));
  const BUFFER: Record<number, number> = { 0x8892: 0x8894, 0x8893: 0x8895, 0x8a11: 0x8a28 };
  after('bufferData', ([target, data]) => { if (BUFFER[target]) note(gl.getParameter(BUFFER[target]), typeof data === 'number' ? data : data?.byteLength ?? 0, 'geometry'); });
  after('deleteBuffer', ([buffer]) => note(buffer, 0, ''));

  return {
    /** Bytes held now. */
    bytes: () => total,
    /** What is held, the largest kinds first; `peak` starts again. */
    report(): MemoryReport {
      const kinds = new Map<string, { bytes: number; count: number }>();
      for (const { bytes, what } of held.values()) { const k = kinds.get(what) ?? { bytes: 0, count: 0 }; k.bytes += bytes; k.count++; kinds.set(what, k); }
      const report = { bytes: total, peak, largest: [...kinds].map(([what, k]) => ({ what, ...k })).sort((a, b) => b.bytes - a.bytes).slice(0, 12) };
      peak = total;
      return report;
    },
  };
}
export type Ledger = ReturnType<typeof createLedger>;

// From finished frames to a video stream: reading them back from the GPU, the browser's H.264 encoder, and the uplink that
// carries raw frames to FFmpeg.
import * as THREE from 'three';
import type { VideoDoc } from '../shared/types';
import * as glsl from './shaders';

/** H.264 High profile at the lowest level that allows this many macroblocks per frame and per second. */
export function avcCodec(width: number, height: number, fps: number) {
  const frame = Math.ceil(width / 16) * Math.ceil(height / 16);
  const rate = frame * fps;
  if (frame <= 8_704 && rate <= 522_240) return 'avc1.64002a'; // 4.2
  if (frame <= 36_864 && rate <= 983_040) return 'avc1.640033'; // 5.1
  if (frame <= 36_864 && rate <= 2_073_600) return 'avc1.640034'; // 5.2
  return 'avc1.64003e'; // 6.2
}

/** The encoder settings for a video of this size; shared by the early probe and the real encoder. */
export function encoderConfig(width: number, height: number, fps: number, bitrate: number | null | undefined): VideoEncoderConfig {
  return {
    codec: avcCodec(width, height, fps), width, height, framerate: fps,
    bitrate: bitrate ?? Math.round(width * height * fps * 0.22),
    latencyMode: 'quality', avc: { format: 'annexb' },
  };
}

/** Whether this browser can encode H.264 at this size, and how; runs before the scene is set up, in parallel with it. */
export async function probeEncoder(config: VideoEncoderConfig): Promise<'hardware' | 'software' | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  for (const [name, acceleration] of [['hardware', 'prefer-hardware'], ['software', 'prefer-software']] as const) {
    const support = await VideoEncoder.isConfigSupported({ ...config, hardwareAcceleration: acceleration }).catch(() => ({ supported: false }));
    if (support.supported) return name;
  }
  return null;
}

const BT709: VideoColorSpaceInit = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false };

export interface EncodeContext {
  renderer: THREE.WebGLRenderer;
  doc: VideoDoc;
  width: number;
  height: number;
  token: string;
  bitrate?: number | null;
  /** The finished frame. */
  final: THREE.WebGLRenderTarget;
  /** Draws a full-screen pass. */
  pass(material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget): void;
  material(fragment: string, uniforms: Record<string, unknown>): THREE.ShaderMaterial;
}

/** `picture(frame)` draws a frame into `final`; everything else about a frame is decided by the caller. */
export function createEncoding(context: EncodeContext, picture: (frame: number) => void) {
  const { renderer, doc, width, height, token, final, pass } = context;

  // Frames leave the GPU as I420 in BT.709, limited range, so every encoder, hardware or software, on every platform,
  // writes the same, correctly tagged colours (see shaders.yuvFragment). Rows are padded to a multiple of four bytes.
  const stride = Math.ceil(width / 4) * 4;
  const packed = new THREE.WebGLRenderTarget(stride / 4, height * 1.5, {
    type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
  });
  const yuv = context.material(glsl.yuvFragment, { uMap: final.texture, uSize: new THREE.Vector2(width, height), uStride: stride });
  const layout: PlaneLayout[] = [
    { offset: 0, stride }, { offset: stride * height, stride: stride / 2 }, { offset: stride * height * 1.25, stride: stride / 2 },
  ];
  const i420 = new Uint8Array(stride * height * 1.5);
  /**
   * The finished frame as I420. A plain read: asking for the pixels early, through pixel buffers, was measured slower in
   * Chrome (2.2 ms a frame at 1080p against 0.8 to 1.6).
   */
  function readI420() {
    pass(yuv, packed);
    renderer.readRenderTargetPixels(packed, 0, 0, packed.width, packed.height, i420);
    return i420;
  }

  // ---- the browser's encoder ----
  // Hardware encoders work on several frames at once and idle when fewer are waiting; a frame waiting costs its size in memory.
  const depth = Math.max(4, Math.min(24, Math.floor(150e6 / (width * height * 1.5))));
  let encoder: VideoEncoder | null = null;
  let chunks: Uint8Array[] = [];
  let pending = 0;
  let part = 0;
  let count = 0;
  let name = '';
  let uploads: Promise<void> = Promise.resolve();
  let colorSpace: VideoColorSpaceInit | null = null;
  let failure: Error | null = null;
  /** Ends a wait for the encoder: a failed one never reports again. */
  let wake = () => {};

  /** Sends what has been encoded so far; the server appends, so memory stays small however long the scene. */
  function upload(last: boolean) {
    const body = new Blob(chunks as BlobPart[]);
    const segment = name;
    chunks = [];
    pending = 0;
    const index = part++;
    uploads = uploads.then(async () => {
      const response = await fetch(`/segment/${segment}?part=${index}&last=${last ? 1 : 0}`, { method: 'POST', body, headers: { 'x-kl-token': token } });
      if (!response.ok) throw new Error(`Saving the video failed (${response.status}).`);
    });
    return uploads;
  }

  function startSegment(mode: 'hardware' | 'software', segment: string, bitrate: number | null = null) {
    chunks = [];
    pending = 0;
    part = 0;
    count = 0;
    uploads = Promise.resolve();
    failure = null;
    name = segment;
    encoder = new VideoEncoder({
      output: (chunk, meta) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        chunks.push(data);
        pending += data.length;
        if (pending >= 4 * 1024 * 1024) void upload(false).catch((error) => { failure = error; });
        if (meta?.decoderConfig?.colorSpace) colorSpace = meta.decoderConfig.colorSpace;
      },
      error: (error) => { failure = error; wake(); },
    });
    encoder.configure({ ...encoderConfig(width, height, doc.fps, bitrate ?? context.bitrate), hardwareAcceleration: mode === 'hardware' ? 'prefer-hardware' : 'prefer-software' });
  }

  async function encodeFrame(frame: number) {
    if (failure) throw failure;
    picture(frame);
    const image = new VideoFrame(readI420(), {
      format: 'I420', codedWidth: width, codedHeight: height, timestamp: Math.round((count * 1e6) / doc.fps), duration: Math.round(1e6 / doc.fps), layout, colorSpace: BT709,
    });
    encoder!.encode(image, { keyFrame: count % Math.round(doc.fps * 2) === 0 });
    image.close();
    count++;
    while (encoder!.encodeQueueSize > depth && !failure) {
      await new Promise<void>((done) => { wake = done; encoder!.addEventListener('dequeue', () => done(), { once: true }); });
    }
    if (failure) throw failure;
  }

  async function finishSegment() {
    await encoder!.flush();
    encoder!.close();
    await uploads;
    if (failure) throw failure;
    await upload(true);
    return colorSpace;
  }

  /** Stops a segment that failed part-way, so the next one starts from a clean encoder. */
  function abortSegment() {
    try { if (encoder && encoder.state !== 'closed') encoder.close(); } catch { /* already closed */ }
    chunks = [];
    pending = 0;
  }

  // ---- raw frames for FFmpeg ----
  // They go over a WebSocket to this page's own server (see engine/uplink.ts); HTTP is the fallback.
  let uplink: Promise<WebSocket | null> | null = null;
  const replies: ((text: string) => void)[] = [];
  const openUplink = () => (uplink ??= new Promise<WebSocket | null>((resolve) => {
    let socket: WebSocket;
    try { socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/uplink`, [`kinelume.${token}`]); } catch { resolve(null); return; }
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => resolve(socket);
    socket.onerror = () => resolve(null);
    socket.onclose = () => { uplink = null; for (const reply of replies.splice(0)) reply('error: the uplink closed'); };
    socket.onmessage = (event) => replies.shift()?.(String(event.data));
  }));

  /** Sends one named message to the server; resolves once it has been dealt with. */
  async function post(kind: 'raw' | 'photo', label: string, body: Blob) {
    const socket = await openUplink();
    if (socket && socket.readyState === WebSocket.OPEN) {
      const head = new TextEncoder().encode(`${kind}/${label}`);
      const reply = new Promise<string>((done) => replies.push(done));
      socket.send(new Blob([new Uint8Array([head.length]), head, body]));
      const text = await reply;
      if (text !== 'ok') throw new Error(`Sending to the engine failed (${text}).`);
      return;
    }
    const response = await fetch(`/${kind}/${label}`, { method: 'POST', body, headers: { 'x-kl-token': token } });
    if (!response.ok) throw new Error(`Sending to the engine failed (${response.status}).`);
  }

  let sending: Promise<unknown> = Promise.resolve();
  let rgba: Uint8Array<ArrayBuffer> | null = null;

  /** The finished frame as FFmpeg takes it: RGBA (bottom row first; straight alpha when transparent) or I420. */
  function rawFrame(format: 'rgba' | 'i420'): Blob {
    if (format === 'rgba') {
      renderer.readRenderTargetPixels(final, 0, 0, width, height, (rgba ??= new Uint8Array(width * height * 4)));
      return new Blob([rgba]);
    }
    const data = readI420();
    if (stride === width) return new Blob([data]);
    // FFmpeg wants the rows without their padding.
    const rows = (from: number, wide: number, step: number, n: number) => Array.from({ length: n }, (_, y) => data.subarray(from + y * step, from + y * step + wide));
    return new Blob([...rows(0, width, stride, height), ...rows(stride * height, width / 2, stride / 2, height)]);
  }

  /**
   * Draws a frame and returns once it is on its way, so the next one is drawn while this one travels. One frame travels
   * at a time, which keeps them in order; a failure is thrown by the next frame or by flushRaw.
   */
  async function sendRaw(segment: string, frame: number, format: 'rgba' | 'i420') {
    picture(frame);
    const body = rawFrame(format);
    await sending;
    sending = post('raw', segment, body);
    sending.catch(() => { /* thrown where it is awaited */ });
  }

  /** Waits for the last frame to arrive, and leaves the line clear for the next segment even after a failure. */
  async function flushRaw() {
    const last = sending;
    sending = Promise.resolve();
    await last;
  }

  return { startSegment, encodeFrame, finishSegment, abortSegment, sendRaw, flushRaw, post, encoderSupport: () => probeEncoder(encoderConfig(width, height, doc.fps, context.bitrate)) };
}

// Probe: can this machine's Chrome upload a *changing* DOM element into a WebGL texture quickly?
//
// Why it matters to KineLume: elements whose pixels change every frame ("live" planes) are photographed
// with Chrome's screenshot pipeline, which tops out around 15 to 20 captures a second. Chrome's
// HTML-in-canvas API (origin trial through Chrome 160, API may still change) can copy an element
// straight into a texture with no screenshot, PNG encode or decode. This script measures that path in
// isolation. It does NOT prove it works inside KineLume's stage/compositor split; it only shows the
// ceiling is far higher.
//
// Run:  node bench/html-in-canvas-probe.mjs            (Node 22+ for the built-in WebSocket)
// Env:  KINELUME_BROWSER=<path to chrome.exe>          (default: the usual Windows/macOS/Linux locations)
//
// It starts its own Chrome with a throwaway profile and stops only that process.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CANDIDATES = [
  process.env.KINELUME_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const chrome = CANDIDATES.find((p) => existsSync(p));
if (!chrome) throw new Error('No Chrome found. Set KINELUME_BROWSER.');
const port = 9411;
const FRAMES = 120;

async function open(flags) {
  const profile = mkdtempSync(join(tmpdir(), 'klprobe-'));
  const child = spawn(chrome, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []), ...flags, 'about:blank'], { stdio: 'ignore' });
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await new Promise((r) => setTimeout(r, 250));
    target = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).then((t) => t.find((x) => x.type === 'page')).catch(() => null);
  }
  if (!target) throw new Error('The browser did not start.');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  return {
    async run(expression) {
      const m = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (m.result?.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description ?? m.result.exceptionDetails.text);
      return m.result.result.value;
    },
    async close() {
      try { ws.close(); } catch { /* already closed */ }
      child.kill();
      await new Promise((r) => setTimeout(r, 800));
      try { rmSync(profile, { recursive: true, force: true }); } catch { /* the OS may still hold it */ }
    },
  };
}

const detect = `(() => {
  const gl = typeof WebGL2RenderingContext === 'undefined' ? {} : WebGL2RenderingContext.prototype;
  const c2 = typeof CanvasRenderingContext2D === 'undefined' ? {} : CanvasRenderingContext2D.prototype;
  return {
    chrome: navigator.userAgent.match(/Chrome\\/[\\d.]+/)?.[0],
    drawElementImage: typeof c2.drawElementImage,
    texElementSubImage2D: typeof gl.texElementSubImage2D,
    requestPaint: typeof HTMLCanvasElement.prototype.requestPaint,
  };
})()`;

/** Uploads a changing element into a texture ${FRAMES} times and reads pixels back to prove the content changed. */
const bench = (w, h, transparent) => `(async () => {
  document.body.style.margin = '0';
  document.body.innerHTML = '<canvas id="c" width="${w}" height="${h}" content="drawable"><div id="e" drawable style="width:${w}px;height:${h}px;background:${transparent ? 'transparent' : '#fff'};color:#111;font:700 64px sans-serif;padding:20px;box-sizing:border-box">tick 0</div></canvas>';
  const canvas = document.getElementById('c'), element = document.getElementById('e');
  const gl = canvas.getContext('webgl2', { alpha: true, preserveDrawingBuffer: true });
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, ${w}, ${h}, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const pixels = new Uint8Array(4 * ${w} * ${h});
  const painted = () => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no paint event within 2 s')), 2000);
    canvas.addEventListener('paint', () => { clearTimeout(timer); resolve(); }, { once: true });
    canvas.requestPaint();
  });
  try { await painted(); gl.texElementSubImage2D(gl.TEXTURE_2D, 0, 0, 0, element); }
  catch (error) { return { failed: String(error.message || error).slice(0, 200) }; }
  const seen = new Set();
  let opaque = 0;
  const start = performance.now();
  for (let i = 1; i <= ${FRAMES}; i++) {
    element.textContent = 'tick ' + i;
    await painted();
    gl.texElementSubImage2D(gl.TEXTURE_2D, 0, 0, 0, element);
    if (i % 10 === 0) {
      gl.readPixels(0, 0, ${w}, ${h}, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let hash = 0; opaque = 0;
      for (let k = 0; k < pixels.length; k += 97) { hash = (hash * 31 + pixels[k]) | 0; if (pixels[k]) opaque++; }
      seen.add(hash);
    } else gl.finish();
  }
  const ms = performance.now() - start;
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  return { frames: ${FRAMES}, ms: Math.round(ms), uploadsPerSecond: +(${FRAMES} / ms * 1000).toFixed(1), distinctSamples: seen.size + ' of ' + ${FRAMES} / 10, cornerRGBA: Array.from(pixels.slice(0, 4)), glError: gl.getError() };
})()`;

const browser = await open(['--enable-blink-features=CanvasDrawElement']);
try {
  console.log('Chrome:', JSON.stringify(await browser.run(detect)));
  for (const [w, h, transparent] of [[800, 440, false], [800, 440, true], [1920, 1080, false]]) {
    console.log(`${w}x${h} ${transparent ? 'transparent' : 'opaque '}`, JSON.stringify(await browser.run(bench(w, h, transparent))));
  }
} finally {
  await browser.close();
}

// Uses the Chrome or Edge already on the machine; nothing is downloaded.
import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

export function findBrowser(): string {
  const env = process.env;
  if (env.KINELUME_BROWSER) {
    if (!existsSync(env.KINELUME_BROWSER)) throw new Error(`KINELUME_BROWSER points to "${env.KINELUME_BROWSER}", which does not exist.`);
    return env.KINELUME_BROWSER;
  }
  const candidates = [
    env.PROGRAMFILES && `${env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`,
    env['PROGRAMFILES(X86)'] && `${env['PROGRAMFILES(X86)']}\\Google\\Chrome\\Application\\chrome.exe`,
    env.LOCALAPPDATA && `${env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
    env['PROGRAMFILES(X86)'] && `${env['PROGRAMFILES(X86)']}\\Microsoft\\Edge\\Application\\msedge.exe`,
    env.PROGRAMFILES && `${env.PROGRAMFILES}\\Microsoft\\Edge\\Application\\msedge.exe`,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
    '/usr/bin/microsoft-edge',
  ];
  const found = candidates.find((path) => path && existsSync(path));
  if (!found) throw new Error('No Chrome or Edge found. Install Chrome, or set KINELUME_BROWSER to the browser executable.');
  return found;
}

/**
 * How WebGL is drawn. `hardware` uses the graphics card; `software` uses SwiftShader on the CPU (slow, but works on
 * servers and CI machines without a GPU); `auto` is `hardware` unless KINELUME_GL says otherwise.
 */
export type GlMode = 'auto' | 'hardware' | 'software';

export function glMode(requested: GlMode = 'auto'): 'hardware' | 'software' {
  const fromEnv = process.env.KINELUME_GL;
  const mode = requested !== 'auto' ? requested : fromEnv === 'software' || fromEnv === 'hardware' ? fromEnv : 'hardware';
  return mode;
}

/** Flags that keep a render offline: no DNS for anything but loopback, and no WebRTC UDP. */
export const OFFLINE_FLAGS = [
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-sync',
  '--no-first-run',
  '--no-default-browser-check',
  '--metrics-recording-only',
];

/** `gpu: true` draws with the graphics card (compositing, WebGL, encoding); `false` draws on the CPU. */
export function launch({ gpu, gl = 'auto' }: { gpu: boolean; gl?: GlMode }) {
  const software = glMode(gl) === 'software';
  return puppeteer.launch({
    executablePath: findBrowser(),
    headless: true,
    timeout: 60_000,
    protocolTimeout: 600_000, // long browser calls are made in steps below this
    args: [
      '--force-color-profile=srgb',
      // HTML-in-canvas: live elements are drawn straight into the compositor's canvas where Chrome supports it.
      '--enable-blink-features=CanvasDrawElement',
      '--font-render-hinting=none',
      '--hide-scrollbars',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      ...OFFLINE_FLAGS,
      ...(software
        ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
        : gpu
          ? ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])]
          : ['--disable-gpu']),
    ],
  });
}

// Uses the Chrome or Edge already on the machine; nothing is downloaded.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer, { type Browser } from 'puppeteer-core';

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

const PROFILE = 'kinelume-chrome-';
const profiles = new WeakMap<Browser, string>();
const wait = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });
/** Waits for something, but no longer than `ms`; leaves no timer behind that would keep the process alive. */
export const within = async (ms: number, ...things: Promise<unknown>[]) => {
  let timer: ReturnType<typeof setTimeout>;
  await Promise.race([...things, new Promise<void>((done) => { timer = setTimeout(done, ms); })]).catch(() => {});
  clearTimeout(timer!);
};

/**
 * Deletes a browser's profile, giving a virus scanner or a slow exit a moment to let go of its files. What cannot be
 * deleted now is tried again for as long as this process lives anyway, without keeping it alive, and after that is left
 * for the next run: retrying inside a recursive delete multiplies, and has kept finished commands from ending for minutes.
 */
async function removeProfile(folder: string) {
  const gone = () => rm(folder, { recursive: true, force: true, maxRetries: 0 }).then(() => true, () => false);
  for (const pause of [0, 100, 400]) {
    if (pause) await wait(pause);
    if (await gone()) return;
  }
  let tries = 30;
  const again = () => setTimeout(async () => { if (!(await gone()) && --tries) again(); }, 1000).unref();
  again();
}

let swept = false;
/** Removes the profiles of processes that ended without cleaning up. Their names carry the process that made them. */
async function sweepProfiles() {
  if (swept) return;
  swept = true;
  for (const name of await readdir(tmpdir()).catch(() => [])) {
    const pid = name.startsWith(PROFILE) ? Number(name.slice(PROFILE.length).split('-')[0]) : NaN;
    if (!Number.isInteger(pid) || pid === process.pid) continue;
    try { process.kill(pid, 0); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') await removeProfile(join(tmpdir(), name));
    }
  }
}

/** Asks the browser to quit, waits until it has, and removes its profile. Safe to call for one that has crashed. */
export async function closeBrowser(browser: Browser) {
  const child = browser.process();
  const gone = !child || child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : new Promise<void>((done) => child.once('exit', () => done()));
  // Asked directly: the driver's own way of closing falls back to killing the process tree whenever the connection ends
  // before the answer arrives, which it usually does.
  await within(3000, gone, new Promise<void>((done) => {
    const socket = new WebSocket(browser.wsEndpoint());
    socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
    socket.onclose = socket.onerror = () => done();
  }));
  await within(5000, gone);
  // Still there on a very busy computer: ended here, because the driver's way prints Windows' complaints about processes
  // that end at the same moment.
  if (process.platform === 'win32' && child?.pid && child.exitCode === null && child.signalCode === null) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    await within(3000, gone);
  }
  await within(5000, browser.close());
  const profile = profiles.get(browser);
  if (profile) await removeProfile(profile);
}

/** `gpu: true` draws with the graphics card (compositing, WebGL, encoding); `false` draws on the CPU. */
export async function launch({ gpu, gl = 'auto' }: { gpu: boolean; gl?: GlMode }): Promise<Browser> {
  const software = glMode(gl) === 'software';
  const executablePath = findBrowser();
  void sweepProfiles();
  const profile = await mkdtemp(join(tmpdir(), `${PROFILE}${process.pid}-`));
  const start = () => puppeteer.launch({
    executablePath,
    userDataDir: profile,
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
  // On a busy machine Chrome sometimes ends while it starts; the second time it does not.
  const browser = await start().catch(async () => { await wait(1500); return start(); }).catch(async (error: Error) => { await removeProfile(profile); throw error; });
  profiles.set(browser, profile);
  return browser;
}

// Uses the Chrome or Edge already on the machine; nothing is downloaded.
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rmdir, unlink } from 'node:fs/promises';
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
 * servers and CI machines without a GPU) and leaves the video hardware alone too; `auto` is `hardware` unless
 * KINELUME_GL says otherwise.
 */
export type GlMode = 'auto' | 'hardware' | 'software';

export function glMode(requested: GlMode = 'auto'): 'hardware' | 'software' {
  const fromEnv = process.env.KINELUME_GL;
  const mode = requested !== 'auto' ? requested : fromEnv === 'software' || fromEnv === 'hardware' ? fromEnv : 'hardware';
  return mode;
}

/**
 * Flags that keep a render offline. Whatever a page, a worker, a new window or WebRTC asks for, the browser finds one
 * address: the run's own server, by its port. Other programs on this computer (a database, a development server) are as
 * unreachable as the internet.
 */
export const offline = (port: number) => [
  `--host-resolver-rules=MAP 127.0.0.1:${port} 127.0.0.1:${port}, MAP * ~NOTFOUND`,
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
 * Deletes a folder one file after the other, and says whether nothing is left. `rm` starts all deletions at once: a profile
 * has a thousand files, Node has four workers for all file work, and everything else that reads or writes (a save in an
 * editor, a photograph on its way to the cache) would wait behind them for seconds.
 */
export async function clearFolder(folder: string): Promise<boolean> {
  const entries = await readdir(folder, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => (error.code === 'ENOENT' ? null : []));
  if (!entries) return true;
  const gone = (error: NodeJS.ErrnoException) => error.code === 'ENOENT';
  let clear = true;
  for (const entry of entries) {
    const path = join(folder, entry.name);
    if (!(entry.isDirectory() ? await clearFolder(path) : await unlink(path).then(() => true, gone))) clear = false;
  }
  return clear && rmdir(folder).then(() => true, gone);
}

/** One profile at a time. */
let clearing: Promise<unknown> = Promise.resolve();
const inLine = (folder: string): Promise<boolean> => { const mine = clearing.then(() => clearFolder(folder)); clearing = mine.catch(() => {}); return mine; };

/**
 * Deletes a browser's profile, giving a virus scanner or a slow exit a moment to let go of its files. What cannot be
 * deleted now is tried again every two seconds for as long as this process lives anyway, without keeping it alive, and after
 * five minutes is left for the next run. (A busy Windows holds the files of an ended browser for a minute or two. Another
 * try costs little: only the files that were held are still there.)
 */
async function removeProfile(folder: string) {
  for (const pause of [0, 100, 400]) {
    if (pause) await wait(pause);
    if (await inLine(folder)) return;
  }
  let tries = 150;
  const again = () => setTimeout(async () => { if (!(await inLine(folder)) && --tries) again(); }, 2000).unref();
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

/** The processes a browser works with, by its own account; none when it does not answer. (`taskkill /T` searches the whole computer: seconds, on a busy one.) */
async function helpersOf(browser: Browser): Promise<number[]> {
  let found: number[] = [];
  await within(1000, (async () => {
    const line = await browser.target().createCDPSession();
    const { processInfo } = await line.send('SystemInfo.getProcessInfo');
    found = processInfo.map((p) => p.id).filter((id) => id > 0 && id !== browser.process()?.pid);
  })());
  return found;
}

/**
 * Ends the browser and removes its profile. Safe to call for one that has crashed. It is not asked to quit: it would first
 * put its profile in order, for up to five seconds, and the profile is deleted next. Its helpers (the graphics process
 * above all) are ended with it: left to notice by themselves, some never do, and hold the profile and the card's memory.
 */
export async function closeBrowser(browser: Browser) {
  const child = browser.process(), running = () => !!child && child.exitCode === null && child.signalCode === null;
  const gone = running() ? new Promise<void>((done) => child!.once('exit', () => done())) : Promise.resolve();
  if (running()) {
    const helpers = await helpersOf(browser);
    for (const pid of [child!.pid!, ...helpers]) try { process.kill(pid, 'SIGKILL'); } catch { /* ended by itself */ }
    await within(1500, gone);
    // A busy Windows can take half a minute to clear an ended process away. Nothing of ours waits for that.
    child!.unref();
    for (const stream of child!.stdio) (stream as { destroy?: () => void } | null)?.destroy?.();
  }
  // Not `browser.close()`: for a browser that has ended it sometimes waits for an answer that never comes.
  await within(500, browser.disconnect());
  const profile = profiles.get(browser);
  if (profile) await removeProfile(profile);
}

/** `gpu: true` draws with the graphics card (compositing, WebGL, encoding); `false` draws on the CPU. `server` is all it can reach. */
export async function launch({ gpu, gl = 'auto', server }: { gpu: boolean; gl?: GlMode; server: string }): Promise<Browser> {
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
      ...offline(Number(new URL(server).port)),
      ...(software
        // No graphics card means no video hardware either: a virtual Mac offers an encoder that stops answering.
        ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-accelerated-video-decode', '--disable-accelerated-video-encode']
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

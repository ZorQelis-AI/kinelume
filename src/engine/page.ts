// Opens browser pages that may only talk to this machine, so that renders cannot depend on the network.
import type { Browser, Page } from 'puppeteer-core';
import type { Finding } from '../shared/types';

export interface PageReports {
  /** Told about blocked requests and script errors. */
  note: (finding: Finding) => void;
  log: (message: string) => void;
}

/**
 * Waits until an expression is true in a page. Asked every 20 ms: the driver's default is to ask at each animation
 * frame, but on the stage those belong to the render clock (stage/prelude.ts), and a page behind another one gets none.
 */
export const until = (page: Page, expression: string, timeout = 60_000) => page.waitForFunction(expression, { timeout, polling: 20 });

export async function openPage(browser: Browser, url: string, { note, log }: PageReports): Promise<Page> {
  const { origin } = new URL(url);
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1920, height: 1080 });
  // The same time zone and the same way to write numbers and dates on every computer: a price must not read 1,00,000 in
  // one office and 100,000 in another. A video that wants others names them: toLocaleString('hi-IN').
  await Promise.all([page.emulateTimezone('UTC'), page.createCDPSession().then((s) => s.send('Emulation.setLocaleOverride', { locale: 'en-US' }))]);
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const target = request.url();
    let allowed = target.startsWith('data:') || target.startsWith('blob:') || target === 'about:blank';
    if (!allowed) {
      try { allowed = new URL(target).origin === origin; } catch { allowed = false; }
    }
    if (allowed) request.continue().catch(() => {});
    else {
      note({ level: 'error', code: 'network', message: `Blocked a network request to ${target.slice(0, 120)}`, fix: 'Put the file in the project folder.' });
      request.abort().catch(() => {});
    }
  });
  // A new window would be a page without any of this. What it asked for was unreachable anyway.
  page.on('popup', (popup) => {
    note({ level: 'error', code: 'network', message: 'Closed a window that the video opened.', fix: 'A video has one page: draw everything in it.' });
    popup?.close().catch(() => {});
  });
  page.on('pageerror', (error) => note({ level: 'error', code: 'script', message: String((error as Error).message ?? error) }));
  page.on('console', (message) => {
    if (message.type() !== 'error' && message.type() !== 'warn') return;
    const text = message.text();
    // The graphics driver's remarks about shaders that did compile help nobody.
    if (/Program Info Log:/.test(text) && !/error/i.test(text)) return;
    // The content policy refuses WebSocket and EventSource connections, which request interception cannot see.
    const refused = text.includes('Content Security Policy') ? /'([^']+)'/.exec(text) : null;
    if (refused) note({ level: 'error', code: 'network', message: `Blocked a network request to ${refused[1]!.slice(0, 120)}`, fix: 'Put the file in the project folder; renders never use the network.' });
    else log(`browser: ${text}`);
  });
  // Not until everything is loaded: footage that is being converted would hold that up. Callers wait for what they need.
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch((error: Error) => {
    if (error.name !== 'TimeoutError') throw error;
    throw new Error("The video's code did not finish loading within a minute. Look for a loop that never ends, or work that belongs in a file made beforehand.");
  });
  return page;
}

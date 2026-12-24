// The tab-tidy example's 6 tests (examples/tab-tidy/test), written for Playwright and real Chrome.
// Run by bench/run.ts: tsx bench/playwright.ts <fresh|shared> <extension folder>
//   fresh:  every test launches its own Chrome, so it starts clean, as on the replica
//   shared: one Chrome for all the tests, reset between them
// Prints the time from the first launch to the last close, in ms.
import { chromium, type Browser, type BrowserContext, type CDPSession, type Worker } from 'playwright';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [mode, ext] = process.argv.slice(2);
if ((mode !== 'fresh' && mode !== 'shared') || !ext) throw new Error('usage: playwright.ts <fresh|shared> <extension folder>');
const executablePath = process.env.CHROME_PATH || undefined;

let port = 9400;
interface Env { ctx: BrowserContext; dir: string; extId: string; cdp: CDPSession; cdpBrowser: Browser }

async function launch(): Promise<Env> {
  const dir = mkdtempSync(join(tmpdir(), 'bench-'));
  const debugPort = port++;
  const ctx = await chromium.launchPersistentContext(dir, {
    channel: executablePath ? undefined : 'chromium',
    executablePath,
    headless: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, `--remote-debugging-port=${debugPort}`],
  });
  // Pages come from memory: no network time counts against Chrome.
  await ctx.route(/^https?:/, (r) => r.fulfill({ contentType: 'text/html', body: '<title>page</title>' }));
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  const extId = new URL(sw.url()).host;
  // Stopping the service worker needs a browser-level CDP session.
  const cdpBrowser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`);
  return { ctx, dir, extId, cdp: await cdpBrowser.newBrowserCDPSession(), cdpBrowser };
}

async function close(env: Env) {
  await env.cdpBrowser.close();
  await env.ctx.close();
  rmSync(env.dir, { recursive: true, force: true });
}

const worker = async (env: Env): Promise<Worker> => env.ctx.serviceWorkers().at(-1) ?? env.ctx.waitForEvent('serviceworker');

/** Between tests in shared mode: empty storage, and only the window Chrome started with. */
async function reset(env: Env) {
  await (await worker(env)).evaluate(async () => {
    await chrome.storage.local.clear();
    await chrome.storage.sync.clear();
    const [, ...opened] = (await chrome.windows.getAll()).sort((a, b) => a.id! - b.id!);
    for (const w of opened) await chrome.windows.remove(w.id!);
  });
}

/** Open a window with these URLs (the last one active) and wait for every tab to load. */
const openWindow = (sw: Worker, urls: string[]) =>
  sw.evaluate(async (urls) => {
    const win = await chrome.windows.create({ url: urls });
    const ids = win!.tabs!.map((t) => t.id!);
    await chrome.tabs.update(ids.at(-1)!, { active: true });
    for (;;) {
      const tabs = await chrome.tabs.query({ windowId: win!.id });
      if (tabs.every((t) => t.status === 'complete')) return win!.id!;
      await new Promise((r) => setTimeout(r, 20));
    }
  }, urls);

const popup = async (env: Env) => {
  const page = await env.ctx.newPage();
  await page.goto(`chrome-extension://${env.extId}/popup.html`);
  return page;
};

const tests: Record<string, (env: Env) => Promise<void>> = {
  'closes duplicates and keeps the active tab': async (env) => {
    const sw = await worker(env);
    const windowId = await openWindow(sw, ['https://news.test/', 'https://mail.test/', 'https://news.test/']);
    assert.equal(await sw.evaluate((id) => (self as any).tidyWindow(id), windowId), 1);
    const tabs = await sw.evaluate((id) => chrome.tabs.query({ windowId: id }), windowId);
    assert.deepEqual(tabs.map((t) => [t.index, t.url, t.active]), [
      [0, 'https://mail.test/', false],
      [1, 'https://news.test/', true],
    ]);
    assert.deepEqual(await sw.evaluate(() => chrome.storage.local.get('closed')), { closed: 1 });
  },
  // Playwright can't click the toolbar button, so this calls what the click would. That
  // makes it slightly faster than a real click.
  'clicking the toolbar button tidies the current window': async (env) => {
    const sw = await worker(env);
    const windowId = await openWindow(sw, ['https://a.test/', 'https://a.test/']);
    await sw.evaluate((id) => (self as any).tidyWindow(id), windowId);
    assert.equal((await sw.evaluate((id) => chrome.tabs.query({ windowId: id }), windowId)).length, 1);
  },
  'auto mode closes a tab once it finishes loading a duplicate URL': async (env) => {
    const sw = await worker(env);
    const windowId = await openWindow(sw, ['https://docs.test/']);
    await sw.evaluate(() => chrome.storage.sync.set({ auto: true }));
    await sw.evaluate((id) => chrome.tabs.create({ windowId: id, url: 'https://docs.test/' }), windowId);
    for (let i = 0; ; i++) {
      const n = (await sw.evaluate((id) => chrome.tabs.query({ windowId: id }), windowId)).length;
      if (n === 1) break;
      assert.ok(i < 250, 'tab never closed');
      await new Promise((r) => setTimeout(r, 20));
    }
    // The worker saves the count after closing the tab: wait for it too.
    for (let i = 0; ; i++) {
      const stored = await sw.evaluate(() => chrome.storage.local.get('closed'));
      if (stored.closed === 1) break;
      assert.ok(i < 250, `closed never reached 1: ${JSON.stringify(stored)}`);
      await new Promise((r) => setTimeout(r, 20));
    }
  },
  'the popup reads stats from the service worker': async (env) => {
    await (await worker(env)).evaluate(() => chrome.storage.local.set({ closed: 7 }));
    const page = await popup(env);
    assert.deepEqual(await page.evaluate(() => (self as any).loadStats()), { closed: 7 });
    await page.close();
  },
  'stats survive the service worker shutting down': async (env) => {
    await (await worker(env)).evaluate(() => chrome.storage.local.set({ closed: 3 }));
    const { targetInfos } = await env.cdp.send('Target.getTargets');
    for (const t of targetInfos.filter((t: any) => t.type === 'service_worker' && t.url.includes(env.extId)))
      await env.cdp.send('Target.closeTarget', { targetId: t.targetId });
    const page = await popup(env);
    assert.deepEqual(await page.evaluate(() => (self as any).loadStats()), { closed: 3 });
    await page.close();
  },
  'auto mode is stored in sync storage': async (env) => {
    const page = await popup(env);
    const changes = await page.evaluate(async () => {
      const changes: unknown[] = [];
      chrome.storage.onChanged.addListener((c, area) => void changes.push([area, c]));
      await (self as any).setAuto(true);
      await (self as any).setAuto(true);
      await new Promise((r) => setTimeout(r, 100)); // give a second onChanged the chance to arrive
      return changes;
    });
    assert.deepEqual(changes, [['sync', { auto: { newValue: true } }]]);
    await page.close();
  },
};

const run = (name: string, env: Env) =>
  tests[name](env).catch((e) => {
    throw new Error(`${mode}: ${name}`, { cause: e });
  });

const start = performance.now();
if (mode === 'shared') {
  const env = await launch();
  for (const name of Object.keys(tests)) {
    await reset(env);
    await run(name, env);
  }
  await close(env);
} else {
  for (const name of Object.keys(tests)) {
    const env = await launch();
    await run(name, env);
    await close(env);
  }
}
console.log(performance.now() - start);
process.exit(0);

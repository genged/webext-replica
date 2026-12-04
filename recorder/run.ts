/**
 * The recorder: runs every case in real Chrome and writes recordings.
 *
 *   npm run record                 # all cases
 *   npm run record -- tabs/move    # cases whose name starts with a prefix
 *   CHROME_PATH=... npm run record # a specific Chrome for Testing binary
 *   HEADLESS=1 npm run record      # headless (focus cases will not match)
 *   JOBS=1 npm run record          # one Chrome instead of several
 *
 * Each case runs RUNS times (default 3) in a row, in one Chrome: repeating it there also
 * shows when a case leaves something behind. A recording is written only when every run
 * normalizes to the same bytes; otherwise the case is reported as unstable.
 *
 * tools/run-recorder.mjs starts this once per shard (SHARD=<index>/<count>), then
 * recorder/finish.ts. Shards run at the same time, so nothing here may be shared between
 * them: each has its own X display, profile, home directory (Downloads) and extension
 * folders. The folders decide the extension IDs, so one shard's managed policy
 * (storage/managed-policy) doesn't reach another's extension.
 */
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { chromium, type Browser, type BrowserContext, type CDPSession, type Worker } from 'playwright';
import { tmpdir } from 'node:os';
import { recordingFile } from '../harness/normalize.js';
import { cases } from '../cases/index.js';
import { DOWNLOAD_FILES } from '../harness/download-files.js';
import { phaseCount, type LifecycleWake } from '../harness/case.js';
import { XInput } from './xinput.js';
import { VERSION_FILE } from '../tools/recordings-lib.js';
import { UNSTABLE, VERSION_OUT, casesInShard } from './shards.js';

const root = new URL('..', import.meta.url).pathname;
const extension = join(root, 'recorder/extension');
const [shard, shards] = (process.env.SHARD ?? '0/1').split('/').map(Number);
const dist = join(extension, 'dist', String(shard));
const recordings = join(root, 'recordings');
const raw = join(root, '.recorder-raw');
const RUNS = Number(process.env.RUNS ?? 3);
const filters = process.argv.slice(2);

rmSync(dist, { recursive: true, force: true });
const EXTENSIONS = { full: 'manifest.json', minimal: 'manifest.minimal.json' } as const;
for (const [name, manifest] of Object.entries(EXTENSIONS)) {
  const out = join(dist, name);
  await build({
    entryPoints: { sw: join(extension, 'src/sw.ts'), page: join(extension, 'src/page.ts'), content: join(extension, 'src/content.ts') },
    bundle: true,
    format: 'esm',
    target: 'chrome120',
    outdir: out,
    logLevel: 'warning',
  });
  cpSync(join(extension, manifest), join(out, 'manifest.json'));
  cpSync(join(extension, 'page.html'), join(out, 'page.html'));
  for (const f of ['options.html', 'panel.html', 'icon.png', 'style.css']) cpSync(join(extension, f), join(out, f));
  if (name === 'full') {
    cpSync(join(extension, '_locales'), join(out, '_locales'), { recursive: true });
    cpSync(join(extension, 'rules'), join(out, 'rules'), { recursive: true });
    cpSync(join(extension, 'managed_schema.json'), join(out, 'managed_schema.json'));
  }
}
const extDirs = Object.keys(EXTENSIONS).map((n) => join(dist, n)).join(',');

let authChallenged = false;
// Every http:// request goes through this proxy and gets an empty page.
const server = createServer((req, res) => {
  // cases/webNavigation/*: a host whose requests fail, for navigation errors.
  if ((req.headers.host ?? req.url ?? '').includes('fail.test')) {
    req.socket.destroy();
    return;
  }
  // cases/webRequest/auth: a host that asks for HTTP authentication until it gets some.
  // Each run's first request is challenged even with credentials: Chrome caches them and
  // sends them up front on later runs, which would skip onAuthRequired.
  if ((req.headers.host ?? '').startsWith('auth.test') && (!authChallenged || !req.headers.authorization)) {
    authChallenged = true;
    res.writeHead(401, { 'www-authenticate': 'Basic realm="replica"', 'content-type': 'text/html', 'cache-control': 'no-store' });
    res.end('<!doctype html>');
    return;
  }
  // cases/downloads/*: files that differ in size, type and outcome (harness/download-files.ts).
  if ((req.headers.host ?? '') === 'files.test') {
    const file = DOWNLOAD_FILES[new URL(req.url!, 'http://files.test').pathname];
    if (file?.redirect) {
      res.writeHead(302, { location: `http://files.test${file.redirect}`, 'cache-control': 'no-store' });
      res.end();
      return;
    }
    if (file) {
      res.writeHead(file.status ?? 200, { 'content-type': file.mime, 'content-length': Buffer.byteLength(file.body), 'cache-control': 'no-store' });
      if (file.stallAfter === undefined) res.end(file.body);
      else res.write(file.body.slice(0, file.stallAfter));
      return;
    }
  }
  // cases/notifications/image-urls: an image on the web (a 1x1 PNG).
  if ((req.headers.host ?? '').startsWith('images.test')) {
    res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' });
    res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  // cases/*/inject-immediately: a page that commits at once and takes a second to finish
  // parsing. (The padding gets Chrome past the bytes it buffers before it commits a page.)
  if ((req.headers.host ?? '').startsWith('slow')) {
    res.write(`<!doctype html><title>slow</title><!--${' '.repeat(2048)}-->`);
    setTimeout(() => res.end('<p>done</p>'), 1000);
    return;
  }
  res.end('<!doctype html>');
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const port = (server.address() as AddressInfo).port;

const debugPort = await new Promise<number>((resolve) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const p = (probe.address() as AddressInfo).port;
    probe.close(() => resolve(p));
  });
});

const executablePath = process.env.CHROME_PATH || undefined;
const binary = executablePath ?? chromium.executablePath();
const versionLine = execFileSync(binary, ['--version']).toString().trim();
const chromeVersion = versionLine.match(/(\d+\.\d+\.\d+\.\d+)/)?.[1] ?? versionLine;
if (shard === 0) console.log(`recorder: ${versionLine}`);
// Recording a few cases with a different Chrome than the rest would mix versions in
// recordings/. Only a full run (the chrome-update workflow) may change the version.
const recorded = existsSync(join(recordings, VERSION_FILE)) ? JSON.parse(readFileSync(join(recordings, VERSION_FILE), 'utf8')).chrome : chromeVersion;
if (filters.length && recorded !== chromeVersion) {
  console.error(
    `recorder: recordings/ is recorded with Chrome ${recorded}, but this Chrome is ${chromeVersion}.\n` +
      `  Install it:  npx @puppeteer/browsers install chrome@${recorded} --path ~/.cache/cft\n` +
      `  then:        CHROME_PATH=<path to that chrome> npm run record -- ${filters.join(' ')}\n` +
      `  (A full run without case filters re-records everything with this Chrome.)`,
  );
  process.exit(1);
}

/**
 * Chrome and the connections to it. A case can ask for a fresh profile (option
 * freshProfile), so these are replaced by launch(). Extension IDs come from their folder
 * paths and survive.
 */
let ctx!: BrowserContext;
let cdpBrowser!: Browser;
/** The CDP connection each extension's current worker handle came from (findWorker). */
const workerConnections = new Map<string, Browser>();
let cdp!: CDPSession;

/**
 * With several shards, each Chrome's own home directory, for its Downloads folder. Queries
 * match a download's whole path (downloads/query-terms), so its name is only digits: words
 * or random letters in it would match the cases' terms.
 */
let home: string | undefined;
if (shards > 1) {
  for (let n = process.pid; !home; n++) {
    try {
      mkdirSync(`/tmp/${n}`);
      home = `/tmp/${n}`;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
  }
  mkdirSync(join(home, 'Downloads'));
  process.on('exit', () => rmSync(home!, { recursive: true, force: true, maxRetries: 3 }));
}

async function launch(dir: string) {
  ctx = await chromium.launchPersistentContext(dir, {
    channel: executablePath ? undefined : 'chromium',
    executablePath,
    // Headed, under Xvfb on Linux (see tools/run-recorder.mjs): headless Chrome's window focus
    // model differs from a desktop's, and everything else records identically.
    headless: process.env.HEADLESS === '1',
    env: home ? ({ ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, '.config') } as Record<string, string>) : undefined,
    proxy: { server: `http://127.0.0.1:${port}` },
    args: [`--disable-extensions-except=${extDirs}`, `--load-extension=${extDirs}`, `--remote-debugging-port=${debugPort}`],
  });
  while (ctx.serviceWorkers().length < Object.keys(EXTENSIONS).length) await ctx.waitForEvent('serviceworker');
  // A browser-level CDP connection: it can stop a service worker (Target.closeTarget) and
  // sees the new worker instance when an event wakes it, which the launch handle does not.
  cdpBrowser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`);
  cdp = await cdpBrowser.newBrowserCDPSession();
}

async function shutdown() {
  await cdpBrowser.close().catch(() => {});
  await ctx.close();
}

const freshDir = () => mkdtempSync(join(tmpdir(), 'webext-replica-profile-'));
await launch(freshDir());
const swTargets = async (origin: string) =>
  (await cdp.send('Target.getTargets')).targetInfos.filter((t) => t.type === 'service_worker' && t.url.startsWith(origin));

/** extension name -> its chrome-extension:// origin */
const origins = new Map<string, string>();
/** case name -> extension name */
const owner = new Map<string, string>();
for (const w of ctx.serviceWorkers()) {
  const extensionName: string = await w.evaluate(() => (self as any).__extension);
  // (URL.origin is "null" for chrome-extension: URLs in Node.)
  origins.set(extensionName, `chrome-extension://${new URL(w.url()).host}`);
  for (const n of await w.evaluate(() => (self as any).__caseNames() as string[])) owner.set(n, extensionName);
}

/** The onInstalled details each extension's first worker got (handed to later instances). */
const installDetails = new Map<string, unknown>();
for (const w of ctx.serviceWorkers()) {
  installDetails.set(await w.evaluate(() => (self as any).__extension), await w.evaluate(() => (self as any).__installedDetails()));
}

/** Each extension's current service worker handle: the launch handle until a restart. */
const current = new Map<string, Worker>();
const adoptWorkers = () => {
  for (const w of ctx.serviceWorkers()) {
    const match = [...origins].find(([, o]) => w.url().startsWith(o));
    if (match) current.set(match[0], w);
  }
};
adoptWorkers();

/** Quit Chrome and start it again, on the same profile or a new one. */
async function relaunch(dir: string) {
  await shutdown();
  await launch(dir);
  current.clear();
  adoptWorkers();
}

async function workerOf(extensionName: string): Promise<Worker> {
  const w = current.get(extensionName)!;
  // A case can disable and re-enable the other extension (cases/management/others), which
  // replaces its worker: find the live instance again.
  if (await w.evaluate(() => (self as any).__instanceId as string).then(() => true, () => false)) return w;
  return findWorker(extensionName, null);
}

/**
 * Look up the extension's service worker through a fresh connection (Playwright keeps stale
 * handles for stopped instances), skipping the instance `staleId`. Wakes it with a tab if
 * no instance is running.
 */
async function findWorker(extensionName: string, staleId: string | null): Promise<Worker> {
  const origin = origins.get(extensionName)!;
  for (let i = 0; i < 100; i++) {
    const fresh = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`);
    for (const w of fresh.contexts()[0]?.serviceWorkers() ?? []) {
      if (!w.url().startsWith(origin)) continue;
      // A live instance has run harness/worker-script.ts, which sets its __instanceId.
      const id = await w.evaluate(() => (self as any).__instanceId as string | undefined).catch(() => undefined);
      if (typeof id === 'string' && id !== staleId) {
        await new Promise((r) => setTimeout(r, 200));
        current.set(extensionName, w);
        // Keep this connection for the worker's handle; drop the one the old handle came from.
        const previous = workerConnections.get(extensionName);
        workerConnections.set(extensionName, fresh);
        if (previous && ![...workerConnections.values()].includes(previous)) await previous.close();
        return w;
      }
    }
    await fresh.close(); // disconnects; the browser keeps running
    if (i === 20 && staleId === null) await (await ctx.newPage()).close(); // not running: wake it (tabs.onCreated)
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`${extensionName}: no new service worker instance`);
}

/** Stop the extension's service worker, then wake it with an event and return the new instance. */
async function restartWorker(extensionName: string, wake: LifecycleWake): Promise<Worker> {
  const origin = origins.get(extensionName)!;
  const instanceId = await current.get(extensionName)!.evaluate(() => (self as any).__instanceId as string);
  if (wake === 'disableEnable') {
    const page = await ctx.newPage();
    await page.goto('chrome://extensions');
    const id = new URL(origin).host;
    await page.evaluate((extId) => (chrome as any).management.setEnabled(extId, false), id);
    await new Promise((r) => setTimeout(r, 500));
    await page.evaluate((extId) => (chrome as any).management.setEnabled(extId, true), id);
    await new Promise((r) => setTimeout(r, 1000));
    await page.close();
  } else {
    for (const t of await swTargets(origin)) await cdp.send('Target.closeTarget', { targetId: t.targetId });
    for (let i = 0; i < 40 && (await swTargets(origin)).length; i++) await new Promise((r) => setTimeout(r, 25));
    const page = await ctx.newPage(); // wake: tabs.onCreated reaches the worker's top-level listener
    await new Promise((r) => setTimeout(r, 300));
    await page.close();
  }
  // Make sure it really is a new instance.
  return findWorker(extensionName, instanceId);
}

// Playwright intercepts downloads (into its artifacts directory, renamed to a GUID) whenever
// it connects. Give Chrome its own behavior back before each case (cases/downloads/*;
// 'allow' would also ignore the extension's filename).
const ownDownloads = () => cdp.send('Browser.setDownloadBehavior', { behavior: 'default' });

/** Flip an extension's "Allow User Scripts" toggle, as the user does on chrome://extensions. */
async function setUserScripts(extensionName: string, allowed: boolean) {
  const page = await ctx.newPage();
  await page.goto('chrome://extensions');
  const id = new URL(origins.get(extensionName)!).host;
  await page.evaluate(([extensionId, userScriptsAccess]) => (chrome as any).developerPrivate.updateExtensionConfiguration({ extensionId, userScriptsAccess }), [id, allowed] as const);
  await page.close();
  await new Promise((r) => setTimeout(r, 300));
}

/**
 * World.host: what a person does in Chrome's own UI, done from Chrome's pages, whose
 * private APIs (developerPrivate, bookmarkManagerPrivate) back those buttons.
 */
let xinput: XInput | undefined;
/** The focused Chrome window's bounds on screen, as the case's extension sees them. */
async function focusedWindow(extensionName: string) {
  const worker = await workerOf(extensionName);
  return worker.evaluate(() => chrome.windows.getLastFocused().then((w) => ({ left: w.left!, top: w.top!, width: w.width!, height: w.height! })));
}

async function hostAction(extensionName: string, action: { op: string; [k: string]: unknown }) {
  const id = new URL(origins.get(extensionName)!).host;
  if (action.op === 'type') {
    xinput ??= await XInput.open();
    const w = await focusedWindow(extensionName);
    await xinput.move(w.left + w.width / 2, w.top + w.height / 2);
    for (const ch of action.text as string) {
      await xinput.press(ch === ' ' ? 'space' : ch);
      await new Promise((r) => setTimeout(r, 60));
    }
    await new Promise((r) => setTimeout(r, 500));
    return null;
  }
  if (action.op === 'keys') {
    xinput ??= await XInput.open();
    // No window manager under Xvfb: the keyboard goes to the window under the pointer.
    const w = await focusedWindow(extensionName);
    await xinput.move(w.left + w.width / 2, w.top + w.height / 2);
    await xinput.press(action.keys as string);
    await new Promise((r) => setTimeout(r, 500));
    return null;
  }
  if (action.op === 'clickNotification') {
    xinput ??= await XInput.open();
    // Without a notification service, Chrome draws each notification as its own popup: an
    // override-redirect window in the bottom-right corner of the screen. Take the lowest one.
    const popups = (await xinput.windows()).filter((w) => w.overrideRedirect && w.x + w.width > xinput!.width / 2 && w.y > xinput!.height / 2);
    const popup = popups.sort((a, b) => b.y - a.y)[0];
    if (!popup) throw new Error('clickNotification: no notification popup on screen');
    if (process.env.SHOT_DIR) {
      // Writing a case: capture the popup to see where its controls are (recorder/xinput.ts).
      await xinput.move(popup.x + popup.width / 2, popup.y + 30);
      await new Promise((r) => setTimeout(r, 800));
      writeFileSync(join(process.env.SHOT_DIR, 'notification.png'), await xinput.screenshot(popup.x, popup.y, popup.width, popup.height));
    }
    const at = action.at as 'body' | { button: number };
    // The body is above the action buttons; the buttons sit left to right in the bottom row,
    // about 90 px apart (Chrome 157's notification view; cases/notifications/click checks each).
    const [x, y] = at === 'body' ? [popup.x + popup.width / 2, popup.y + 40] : [popup.x + 40 + at.button * 90, popup.y + popup.height - 18];
    await xinput.click(x, y);
    await new Promise((r) => setTimeout(r, 500));
    return null;
  }
  if (action.op === 'notificationSettings') {
    // The gear opens inline settings in the popup (Chrome 157): "Block all notifications from
    // this app" / "Don't block" radios and a Done button (cases/notifications/settings).
    xinput ??= await XInput.open();
    const popupNow = async () => (await xinput!.windows()).filter((w) => w.overrideRedirect && w.y > xinput!.height / 2).sort((a, b) => b.y - a.y)[0];
    let p = await popupNow();
    if (!p) throw new Error('notificationSettings: no notification popup on screen');
    await xinput.move(p.x + p.width / 2, p.y + 30);
    await new Promise((r) => setTimeout(r, 400));
    await xinput.click(p.x + p.width - 32, p.y + 12);
    await new Promise((r) => setTimeout(r, 600));
    p = await popupNow();
    for (const choice of action.choices as string[]) {
      await xinput.click(p.x + 30, p.y + (choice === 'block' ? 64 : 113));
      await new Promise((r) => setTimeout(r, 600));
    }
    if (process.env.SHOT_DIR) writeFileSync(join(process.env.SHOT_DIR, 'settings-chosen.png'), await xinput.screenshot(p.x, p.y, p.width, p.height));
    await xinput.click(p.x + p.width - 40, p.y + p.height - 27); // Done
    await new Promise((r) => setTimeout(r, 600));
    return null;
  }
  if (action.op === 'contextMenu') {
    xinput ??= await XInput.open();
    const w = await focusedWindow(extensionName);
    // With `link`, the page is covered by a link to that URL for the click (a "link" context).
    const cover = async (url: string | null) => {
      const worker = await workerOf(extensionName);
      // (As source text: tsx's helpers don't exist in the worker or the page.)
      await worker.evaluate(`(async () => {
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          args: [${JSON.stringify(url)}],
          func: function (u) {
            document.getElementById('replica-link')?.remove();
            if (!u) return;
            const a = document.createElement('a');
            a.id = 'replica-link';
            a.href = u;
            a.textContent = 'link';
            a.style.cssText = 'position:fixed;inset:0;display:block';
            document.body.append(a);
          },
        });
      })()`);
    };
    if (action.link !== undefined) await cover(action.link as string);
    // The middle of the page area (below the toolbar): a right-click there is a "page" context.
    await xinput.click(w.left + w.width / 2, w.top + w.height * 0.6, 3);
    await new Promise((r) => setTimeout(r, 500));
    if (process.env.SHOT_DIR) {
      // Writing a case: capture the open menu to see what it shows.
      writeFileSync(join(process.env.SHOT_DIR, `menu-${Date.now()}.png`), await xinput.screenshot(0, 0, xinput.width, xinput.height));
    }
    for (const k of action.keys as string[]) {
      await xinput.press(k);
      await new Promise((r) => setTimeout(r, 150));
    }
    await new Promise((r) => setTimeout(r, 500));
    if (action.link !== undefined) await cover(null);
    return null;
  }
  if (action.op === 'setPolicy') {
    // An administrator's policy for the extension (chrome.storage.managed). Chrome for
    // Testing reads this directory; chrome://policy's "Reload policies" applies it now.
    const dir = '/etc/opt/chrome_for_testing/policies/managed';
    const file = join(dir, `webext-replica-${shard}.json`);
    if (action.values === null) rmSync(file, { force: true });
    else {
      mkdirSync(dir, { recursive: true });
      writeFileSync(file, JSON.stringify({ '3rdparty': { extensions: { [id]: action.values } } }));
    }
    const page = await ctx.newPage();
    await page.goto('chrome://policy');
    await page.click('#reload-policies');
    await new Promise((r) => setTimeout(r, 1000));
    await page.close();
    return null;
  }
  if (action.op === 'pageScript') {
    // The page's own script (its main world), run through the extension.
    const worker = await workerOf(extensionName);
    // (The page function is built from source in the worker: tsx's helpers don't exist there.)
    const body = `if (a === 'pushState') history.pushState({}, '', u);
      else if (a === 'replaceState') history.replaceState({}, '', u);
      else if (a === 'hash') location.hash = u;
      else if (a === 'open') window.open(u, '_blank');`;
    await worker.evaluate(
      ([tabId, act, url, src]) => chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', args: [act, url], func: new Function('a', 'u', src) as (a: string, u: string) => void }),
      [action.tabId as number, action.action as string, action.url as string, body] as const,
    );
    await new Promise((r) => setTimeout(r, 500));
    return null;
  }
  if (action.op === 'externalMessage' || action.op === 'externalConnect') {
    // The recorder's other extension is the other party.
    const other = await workerOf(extensionName === 'full' ? 'minimal' : 'full');
    if (action.op === 'externalMessage') {
      return other.evaluate(
        ([target, message]) => chrome.runtime.sendMessage(target, message).then((response) => ({ response: response ?? null }), (e: Error) => ({ error: e.message })),
        [id, action.message] as const,
      );
    }
    return other.evaluate(
      ([target, name, messages]) =>
        new Promise((resolve) => {
          const log: unknown[] = [];
          const port = chrome.runtime.connect(target, { name });
          port.onMessage.addListener((m) => log.push({ message: m }));
          port.onDisconnect.addListener(() => log.push({ disconnected: chrome.runtime.lastError?.message ?? null }));
          for (const m of messages) port.postMessage(m);
          setTimeout(() => {
            port.disconnect();
            resolve(log);
          }, 500);
        }),
      [id, action.name as string, action.messages as unknown[]] as const,
    );
  }
  const page = await ctx.newPage();
  try {
    if (action.op === 'gesture') {
      // A real click on the extension's own page: the page makes the call with user activation.
      await page.goto(`${origins.get(extensionName)}/page.html`);
      await page.evaluate((c) => ((window as any).__gestureCall = c), { call: action.call as string, args: action.args as unknown[] });
      await page.click('#gesture');
      await page.waitForFunction(() => (window as any).__gestureResult !== null);
      return await page.evaluate(() => (window as any).__gestureResult);
    } else if (action.op === 'sortBookmarks') {
      await page.goto('chrome://bookmarks');
      await page.evaluate((folderId) => (chrome as any).bookmarkManagerPrivate.sortChildren(folderId), action.folderId as string);
    } else {
      await page.goto('chrome://extensions');
      if (action.op === 'siteAccess') await page.evaluate(([extensionId, hostAccess]) => (chrome as any).developerPrivate.updateExtensionConfiguration({ extensionId, hostAccess }), [id, action.access as string] as const);
      else if (action.op === 'grantHost') await page.evaluate(([extensionId, host]) => (chrome as any).developerPrivate.addHostPermission(extensionId, host), [id, action.origin as string] as const);
      else if (action.op === 'pinAction') await page.evaluate(([extensionId, pinned]) => (chrome as any).developerPrivate.updateExtensionConfiguration({ extensionId, pinnedToToolbar: pinned }), [id, action.pinned as boolean] as const);
      else throw new Error(`unknown host action ${action.op}`);
    }
  } finally {
    await page.close();
  }
  return null;
}

/** Run `work` while answering the case's World.host requests from `worker`. */
async function servingHost<T>(extensionName: string, worker: Worker, work: Promise<T>): Promise<T> {
  let done = false;
  const serve = (async () => {
    while (!done) {
      const asks: Array<{ id: number; action: { op: string } }> = await worker.evaluate(() => (self as any).__hostTake()).catch(() => []);
      for (const a of asks) {
        const result = await hostAction(extensionName, a.action);
        await worker.evaluate(([id, r]) => (self as any).__hostDone(id, r), [a.id, result] as const);
      }
      await new Promise((r) => setTimeout(r, 50));
    }
  })();
  try {
    return await work;
  } finally {
    done = true;
    await serve;
  }
}

const names = [...owner.keys()].sort();
const selected = casesInShard(names, filters, shard, shards);
mkdirSync(recordings, { recursive: true });
mkdirSync(raw, { recursive: true });

let unstable = 0;
for (const name of selected) {
  const outputs: string[] = [];
  for (let i = 0; i < RUNS; i++) {
    const def = cases.find((c) => c.name === name)!;
    const ext = owner.get(name)!;
    const phases = phaseCount(def);
    let windows: number[] = [];
    const trace: unknown[] = [];
    authChallenged = false;
    // A case that changes what the extension can't change back gets a new profile per run.
    if (def.options.freshProfile) await relaunch(freshDir());
    if (def.options.userScripts) await setUserScripts(ext, true);
    let worker = await workerOf(ext);
    await worker.evaluate((d) => (self as any).__rememberInstall(d), installDetails.get(ext));
    await ownDownloads();
    for (let phase = 0; phase < phases; phase++) {
      if (phase > 0) {
        worker = await restartWorker(ext, def.options.lifecycle!.wake);
        await ownDownloads();
        trace.push({ note: 'service worker stopped and woken', value: def.options.lifecycle!.wake });
      }
      const r = await servingHost(ext, worker, worker.evaluate(([n, p, last, open]) => (self as any).__runCase(n, p, last, open), [name, phase, phase === phases - 1, windows] as const));
      trace.push(...r.trace);
      windows = r.windows;
    }
    if (def.options.userScripts) await setUserScripts(ext, false);
    const out = recordingFile(name, chromeVersion, trace as any, def.options);
    outputs.push(out);
    const rawFile = join(raw, `${name}.run${i}.json`);
    mkdirSync(dirname(rawFile), { recursive: true });
    writeFileSync(rawFile, JSON.stringify(trace, null, 2));
  }
  if (cases.find((c) => c.name === name)!.options.freshProfile) await relaunch(freshDir()); // leave a clean profile for the next case
  const stable = outputs.every((o) => o === outputs[0]);
  const file = join(recordings, `${name}.json`);
  if (stable) {
    mkdirSync(dirname(file), { recursive: true });
    const changed = !existsSync(file) || readFileSync(file, 'utf8') !== outputs[0];
    writeFileSync(file, outputs[0]);
    console.log(`  ${changed ? 'changed ' : 'same    '} ${name}`);
  } else {
    unstable++;
    console.log(`  UNSTABLE ${name} (runs disagree; see .recorder-raw/${name}.run*.json)`);
    // Show where the runs part, so a disagreement on a CI machine can be read from its log.
    const other = outputs.findIndex((o) => o !== outputs[0]);
    const [x, y] = [outputs[0].split('\n'), outputs[other].split('\n')];
    let at = 0;
    while (at < x.length && x[at] === y[at]) at++;
    for (let k = Math.max(0, at - 3); k < Math.min(Math.max(x.length, y.length), at + 6); k++) {
      if (x[k] === y[k]) console.log(`      ${x[k]}`);
      else console.log(`    0:${x[k] ?? ''}\n    ${other}:${y[k] ?? ''}`);
    }
    for (let i = 0; i < RUNS; i++) writeFileSync(join(raw, `${name}.norm${i}.json`), outputs[i]);
  }
}

xinput?.close();
await shutdown();
server.close();

writeFileSync(join(raw, VERSION_OUT), chromeVersion);
if (unstable) process.exitCode = UNSTABLE;

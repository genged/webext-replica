/** Runs a case against the fake. Shared by the match gate and the test suite. */
import { readFileSync } from 'node:fs';
import { Browser } from '../src/fake/browser.js';
import { buildChrome } from '../src/fake/chrome.js';
import { WORKER, pageContext } from '../src/fake/context.js';
import { installResponder } from './responder.js';
import { advanceClock } from '../src/fake/alarms.js';
import { phaseCount, runCase, type CaseDef, type HostAction, type TraceEntry, type World } from './case.js';
import { workerTopLevel, type WorkerInstance } from './worker-script.js';
import { installContentScript } from './content-script.js';
import { downloadFixtures } from './download-files.js';
import { recordingFile } from './normalize.js';
import { disableExtension, enableExtension, publishUpdate, restartBrowser } from '../src/fake/worker.js';
import { allowSite, setSiteAccess } from '../src/fake/permissions.js';
import { managedSchema, setManagedPolicy } from '../src/fake/storage.js';
import { clickNotification, pinAction, pressShortcut, setNotificationsBlocked, userActivate } from '../src/fake/ui.js';
import { contextMenuKeys, type MenuTarget as FakeMenuTarget } from '../src/fake/menus.js';
import { OTHER_EXTENSION_ID, connectExternal, sendExternalMessage } from '../src/fake/external.js';
import { fragment, historyState, openFromPage } from '../src/fake/pagescript.js';

const root = new URL('..', import.meta.url).pathname;
export const extensionManifests = {
  full: JSON.parse(readFileSync(`${root}recorder/extension/manifest.json`, 'utf8')),
  minimal: JSON.parse(readFileSync(`${root}recorder/extension/manifest.minimal.json`, 'utf8')),
  packed: JSON.parse(readFileSync(`${root}recorder/extension/manifest.packed.json`, 'utf8')),
};

export async function runInFake(def: CaseDef, chromeVersion: string): Promise<string> {
  const b = new Browser({ manifest: extensionManifests[def.options.extension ?? 'full'], allowUnverified: '*', downloads: downloadFixtures(), extensionRoot: `${root}recorder/extension`, failingHosts: { 'fail.test': 'net::ERR_EMPTY_RESPONSE' }, authHosts: { 'auth.test': { realm: 'replica' } }, userScriptsEnabled: !!def.options.userScripts, extensions: [{ id: OTHER_EXTENSION_ID, manifest: extensionManifests[def.options.extension === 'minimal' ? 'full' : 'minimal'] }] });
  const { chrome, parts } = buildChrome(b);
  // The recorder's browser starts with Playwright's window holding one about:blank tab.
  const w = parts.strip.newWindow({ focused: true });
  const t = parts.strip.newTab(w, 0, { url: 'about:blank', title: 'about:blank', highlighted: true });
  w.activeTabId = t.id;
  b.lastFocusedWindowId = w.id;
  // The recorder extension's service worker: its top-level code (harness/worker-script.ts),
  // plus the onInstalled capture. Started before the case, like the real one.
  // Each instance captures its own onInstalled (an update's reaches a later one); a wake
  // forgets what the earlier instance got, as the recorder's worker does (sw.ts).
  let instance: WorkerInstance | undefined;
  let installedDetails: unknown = null;
  b.worker.register(() => {
    instance = workerTopLevel(chrome);
    chrome.runtime.onInstalled.addListener((d) => {
      installedDetails = d;
    });
  });
  await b.worker.start();
  await b.settle();
  // The recorder extension's manifest content script (http://cs.test/*).
  b.content.register('content.js', () => installContentScript(chrome));
  // The recorder extension's page.html, when it is opened as an offscreen document.
  b.pageLoaders.set('page.html', () => installResponder(chrome));
  const world: World = {
    name: 'replica',
    worker: () => instance!,
    settle: () => b.settle(),
    url: (host, path = '/') => `http://${host}${path}`,
    now: () => b.now,
    async wait(ms) {
      advanceClock(b, parts.alarms, ms);
      await b.settle();
    },
    async installed() {
      return installedDetails;
    },
    // The same actions through the replica's controls (HostAction).
    async host(action) {
      if (action.op === 'siteAccess') setSiteAccess(b, action.access);
      else if (action.op === 'grantHost') allowSite(b, action.origin);
      else if (action.op === 'pinAction') pinAction(b, parts.ui, action.pinned);
      else if (action.op === 'sortBookmarks') b.sortBookmarks!(action.folderId);
      else if (action.op === 'notificationSettings') {
        // Choices take effect on Done: the last one wins.
        const last = action.choices[action.choices.length - 1];
        if (last) setNotificationsBlocked(b, parts.ui, last === 'block');
        await b.settle();
      } else if (action.op === 'clickNotification') {
        // The notification on screen: the most recently shown one still open.
        const id = [...parts.ui.notifications.keys()].pop();
        if (id !== undefined) clickNotification(b, id, action.at === 'body' ? undefined : action.at.button);
        await b.settle();
      } else if (action.op === 'contextMenu') {
        contextMenuKeys(b, parts.menus, parts.strip, action.keys, menuTarget(action));
        await b.settle();
      } else if (action.op === 'keys') {
        // Ctrl+L focuses the address bar; keys then go to it (omnibox/input).
        if (action.keys.toLowerCase() === 'control+l') b.omnibox!.focus();
        else if (b.omnibox!.focused) b.omnibox!.key(action.keys);
        else if (pressShortcut(b, parts.ui, parts.strip, action.keys) === undefined) userActivate(b, parts.strip);
        await b.settle();
      } else if (action.op === 'type') {
        if (b.omnibox!.focused) b.omnibox!.type(action.text);
        await b.settle();
      } else if (action.op === 'publishUpdate') {
        // The recorder publishes the packed extension's manifest with the new version.
        publishUpdate(b, { ...extensionManifests.packed, version: action.version });
      } else if (action.op === 'setPolicy') {
        setManagedPolicy(b, parts.storage, action.values, managedSchema(b));
        await b.settle();
      } else if (action.op === 'pageScript') {
        const t = b.tabs.get(action.tabId)!;
        if (action.action === 'pushState' || action.action === 'replaceState') historyState(b, t, action.url, action.action === 'replaceState');
        else if (action.action === 'hash') fragment(b, t, action.url);
        else await openFromPage(b, t, action.url);
        await b.settle();
      } else if (action.op === 'externalMessage') {
        const r = await sendExternalMessage(b, action.message).then((response) => ({ response: response ?? null }), (e: Error) => ({ error: e.message }));
        await b.settle();
        return r;
      } else if (action.op === 'externalConnect') {
        // As the recorder's other extension does: post, collect what comes back, disconnect.
        const log: unknown[] = [];
        const port = connectExternal(b, action.name);
        port.onMessage.addListener((m: unknown) => void log.push({ message: m }));
        port.onDisconnect.addListener(() => void log.push({ disconnected: b.lastError?.message ?? null }));
        for (const m of action.messages) port.postMessage(m);
        await b.settle();
        if (port.connected) port.disconnect();
        await b.settle();
        return log;
      } else if (action.op === 'gesture') {
        // The extension's page makes the call inside a user gesture.
        const path = action.call.split('.');
        const result = await b.contexts.withGesture(() =>
          b.runIn(pageContext('gesture'), async () => {
            const owner = path.slice(0, -1).reduce((o: any, k) => o?.[k], chrome);
            return (owner[path[path.length - 1]] as (...a: unknown[]) => Promise<unknown>).apply(owner, action.args);
          }),
        ).then(
          (r) => ({ result: r ?? null }),
          (e: Error) => ({ error: e.message }),
        );
        await b.settle();
        return result;
      }
      await b.settle();
      return null;
    },
    async openPage() {
      const win = (await chrome.windows.create({ url: chrome.runtime.getURL('page.html') }))!;
      const id = win.tabs![0].id!;
      await b.settle();
      b.pageTabs.set(pageContext('page'), { tabId: id, documentId: crypto.randomUUID().replace(/-/g, '').toUpperCase() });
      b.runIn(pageContext('page'), () => installResponder(chrome));
      return chrome.tabs.get(id);
    },
  };
  // The recorder extension runs cases in its service worker.
  const trace: TraceEntry[] = [];
  for (let phase = 0; phase < phaseCount(def); phase++) {
    if (phase > 0) installedDetails = null;
    if (phase > 0 && def.options.lifecycle!.wake === 'disableEnable') {
      disableExtension(b, parts.storage.areas.session);
      await enableExtension(b);
      trace.push({ note: 'service worker stopped and woken', value: def.options.lifecycle!.wake });
    } else if (phase > 0 && def.options.lifecycle!.wake === 'reload') {
      // As the recorder does: the worker calls runtime.reload() after the phase.
      await b.runIn(WORKER, () => chrome.runtime.reload());
      await b.settle();
      trace.push({ note: 'service worker stopped and woken', value: def.options.lifecycle!.wake });
    } else if (phase > 0 && def.options.lifecycle!.wake === 'restart') {
      // Playwright's new browser opens one window with about:blank.
      await restartBrowser(b, parts, 'about:blank', 'about:blank');
      trace.push({ note: 'service worker stopped and woken', value: def.options.lifecycle!.wake });
    } else if (phase > 0) {
      // As the recorder does: stop the worker, then wake it with a new tab.
      b.worker.stop();
      const tab = await b.runIn('browser', () => chrome.tabs.create({ url: 'about:blank' }));
      await b.settle();
      await b.runIn('browser', () => chrome.tabs.remove(tab.id!));
      await b.settle();
      trace.push({ note: 'service worker stopped and woken', value: def.options.lifecycle!.wake });
    }
    const run = await b.runIn(WORKER, () => runCase(def, chrome, world, phase));
    trace.push(...run.trace);
  }
  return recordingFile(def.name, chromeVersion, trace, def.options);
}

/**
 * What a 'contextMenu' host action right-clicks, as the replica's MenuTarget. A frame the
 * recorder adds to the page gets frameId 1: the replica has no subframes, and the cases
 * record a subframe's ID only as nonzero (cases/contextMenus/targets.ts).
 */
function menuTarget(action: Extract<HostAction, { op: 'contextMenu' }>): FakeMenuTarget {
  const on = action.on;
  if (on === undefined) return action.link !== undefined ? { linkUrl: action.link } : {};
  if (on.kind === 'action' || on.kind === 'tab') return { on: on.kind };
  if (on.kind === 'editable') return { editable: true };
  if (on.kind === 'selection') return { selectionText: on.text };
  if (on.kind === 'frame') return { frame: { frameId: 1, url: on.src } };
  return { mediaType: on.kind, srcUrl: on.src };
}

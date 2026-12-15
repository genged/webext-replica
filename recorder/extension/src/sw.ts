/// <reference types="chrome" />
/**
 * The recorder extension's service worker: executes cases against the real `chrome`.
 * The recorder drives it over CDP with `self.__runCase(name)`.
 */
import { cases } from '../../../cases/index.js';
import { runCase, type HostAction, type World } from '../../../harness/case.js';
import { workerTopLevel } from '../../../harness/worker-script.js';

// Top-level code first, as in a real extension: these listeners wake the worker.
const instance = workerTopLevel(chrome);
(self as any).__instanceId = crypto.randomUUID();

let lastActivity = Date.now();
const touch = () => { lastActivity = Date.now(); };
for (const ns of [chrome.tabs, chrome.windows, chrome.runtime] as any[]) {
  // (Not the external events: a listener there would make every external message "received";
  // cases/runtime/external measures what happens when nobody listens.)
  for (const k of Object.keys(ns)) if (k.startsWith('on') && !/External$/.test(k) && ns[k]?.addListener) ns[k].addListener(touch);
}
chrome.storage?.onChanged.addListener(touch);

// Captured at install, before any case runs (cases/runtime/on-installed).
let installed: unknown = null;
// What the first instance captured, handed to a later instance by the recorder at a case's
// start (an earlier case may have restarted the extension). Not set between a case's phases,
// so a worker woken mid-case still reports its own (cases/runtime/disable-enable).
let installedAtStart: unknown = null;
(self as any).__installedDetails = async () => {
  await installedReady;
  return installed ?? installedAtStart;
};
(self as any).__rememberInstall = (details: unknown) => {
  installedAtStart = details;
};
const installedReady = new Promise<void>((resolve) => {
  chrome.runtime.onInstalled.addListener((details) => {
    installed = details;
    resolve();
  });
  setTimeout(resolve, 5000);
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// World.host: the recorder (Node) polls this queue during a case, does the action in
// Chrome's own pages, and answers through __hostDone.
const hostQueue: Array<{ id: number; action: HostAction }> = [];
const hostWaiting = new Map<number, (r: unknown) => void>();
let hostNext = 1;
(self as any).__hostTake = () => hostQueue.splice(0);
(self as any).__hostDone = (id: number, result: unknown) => {
  hostWaiting.get(id)?.(result);
  hostWaiting.delete(id);
};

const world: World = {
  name: 'chrome',
  host(action) {
    const id = hostNext++;
    hostQueue.push({ id, action });
    return new Promise((resolve) => hostWaiting.set(id, resolve));
  },
  async settle() {
    await sleep(25);
    const deadline = Date.now() + 3000;
    while (Date.now() - lastActivity < 75 && Date.now() < deadline) await sleep(15);
  },
  url: (host, path = '/') => `http://${host}${path}`,
  now: () => Date.now(),
  activity: touch,
  wait: async (ms) => {
    await sleep(ms);
  },
  worker: () => instance,
  async installed() {
    await installedReady;
    return installed ?? installedAtStart;
  },
  async openPage() {
    const w = (await chrome.windows.create({ url: chrome.runtime.getURL('page.html') }))!;
    const id = w.tabs![0].id!;
    for (let i = 0; i < 200; i++) {
      const tab = await chrome.tabs.get(id);
      if (tab.status === 'complete') break;
      await world.settle();
    }
    // Give the page's module script time to register its listener.
    await new Promise((r) => setTimeout(r, 100));
    return chrome.tabs.get(id);
  },
};

async function reset() {
  if (!chrome.storage) return;
  // storage.sync has a write-rate quota (MAX_WRITE_OPERATIONS_PER_MINUTE), so skip clearing empty areas.
  for (const area of [chrome.storage.local, chrome.storage.sync, chrome.storage.session]) {
    if (Object.keys(await area.get(null)).length) await area.clear();
  }
}

const EXTENSION = /\((minimal|packed)\)/.exec(chrome.runtime.getManifest().name)?.[1] ?? 'full';
(self as any).__extension = EXTENSION;
(self as any).__caseNames = () => cases.filter((c) => (c.options.extension ?? 'full') === EXTENSION).map((c) => c.name);
/**
 * Run one phase of a case. Phase 0 resets storage first; the last phase closes the
 * windows every phase opened (passed back in by the recorder) and resets again.
 */
(self as any).__runCase = async (name: string, phase = 0, last = true, openWindows: number[] = []) => {
  const def = cases.find((c) => c.name === name);
  if (!def) throw new Error(`unknown case ${name}`);
  if (phase === 0) await reset();
  await world.settle();
  const run = await runCase(def, chrome, world, phase);
  const windows = [...openWindows, ...run.windows];
  if (last) {
    for (const id of windows) await chrome.windows.remove(id).catch(() => {});
    await reset();
    await world.settle();
  }
  return { trace: run.trace, windows };
};

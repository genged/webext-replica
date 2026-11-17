/** Runs a case against the fake. Shared by the match gate and the test suite. */
import { readFileSync } from 'node:fs';
import { Browser } from '../src/fake/browser.js';
import { buildChrome } from '../src/fake/chrome.js';
import { WORKER, pageContext } from '../src/fake/context.js';
import { installResponder } from './responder.js';
import { advanceClock } from '../src/fake/alarms.js';
import { runCase, type CaseDef, type World } from './case.js';
import { recordingFile } from './normalize.js';

const root = new URL('..', import.meta.url).pathname;
export const extensionManifests = {
  full: JSON.parse(readFileSync(`${root}recorder/extension/manifest.json`, 'utf8')),
  minimal: JSON.parse(readFileSync(`${root}recorder/extension/manifest.minimal.json`, 'utf8')),
};

export async function runInFake(def: CaseDef, chromeVersion: string): Promise<string> {
  const b = new Browser({ manifest: extensionManifests[def.options.extension ?? 'full'], allowUnverified: '*' });
  const { chrome, parts } = buildChrome(b);
  // The recorder's browser starts with Playwright's window holding one about:blank tab.
  const w = parts.strip.newWindow({ focused: true });
  const t = parts.strip.newTab(w, 0, { url: 'about:blank', title: 'about:blank', highlighted: true });
  w.activeTabId = t.id;
  b.lastFocusedWindowId = w.id;
  const world: World = {
    name: 'replica',
    settle: () => b.settle(),
    url: (host, path = '/') => `http://${host}${path}`,
    now: () => b.now,
    async wait(ms) {
      advanceClock(b, parts.alarms, ms);
      await b.settle();
    },
    async installed() {
      // Like the recorder extension: a worker that captures onInstalled at install.
      let details: unknown = null;
      b.worker.register(() => {
        chrome.runtime.onInstalled.addListener((d) => {
          details = d;
        });
      });
      await b.worker.start();
      await b.settle();
      return details;
    },
    async openPage() {
      const win = (await chrome.windows.create({ url: chrome.runtime.getURL('page.html') }))!;
      const id = win.tabs![0].id!;
      await b.settle();
      b.runIn(pageContext('page'), () => installResponder(chrome));
      return chrome.tabs.get(id);
    },
  };
  // The recorder extension runs cases in its service worker.
  const run = await b.runIn(WORKER, () => runCase(def, chrome, world));
  return recordingFile(def.name, chromeVersion, run.trace, def.options);
}

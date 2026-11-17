/** Runs a case against the fake. Shared by the replay gate and the test suite. */
import { readFileSync } from 'node:fs';
import { Browser } from '../src/fake/browser.js';
import { buildChrome } from '../src/fake/chrome.js';
import { WORKER, pageContext } from '../src/fake/context.js';
import { installResponder } from './responder.js';
import { runCase, type CaseDef, type World } from './case.js';
import { goldenFile } from './normalize.js';

const root = new URL('..', import.meta.url).pathname;
export const probeManifests = {
  full: JSON.parse(readFileSync(`${root}mandrel/probe-ext/manifest.json`, 'utf8')),
  minimal: JSON.parse(readFileSync(`${root}mandrel/probe-ext/manifest.minimal.json`, 'utf8')),
};

export async function replayCase(def: CaseDef, chromeVersion: string): Promise<string> {
  const b = new Browser({ manifest: probeManifests[def.options.probe ?? 'full'], allowUnverified: '*' });
  const { chrome, parts } = buildChrome(b);
  // The mandrel's browser starts with Playwright's window holding one about:blank tab.
  const w = parts.strip.newWindow({ focused: true });
  const t = parts.strip.newTab(w, 0, { url: 'about:blank', title: 'about:blank', highlighted: true });
  w.activeTabId = t.id;
  b.lastFocusedWindowId = w.id;
  const world: World = {
    name: 'replica',
    settle: () => b.settle(),
    url: (host, path = '/') => `http://${host}${path}`,
    async openPage() {
      const win = (await chrome.windows.create({ url: chrome.runtime.getURL('page.html') }))!;
      const id = win.tabs![0].id!;
      await b.settle();
      b.runIn(pageContext('page'), () => installResponder(chrome));
      return chrome.tabs.get(id);
    },
  };
  // The probe runs cases in its service worker.
  const run = await b.runIn(WORKER, () => runCase(def, chrome, world));
  return goldenFile(def.name, chromeVersion, run.trace, def.options);
}

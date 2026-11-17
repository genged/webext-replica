/** Runs a case against the fake. Shared by the replay gate and the test suite. */
import { readFileSync } from 'node:fs';
import { Browser } from '../src/fake/browser.js';
import { buildChrome } from '../src/fake/chrome.js';
import { WORKER } from '../src/fake/context.js';
import { runCase, type CaseDef, type World } from './case.js';
import { goldenFile } from './normalize.js';

const root = new URL('..', import.meta.url).pathname;
export const probeManifest = JSON.parse(readFileSync(`${root}mandrel/probe-ext/manifest.json`, 'utf8'));

export async function replayCase(def: CaseDef, chromeVersion: string): Promise<string> {
  const b = new Browser({ manifest: probeManifest, allowUnverified: '*' });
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
  };
  // The probe runs cases in its service worker.
  const run = await b.runIn(WORKER, () => runCase(def, chrome, world));
  return goldenFile(def.name, chromeVersion, run.trace);
}

/**
 * chrome.topSites (topSites/basics). A profile without history has Chrome's prepopulated
 * list: the Web Store, with the UI language's code as `hl` (measured for en-US: `hl=en`).
 * Chrome recomputes top sites from history on its own schedule, which a test can't wait for,
 * so the replica doesn't derive them from visits: tests set them with replica.seed.topSites.
 */
import type { Browser } from './browser.js';

export function prepopulatedTopSites(b: Browser): chrome.topSites.MostVisitedURL[] {
  return [{ title: 'Web Store', url: `https://chrome.google.com/webstore?hl=${b.uiLocale.split('-')[0]}` }];
}

export function createTopSitesApi(b: Browser) {
  return {
    get: b.api('topSites', 'get', () => (b.topSites ?? prepopulatedTopSites(b)).map((s) => ({ ...s }))),
  };
}

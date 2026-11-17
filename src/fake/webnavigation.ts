/**
 * chrome.webNavigation, measured by cases/webNavigation/events. The events fire from the
 * tab load model in tabs.ts; this has the frame queries. The fake has one frame per tab.
 */
import type { Browser } from './browser.js';
import { randomDocumentId } from './tabs.js';

export function createWebNavigationApi(b: Browser) {
  const frame = (tabId: number, frameId: number) => {
    const t = b.tabs.get(tabId);
    // webNavigation/events: a missing tab or frame is null, not an error.
    if (!t || frameId !== 0) return null;
    t.documentId ??= randomDocumentId();
    return { documentId: t.documentId, documentLifecycle: 'active', errorOccurred: !!t.navError, frameType: 'outermost_frame', parentFrameId: -1, url: t.url };
  };
  return {
    getFrame: b.api('webNavigation', 'getFrame', (d: { tabId: number; frameId: number }) => frame(d.tabId, d.frameId)),
    getAllFrames: b.api('webNavigation', 'getAllFrames', (d: { tabId: number }) => {
      const f = frame(d.tabId, 0);
      return f ? [{ ...f, frameId: 0, processId: 1 }] : null;
    }),
  };
}

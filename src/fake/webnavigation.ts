/**
 * chrome.webNavigation, measured by cases/webNavigation/events and webNavigation/get-frame.
 * The events fire from the tab load model in tabs.ts; this has the frame queries. The fake
 * has one frame per tab.
 */
import type { Browser } from './browser.js';
import { randomDocumentId } from './tabs.js';
import { validDocumentId } from './scripting.js';

export function createWebNavigationApi(b: Browser) {
  const frame = (tabId: number, frameId: number) => {
    const t = b.tabs.get(tabId);
    // webNavigation/events: a missing tab or frame is null, not an error.
    if (!t || frameId !== 0) return null;
    t.documentId ??= randomDocumentId();
    return { documentId: t.documentId, documentLifecycle: 'active', errorOccurred: !!t.navError, frameType: 'outermost_frame', parentFrameId: -1, url: t.url };
  };
  return {
    getFrame: b.api('webNavigation', 'getFrame', (d: { tabId?: number; frameId?: number; documentId?: string; processId?: number }) => {
      // webNavigation/get-frame: a document ID finds the frame by itself; processId is ignored.
      if (d.documentId === undefined) {
        if (d.tabId === undefined || d.frameId === undefined) throw new Error('Either documentId or both tabId and frameId must be specified.');
        return frame(d.tabId, d.frameId);
      }
      if (!validDocumentId(d.documentId)) throw new Error('Invalid documentId.');
      // webNavigation/get-frame: a document that is gone, or a tab or frame ID that isn't the
      // document's, is null like any missing frame.
      const id = d.documentId.toUpperCase();
      const t = [...b.tabs.values()].find((x) => x.documentId === id);
      if (!t || (d.tabId !== undefined && d.tabId !== t.id) || (d.frameId !== undefined && d.frameId !== 0)) return null;
      return frame(t.id, 0);
    }),
    getAllFrames: b.api('webNavigation', 'getAllFrames', (d: { tabId: number }) => {
      const f = frame(d.tabId, 0);
      return f ? [{ ...f, frameId: 0, processId: 1 }] : null;
    }),
  };
}

/**
 * chrome.offscreen, measured by cases/offscreen/document: one document at a time, an
 * extension page (context `page:offscreen`) that runs the loader registered for its path
 * and receives runtime messages like any extension page.
 */
import type { Browser } from './browser.js';
import { randomDocumentId } from './tabs.js';

export const OFFSCREEN = 'page:offscreen';

export interface OffscreenDoc {
  url: string;
  documentId: string;
  reasons: string[];
}

export function createOffscreenApi(b: Browser) {
  const origin = () => `chrome-extension://${b.extensionId}`;
  return {
    createDocument: b.api('offscreen', 'createDocument', async (p: { url: string; reasons: string[]; justification: string }) => {
      // offscreen/reasons: the reasons are checked first. TESTING needs a command-line switch.
      if (!p.reasons.length) throw new Error('A `reason` must be provided.');
      if (p.reasons.includes('TESTING')) throw new Error('The `TESTING` reason is only available with the --offscreen-document-testing commandline switch applied.');
      if (b.offscreen) throw new Error('Only a single offscreen document may be created.');
      let url: URL;
      try {
        url = new URL(p.url, origin() + '/');
      } catch {
        throw new Error('Invalid URL.');
      }
      // offscreen/document: only the extension's own pages.
      if (!url.href.startsWith(origin() + '/')) throw new Error('Invalid URL.');
      b.offscreen = { url: url.href, documentId: randomDocumentId(), reasons: [...p.reasons] };
      const loader = b.pageLoaders.get(url.pathname.replace(/^\//, ''));
      if (loader) await b.runIn(OFFSCREEN, async () => await loader());
      return undefined;
    }),
    closeDocument: b.api('offscreen', 'closeDocument', () => {
      if (!b.offscreen) throw new Error('No current offscreen document.');
      b.offscreen = undefined;
      for (const ev of b.allEvents()) ev.dropContext(OFFSCREEN);
      b.contextGone(OFFSCREEN);
      return undefined;
    }),
    hasDocument: b.api('offscreen', 'hasDocument', () => !!b.offscreen),
  };
}

import { connectFromHere, installPortResponder, type PortLog } from './port-responder.js';

/**
 * The other end of messaging cases: an extension page that answers runtime messages.
 * Installed in recorder/extension/page.html in Chrome, and in a page context in the fake.
 * The message's `op` picks the listener's behavior.
 */
export function installResponder(c: typeof chrome) {
  const portLog: PortLog = [];
  installPortResponder(c, 'page', portLog);
  c.runtime.onMessage.addListener((msg: any, sender, sendResponse) => {
    const seen = { id: sender.id === c.runtime.id ? '$self' : sender.id, url: sender.url?.replace(c.runtime.id, '$ext'), origin: sender.origin?.replace(c.runtime.id, '$ext'), hasTab: 'tab' in sender, frameId: sender.frameId ?? null, documentId: typeof sender.documentId };
    switch (msg?.op) {
      case 'echo':
        sendResponse({ echo: msg.value, sender: seen });
        return;
      case 'async':
        setTimeout(() => sendResponse({ late: msg.value }), 10);
        return true;
      case 'promise':
        return Promise.resolve({ fromPromise: msg.value }) as any;
      case 'reject':
        return Promise.reject(new Error('page said no')) as any;
      case 'throw':
        throw new Error('listener threw');
      case 'twice':
        sendResponse(1);
        sendResponse(2);
        return;
      case 'undefined':
        sendResponse(undefined);
        return;
      case 'askBack':
        // Message the service worker, which never answers; store how the promise settles.
        c.runtime.sendMessage({ op: 'hang' }).then(
          (r) => c.storage.local.set({ askBack: { resolved: r ?? null } }),
          (e: Error) => c.storage.local.set({ askBack: { rejected: e.message } }),
        );
        sendResponse('asked');
        return;
      case 'portLog':
        sendResponse(portLog.splice(0));
        return;
      case 'connectWorker':
        // Open a port from this page to the extension (the service worker answers).
        connectFromHere(c, 'page', portLog, msg.name, msg.messages ?? []);
        sendResponse('connecting');
        return;
      case 'surface': {
        // What this extension page sees on chrome (cases/runtime/namespaces-page).
        const members: Record<string, string[]> = {};
        for (const ns of Object.keys(c).sort()) {
          const v = (c as any)[ns];
          if (v && typeof v === 'object') members[ns] = Object.keys(v).sort();
        }
        sendResponse({ keys: Object.keys(c).sort(), members });
        return;
      }
      case 'pageOnly': {
        // Members only extension pages have (cases/runtime/page-only).
        const out: Record<string, unknown> = {};
        const settle = (k: string, p: Promise<unknown>) => p.then((v) => (out[k] = v === undefined ? 'undefined' : v), (e: Error) => (out[k] = { error: e.message }));
        Promise.all([
          settle('runtime.getBackgroundPage', (c.runtime as any).getBackgroundPage()),
          settle('runtime.getPackageDirectoryEntry', new Promise((resolve, reject) => (c.runtime as any).getPackageDirectoryEntry((d: any) => (c.runtime.lastError ? reject(new Error(c.runtime.lastError.message)) : resolve({ isDirectory: d.isDirectory, name: d.name, fullPath: d.fullPath }))))),
        ]).then(() => {
          const views = (c.extension as any).getViews();
          out['extension.getViews'] = { count: views.length, self: views.includes(globalThis) };
          out['extension.getBackgroundPage'] = (c.extension as any).getBackgroundPage() ?? null;
          sendResponse(out);
        });
        return true;
      }
      case 'getViews':
        // extension.getViews with each of msg.filters (null: no argument), from this page
        // (cases/runtime/get-views): how many views, and whether this page is one of them.
        sendResponse(
          (msg.filters as unknown[]).map((f) => {
            try {
              const views = f === null ? (c.extension as any).getViews() : (c.extension as any).getViews(f);
              return { count: views.length, self: views.includes(globalThis) };
            } catch (e) {
              return { error: (e as Error).message };
            }
          }),
        );
        return;
      case 'none':
      default:
        return;
    }
  });
}

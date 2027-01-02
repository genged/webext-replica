/**
 * chrome.runtime: identity, manifest, and one-time messaging between contexts.
 *
 * Messages go from the sending context to listeners registered in every *other*
 * context (runtime/send-message-no-receiver: a context never receives its own message).
 */
import { BROWSER, type Browser } from './browser.js';
import { WORKER } from './context.js';
import { isContentContext } from './content.js';
import { FakePort, fireDisconnect, openPort } from './ports.js';
import { reloadExtension, requestUpdateCheck } from './worker.js';

export const NO_RECEIVER = 'Could not establish connection. Receiving end does not exist.';
/** worker/pending-response: the receiver promised a response (returned true), then its context went away. */
export const CHANNEL_CLOSED =
  'A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received';

export function senderFor(b: Browser, context: string, opts: { toContentScript?: boolean } = {}): chrome.runtime.MessageSender {
  const origin = `chrome-extension://${b.extensionId}`;
  const doc = b.content.doc(context);
  if (doc) {
    // content/sender-and-navigation: what a content script's message arrives with.
    const tab = b.tabs.get(doc.tabId);
    return {
      documentId: doc.documentId,
      documentLifecycle: 'active',
      frameId: doc.frameId,
      id: b.extensionId,
      origin: new URL(doc.url).origin,
      ...(tab ? { tab: b.strip.toTab(tab) } : {}),
      url: doc.url,
    } as chrome.runtime.MessageSender;
  }
  // content/send-message: messages to a content script carry the origin, even from the worker.
  if (context === WORKER && opts.toContentScript) return { id: b.extensionId, url: `${origin}/${b.manifest.background?.service_worker ?? 'background.js'}`, origin };
  // runtime/messaging: a service worker sender has no origin.
  if (context === WORKER) return { id: b.extensionId, url: `${origin}/${b.manifest.background?.service_worker ?? 'background.js'}` };
  if (context === 'page:offscreen' && b.offscreen) return { id: b.extensionId, url: b.offscreen.url, origin };
  const page = context.startsWith('page:') ? context.slice(5) : context;
  // ports/page-to-worker: an extension page open in a tab also reports its tab and document.
  const inTab = b.pageTabs.get(context);
  const tab = inTab && b.tabs.get(inTab.tabId);
  if (inTab && tab) {
    return { documentId: inTab.documentId, documentLifecycle: 'active', frameId: 0, id: b.extensionId, origin, tab: b.strip.toTab(tab), url: `${origin}/${page}.html` } as chrome.runtime.MessageSender;
  }
  return { id: b.extensionId, url: `${origin}/${page}.html`, origin };
}

/** Deliver a one-time message to listeners outside `from`. Resolves with the first response. */
export async function deliver(
  b: Browser,
  eventName: string,
  from: string,
  message: unknown,
  sender: chrome.runtime.MessageSender,
  to: (context: string) => boolean = (c) => c !== from && !isContentContext(c),
): Promise<unknown> {
  if (from !== WORKER && to(WORKER)) await b.worker.readyFor(eventName);
  const ev = b.event(eventName);
  const receivers = ev.listenersIn(to);
  if (!receivers.length) {
    if (ev.listenersIn((c) => c === from).length && from !== WORKER) {
      // A common surprise: the receiver was registered in the same context as the sender.
      console.warn(
        `webext-replica: ${eventName} has listeners, but only in the sending context (${from}). ` +
          `Chrome does not deliver a message to its own context. Start background code with replica.worker.start().`,
      );
    }
    return Promise.reject(new Error(NO_RECEIVER));
  }
  const payload = JSON.parse(JSON.stringify(message ?? null));
  return new Promise((resolve, reject) => {
    let settled = false;
    let pending = 0;
    const respond = (r: unknown) => {
      if (settled) return;
      settled = true;
      resolve(r === undefined ? undefined : JSON.parse(JSON.stringify(r)));
    };
    const fail = (e: unknown) => {
      if (settled) return;
      settled = true;
      // runtime/messaging, content/send-message: a throwing or rejecting listener rejects the
      // sender with the error's message (Chrome 153 prefixed it with "Uncaught Error: ").
      reject(new Error(e instanceof Error ? e.message : String(e)));
    };
    const contexts = ev.listenersIn(to).map((r) => r.context);
    const results = ev.dispatchTo(to, [payload, sender, respond], fail);
    const waiting = new Set<string>();
    results.forEach((r, i) => {
      if (r === true || (r && typeof (r as Promise<unknown>).then === 'function')) waiting.add(contexts[i]);
    });
    if (waiting.size) {
      // If every context still owing a response goes away (the worker stops), the channel closes.
      const channel = {
        waiting,
        close: () => {
          if (!settled) {
            settled = true;
            reject(new Error(CHANNEL_CLOSED));
          }
        },
      };
      b.openChannels.add(channel);
    }
    for (const r of results) {
      if (r === true) pending++;
      else if (r && typeof (r as Promise<unknown>).then === 'function') {
        pending++;
        (r as Promise<unknown>).then(respond, fail);
      }
    }
    if (!pending && !settled) respond(undefined);
  });
}

interface ContextFilter {
  contextTypes?: string[];
  contextIds?: string[];
  documentIds?: string[];
  documentOrigins?: string[];
  documentUrls?: string[];
  frameIds?: number[];
  incognito?: boolean | null;
  tabIds?: number[];
  windowIds?: number[];
}

export function createRuntimeApi(b: Browser) {
  /** runtime/get-contexts-filters: a document's contextId is a UUID of its own, not its documentId. */
  const contextIds = new Map<string, string>();
  const contextIdOf = (documentId: string) => contextIds.get(documentId) ?? contextIds.set(documentId, crypto.randomUUID()).get(documentId)!;
  const api = b.api.bind(b);
  /** runtime/send-message-options, ports/connect-options: no ID, or an empty one, means this extension. */
  const isSelf = (id: string | undefined) => !id || id === b.extensionId;
  /** The same cases: any 32 letters a-p are an ID, capitals too, and anything else throws. */
  const refuse = (id: string | undefined) => (isSelf(id) || /^[a-p]{32}$/i.test(id!) ? undefined : `Invalid extension id: '${id}'`);
  const runtime: Record<string, unknown> = {
    get id() {
      return b.extensionId;
    },

    getURL: api('runtime', 'getURL', (path: string) => `chrome-extension://${b.extensionId}/${path.replace(/^\//, '')}`),
    getManifest: api('runtime', 'getManifest', () => {
      const m = structuredClone(b.manifest);
      // runtime/manifest: Chrome adds the UI locale when the extension is localized.
      if (m.default_locale) m.current_locale = b.uiLocale.replace('-', '_');
      return m;
    }),
    // runtime/page-only: on an MV3 page there is no background page, and the package
    // directory is a DirectoryEntry named crxfs.
    getBackgroundPage: b.apiOr('runtime', 'getBackgroundPage', () => {
      throw new Error('You do not have a background page.');
    }),
    getPackageDirectoryEntry: b.apiOr('runtime', 'getPackageDirectoryEntry', () => ({ isDirectory: true, isFile: false, name: 'crxfs', fullPath: '/crxfs' })),
    getPlatformInfo: api('runtime', 'getPlatformInfo', () => ({ os: 'linux', arch: 'x86-64', nacl_arch: 'x86-64' })),
    // runtime/send-message-options: includeTlsChannelId changes nothing between the extension's
    // own contexts, and an ID nobody has installed has no receiver.
    sendMessage: api('runtime', 'sendMessage', (extensionId: string | undefined, message: unknown) => {
      const from = b.currentContext();
      if (isSelf(extensionId)) return deliver(b, 'runtime.onMessage', from, message, senderFor(b, from));
      if (b.management?.others.has(extensionId!)) throw b.unsupported('runtime.sendMessage (to another extension)');
      throw new Error(NO_RECEIVER);
    }, { refuse }),
    getVersion: api('runtime', 'getVersion', () => b.manifest.version),
    setUninstallURL: api('runtime', 'setUninstallURL', (url: string) => {
      // runtime/misc: empty clears it; anything but http(s) is rejected.
      if (url !== '' && !/^https?:\/\//.test(url)) throw new Error(`Invalid URL: "${url}".`);
      b.uninstallUrl = url;
      return undefined;
    }),
    // runtime/misc, runtime/startup, runtime/update-available (worker.ts).
    requestUpdateCheck: api('runtime', 'requestUpdateCheck', () => requestUpdateCheck(b)),
    // runtime/reload: the extension unloads after the call returns (worker.ts).
    reload: api('runtime', 'reload', () => {
      b.network(() => b.track(reloadExtension(b, b.lifecycle!)));
      return undefined;
    }),
    restart: api('runtime', 'restart', () => undefined), // no-op outside ChromeOS kiosk mode (runtime/misc)
    restartAfterDelay: api('runtime', 'restartAfterDelay', () => {
      throw new Error('API available only for ChromeOS kiosk mode.');
    }),
    sendNativeMessage: api('runtime', 'sendNativeMessage', () => {
      throw new Error('Specified native messaging host not found.');
    }),
    connectNative: api('runtime', 'connectNative', (application: string) => {
      // runtime/misc: the port opens, then disconnects with the native-host error.
      const port = new FakePort(b, '', b.currentContext());
      port.connected = false;
      b.ports.delete(port);
      b.network(() => fireDisconnect(b, port, `Specified native messaging host not found.`));
      void application;
      return port;
    }),
    // runtime/get-contexts-filters: a context has to match every field the filter gives.
    getContexts: api('runtime', 'getContexts', (filter: ContextFilter = {}) => {
      const origin = `chrome-extension://${b.extensionId}`;
      const all: Array<Record<string, unknown>> = [];
      // The worker has no document: no documentId, documentOrigin or documentUrl.
      if (b.worker.state === 'running' || b.worker.state === 'none') {
        all.push({ contextId: b.workerContextId, contextType: 'BACKGROUND', frameId: -1, incognito: false, tabId: -1, windowId: -1 });
      }
      const document = (contextType: string, documentId: string, documentUrl: string, tabId = -1, windowId = -1) =>
        all.push({ contextId: contextIdOf(documentId), contextType, documentId, documentOrigin: origin, documentUrl, frameId: 0, incognito: false, tabId, windowId });
      for (const [ctx, info] of b.pageTabs) {
        const tab = b.tabs.get(info.tabId);
        if (!tab) continue;
        document('TAB', info.documentId, `${origin}/${ctx.slice('page:'.length)}.html`, tab.id, tab.windowId);
      }
      // offscreen/document: the offscreen document is a context with no tab or window.
      if (b.offscreen) document('OFFSCREEN_DOCUMENT', b.offscreen.documentId, b.offscreen.url);
      // A side panel and a popup have no tab and no window either (-1), though each belongs to
      // a window: closing the window, or sidePanel.close, ends them.
      for (const [windowId, panels] of b.sidePanels) {
        if (b.windows.has(windowId)) for (const panel of panels) document('SIDE_PANEL', panel.documentId, origin + panel.path);
      }
      if (b.popup && b.windows.has(b.popup.windowId)) document('POPUP', b.popup.documentId, b.popup.url);
      // Each list holds exact values (URLs with their query and fragment, IDs in the letter case
      // Chrome gives them); an empty list matches nothing. The worker's missing fields match no list.
      const lists: Array<[unknown[] | undefined, string]> = [
        [filter.contextTypes, 'contextType'],
        [filter.contextIds, 'contextId'],
        [filter.documentIds, 'documentId'],
        [filter.documentOrigins, 'documentOrigin'],
        [filter.documentUrls, 'documentUrl'],
        [filter.frameIds, 'frameId'],
        [filter.tabIds, 'tabId'],
        [filter.windowIds, 'windowId'],
      ];
      return all.filter((x) => lists.every(([list, key]) => !list || list.includes(x[key])) && (typeof filter.incognito !== 'boolean' || filter.incognito === x.incognito));
    }),
    openOptionsPage: api('runtime', 'openOptionsPage', async () => {
      const page = (b.manifest.options_page as string | undefined) ?? (b.manifest.options_ui as { page?: string } | undefined)?.page;
      if (!page) throw new Error('Could not create an options page.');
      const url = `chrome-extension://${b.extensionId}/${page.replace(/^\//, '')}`;
      // runtime/misc: a second call focuses the open options page instead of opening another.
      const open = [...b.tabs.values()].find((t) => t.url === url || t.pendingUrl === url);
      if (open) {
        b.strip.activate(open);
        return undefined;
      }
      const w = b.strip.resolveWindow(undefined);
      await b.runIn(BROWSER, () => b.chrome.tabs.create({ url, windowId: w.id, active: true, openerTabId: w.activeTabId }));
      return undefined;
    }),
    connect: api('runtime', 'connect', (extensionId: string | undefined, info?: { name?: string }) => {
      const from = b.currentContext();
      if (!isSelf(extensionId) && b.management?.others.has(extensionId!)) throw b.unsupported('runtime.connect (to another extension)');
      // ports/connect-options: a port to an ID nobody has installed opens, then disconnects with NO_RECEIVER.
      const to = isSelf(extensionId) ? (c: string) => c !== from && !isContentContext(c) : () => false;
      return openPort(b, from, info?.name ?? '', to, senderFor(b, from));
    }, { refuse }),
    onConnect: b.event('runtime.onConnect'),
    onMessage: b.event('runtime.onMessage'),
    onMessageExternal: b.event('runtime.onMessageExternal'),
    onInstalled: b.event('runtime.onInstalled'),
    onStartup: b.event('runtime.onStartup'),
    onSuspend: b.event('runtime.onSuspend'),
    onSuspendCanceled: b.event('runtime.onSuspendCanceled'),
    onConnectExternal: b.event('runtime.onConnectExternal'),
    onUpdateAvailable: b.event('runtime.onUpdateAvailable'),
    onRestartRequired: b.event('runtime.onRestartRequired'),
    onUserScriptMessage: b.event('runtime.onUserScriptMessage'),
    onUserScriptConnect: b.event('runtime.onUserScriptConnect'),
  };
  // runtime/namespaces: lastError is not an enumerable member (it only has a value inside callbacks).
  Object.defineProperty(runtime, 'lastError', { enumerable: false, configurable: true, get: () => b.lastError });
  // A per-session ID for web_accessible_resources with use_dynamic_url.
  runtime.dynamicId = b.dynamicId;
  return runtime;
}

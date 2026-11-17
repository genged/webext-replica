/**
 * chrome.runtime: identity, manifest, and one-time messaging between contexts.
 *
 * Messages go from the sending context to listeners registered in every *other*
 * context (runtime/send-message-no-receiver: a context never receives its own message).
 */
import type { Browser } from './browser.js';
import { WORKER } from './context.js';
import { isContentContext } from './content.js';
import { openPort } from './ports.js';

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

export function createRuntimeApi(b: Browser) {
  const api = b.api.bind(b);
  const runtime: Record<string, unknown> = {
    get id() {
      return b.extensionId;
    },
    get lastError() {
      return b.lastError;
    },
    getURL: api('runtime', 'getURL', (path: string) => `chrome-extension://${b.extensionId}/${path.replace(/^\//, '')}`),
    getManifest: api('runtime', 'getManifest', () => structuredClone(b.manifest)),
    getPlatformInfo: api('runtime', 'getPlatformInfo', () => ({ os: 'linux', arch: 'x86-64', nacl_arch: 'x86-64' })),
    sendMessage: api('runtime', 'sendMessage', (extensionId: string | undefined, message: unknown) => {
      const from = b.currentContext();
      if (extensionId !== undefined && extensionId !== b.extensionId) return deliver(b, 'runtime.onMessageExternal', from, message, senderFor(b, from));
      return deliver(b, 'runtime.onMessage', from, message, senderFor(b, from));
    }),
    connect: api('runtime', 'connect', (extensionId: string | undefined, info?: { name?: string }) => {
      const from = b.currentContext();
      if (extensionId !== undefined && extensionId !== b.extensionId) throw b.unsupported('runtime.connect (to another extension)');
      return openPort(b, from, info?.name ?? '', (c) => c !== from && !isContentContext(c), senderFor(b, from));
    }),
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
  return runtime;
}

/**
 * Another extension talking to this one (cases/runtime/external): runtime.onMessageExternal
 * and runtime.onConnectExternal. The sender is the other extension's service worker: its id
 * and its worker's URL, with no origin.
 */
import type { Browser } from './browser.js';
import { isContentContext } from './content.js';
import { NO_RECEIVER, deliver } from './runtime.js';
import { openPort, type FakePort } from './ports.js';

/** The other extension's ID when a test doesn't name one (32 letters a-p, like a real ID). */
export const OTHER_EXTENSION_ID = 'aaaabbbbccccddddeeeeffffgggghhhh';

const senderOf = (id: string): chrome.runtime.MessageSender => ({ id, url: `chrome-extension://${id}/sw.js` });
const toThisExtension = (c: string) => !isContentContext(c) && !c.startsWith('external:');

/** Another extension sends a one-time message; resolves with the response, rejects without a receiver. */
export function sendExternalMessage(b: Browser, message: unknown, fromId = OTHER_EXTENSION_ID): Promise<unknown> {
  return deliver(b, 'runtime.onMessageExternal', `external:${fromId}`, message, senderOf(fromId), toThisExtension);
}

/** Another extension opens a port; its onDisconnect reports NO_RECEIVER when nobody listens. */
export function connectExternal(b: Browser, name: string, fromId = OTHER_EXTENSION_ID): FakePort {
  return openPort(b, `external:${fromId}`, name, toThisExtension, senderOf(fromId), 'runtime.onConnectExternal');
}

export { NO_RECEIVER };

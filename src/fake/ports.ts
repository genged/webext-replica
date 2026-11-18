/**
 * runtime.connect / tabs.connect: long-lived message channels. Verified by cases/ports/*
 * and cases/worker/open-port.
 *
 *  - connect() returns the opener's Port at once; the far end is found on a later task.
 *    No onConnect listener there: the opener's onDisconnect fires with runtime.lastError
 *    "Could not establish connection. Receiving end does not exist." (ports/no-receiver)
 *  - each receiving context gets its own Port, with `sender` set like a message sender
 *  - postMessage is delivered (JSON-cloned) on a later task; disconnect() fires the other
 *    end's onDisconnect (never your own); using a disconnected Port throws
 *    "Attempting to use a disconnected port object" (ports/worker-to-page)
 *  - when a context goes away (the worker stops, a page navigates), its ports disconnect
 *    and the other ends' onDisconnect fires with no lastError (worker/open-port)
 */
import type { Browser } from './browser.js';
import { FakeEvent } from './events.js';
import { WORKER } from './context.js';
import { NO_RECEIVER } from './runtime.js';

export const DISCONNECTED = 'Attempting to use a disconnected port object';

export class FakePort {
  readonly onMessage: FakeEvent;
  readonly onDisconnect: FakeEvent;
  /** The receiving end's sender; undefined on the opener's end. */
  sender?: chrome.runtime.MessageSender;
  /** @internal Can this end still send? */ connected = true;
  /** @internal This end disconnected itself (or its context went away): nothing more is delivered to it. */ closedHere = false;
  /** @internal */ peers = new Set<FakePort>();
  /** @internal Messages posted before the far end exists (connect() returns at once). */ queued: unknown[] | null = null;

  constructor(
    private readonly b: Browser,
    readonly name: string,
    /** @internal The context that holds this end. */ readonly context: string,
  ) {
    this.onMessage = new FakeEvent(b, 'runtime.Port.onMessage');
    this.onDisconnect = new FakeEvent(b, 'runtime.Port.onDisconnect');
    b.ports.add(this);
    // Methods as own properties, like Chrome's bindings, so JSON shows {name, onDisconnect, onMessage, sender}.
    Object.defineProperty(this, 'b', { enumerable: false });
    Object.defineProperty(this, 'context', { enumerable: false });
    Object.defineProperty(this, 'connected', { enumerable: false, writable: true });
    Object.defineProperty(this, 'closedHere', { enumerable: false, writable: true });
    Object.defineProperty(this, 'peers', { enumerable: false });
    Object.defineProperty(this, 'queued', { enumerable: false, writable: true });
    this.postMessage = this.postMessage.bind(this);
    this.disconnect = this.disconnect.bind(this);
    if (!('sender' in this)) this.sender = undefined;
  }

  postMessage(message: unknown): void {
    this.b.gate('runtime.Port.postMessage');
    if (!this.connected) throw new Error(DISCONNECTED);
    const payload = JSON.parse(JSON.stringify(message ?? null));
    // ports/worker-to-page: messages posted before the channel opens are delivered once it does.
    if (this.queued) {
      this.queued.push(payload);
      return;
    }
    for (const peer of this.peers) {
      this.b.network(() => {
        // ports/page-to-worker: messages sent before a disconnect still arrive, then onDisconnect.
        if (!peer.closedHere) peer.onMessage.dispatchTo(() => true, [structuredClone(payload), peer]);
      });
    }
  }

  disconnect(): void {
    this.b.gate('runtime.Port.disconnect');
    if (!this.connected) return; // a second disconnect() is harmless (ports/worker-to-page)
    this.close(null);
  }

  /** @internal This end goes away; the other ends hear about it (lastError for them). */
  close(lastError: string | null) {
    this.connected = false;
    this.closedHere = true;
    this.b.ports.delete(this);
    for (const peer of this.peers) {
      peer.peers.delete(this);
      // An end that loses its last peer is disconnected too.
      if (peer.connected && !peer.peers.size) {
        peer.connected = false;
        this.b.ports.delete(peer);
        this.b.network(() => fireDisconnect(this.b, peer, lastError));
      }
    }
    this.peers.clear();
  }

  toJSON() {
    return { name: this.name, onDisconnect: {}, onMessage: {}, sender: this.sender ?? null };
  }
}

export function fireDisconnect(b: Browser, port: FakePort, lastError: string | null) {
  b.lastError = lastError ? { message: lastError } : undefined;
  try {
    port.onDisconnect.dispatchTo(() => true, [port]);
  } finally {
    b.lastError = undefined;
  }
}

/**
 * Open a port from `from` to the onConnect listeners whose context passes `to`.
 * `sender` is what the receiving ends see as port.sender.
 */
export function openPort(b: Browser, from: string, name: string, to: (context: string) => boolean, sender: chrome.runtime.MessageSender, eventName = 'runtime.onConnect'): FakePort {
  const opener = new FakePort(b, name, from);
  opener.queued = [];
  // Opening goes through the same ordered task queue as messages and disconnects, so the
  // far end sees them in the order they were sent (ports/worker-to-page).
  b.network(() =>
    b.track((async () => {
      if (from !== WORKER && to(WORKER)) await b.worker.readyFor(eventName);
      const ev = b.event(eventName);
      const contexts = [...new Set(ev.listenersIn(to).map((r) => r.context))];
      const queued = opener.queued ?? [];
      opener.queued = null;
      if (!opener.connected) return;
      if (!contexts.length) {
        opener.connected = false;
        b.ports.delete(opener);
        b.network(() => fireDisconnect(b, opener, NO_RECEIVER));
        return;
      }
      for (const ctx of contexts) {
        const end = new FakePort(b, name, ctx);
        end.sender = structuredClone(sender);
        end.peers.add(opener);
        opener.peers.add(end);
        ev.dispatchTo((c) => c === ctx, [end]);
      }
      for (const m of queued) opener.postMessage(m);
    })()),
  );
  return opener;
}

/** A context went away: its ports disconnect, and the other ends' onDisconnect fires. */
export function closePortsOf(b: Browser, context: string) {
  for (const p of [...b.ports]) if (p.context === context && p.connected) p.close(null);
}

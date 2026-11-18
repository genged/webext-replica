import { installPortResponder, type PortLog } from './port-responder.js';

/**
 * The recorder extension's top-level service worker code, shared with the fake so both
 * worlds run the same "background script". Lifecycle cases (cases/worker/*) read the
 * instance it returns: a fresh object per worker start, so module state is visibly lost
 * across a restart, plus a log of the events that reached this instance's top-level listeners.
 */
export interface WorkerInstance {
  /** Events delivered to this instance's top-level listeners, in order. */
  boot: Array<Record<string, unknown>>;
  /** Free-form state a case sets on one instance and checks on the next. */
  state: Record<string, unknown>;
  /** What this instance's top-level onConnect listener saw (harness/port-responder.ts). */
  ports: PortLog;
}

export function workerTopLevel(c: typeof chrome): WorkerInstance {
  const inst: WorkerInstance = { boot: [], state: {}, ports: [] };
  installPortResponder(c, 'worker', inst.ports);
  c.tabs.onCreated.addListener((tab) => {
    inst.boot.push({ event: 'tabs.onCreated', url: tab.pendingUrl || tab.url || '' });
  });
  c.runtime.onStartup.addListener(() => {
    inst.boot.push({ event: 'runtime.onStartup' });
  });
  // cases/runtime/reload, runtime/disable-enable: why this instance started.
  (c.runtime as any).onEnabled?.addListener(() => {
    inst.boot.push({ event: 'runtime.onEnabled' });
  });
  (c.runtime as any).onExtensionLoaded?.addListener((details: unknown) => {
    inst.boot.push({ event: 'runtime.onExtensionLoaded', details });
  });
  c.runtime.onMessage.addListener((msg: any, sender, sendResponse) => {
    if (msg?.op === 'whoami') {
      // cases/content/*: report the sender a content script's message arrives with.
      sendResponse({ sender: { ...sender, id: sender.id === c.runtime.id ? '$self' : sender.id } });
      return undefined;
    }
    if (msg?.op === 'hang') {
      inst.boot.push({ event: 'runtime.onMessage', op: 'hang' });
      return true; // promise a response, never send it
    }
    return undefined;
  });
  return inst;
}

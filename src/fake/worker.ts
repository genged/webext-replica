/**
 * The MV3 service worker lifecycle.
 *
 * The worker is the extension's background script, loaded by a function the test
 * registers (the vitest plugin registers `background` from its options). Starting it
 * runs the loader in the 'worker' context, so every listener it registers belongs to
 * the worker. Going idle drops those listeners, which is how in-memory state is lost:
 * the next start re-runs the script from scratch (the loader must return a fresh module
 * instance; the vitest plugin uses vi.resetModules()).
 *
 * While the worker is stopped, events it had listeners for are queued, the worker is
 * started, and the queued events are delivered to the listeners the new instance
 * registers. That is Chrome's wake-on-event.
 */
import type { Browser } from './browser.js';
import { WORKER } from './context.js';

export type WorkerState = 'none' | 'starting' | 'running' | 'stopped';
export type WorkerLoader = () => unknown | Promise<unknown>;

export class WorkerHost {
  state: WorkerState = 'none';
  loader?: WorkerLoader;
  starts = 0;
  /** Events the stopped worker had listeners for: they wake it. */
  private wakeEvents = new Set<string>();
  private queue: Array<{ event: string; args: unknown[] }> = [];
  private starting?: Promise<void>;

  constructor(private b: Browser) {}

  get stopped() {
    return this.state === 'stopped';
  }

  register(loader: WorkerLoader) {
    this.loader = loader;
  }

  /** Run the worker script. The first start also fires runtime.onInstalled. */
  async start(reason?: string): Promise<void> {
    if (this.state === 'running') return;
    if (this.starting) return this.starting;
    if (!this.loader) throw new Error('webext-replica: no background script registered. Pass `background` to the vitest plugin, or call replica.worker.register(() => import(...)).');
    const loader = this.loader;
    this.state = 'starting';
    this.starting = (async () => {
      const first = this.starts === 0;
      this.starts++;
      await this.b.runIn(WORKER, async () => {
        await loader();
      });
      this.state = 'running';
      this.starting = undefined;
      if (first && this.b.event('runtime.onInstalled').listenersIn((c) => c === WORKER).length) {
        this.b.runIn(WORKER, () => this.b.event('runtime.onInstalled').dispatchTo((c) => c === WORKER, [{ reason: 'install' }]));
      }
      const queued = this.queue.splice(0);
      for (const q of queued) this.b.event(q.event).dispatchTo((c) => c === WORKER, q.args);
      void reason;
    })();
    return this.starting;
  }

  /** Stop the worker: its listeners and in-memory state are gone. */
  stop() {
    if (this.state !== 'running') {
      this.state = this.state === 'none' ? 'none' : 'stopped';
      return;
    }
    this.wakeEvents.clear();
    for (const ev of this.b.allEvents()) {
      if (ev.listenersIn((c) => c === WORKER).length) this.wakeEvents.add(ev.name);
      ev.dropContext(WORKER);
    }
    this.state = 'stopped';
    this.b.contextGone(WORKER);
  }

  /** @internal Called by FakeEvent when it fires while the worker is stopped. */
  intercept(event: string, args: unknown[]): boolean {
    if (this.state !== 'stopped' || !this.wakeEvents.has(event)) return false;
    this.queue.push({ event, args });
    this.b.track(this.start(`event ${event}`));
    return true;
  }

  /** Resolve once the worker can receive `event` (waking it if it listens for it). */
  async readyFor(event: string): Promise<void> {
    if (this.state === 'starting') await this.starting;
    if (this.state === 'stopped' && this.wakeEvents.has(event)) await this.start(`event ${event}`);
  }
}

/**
 * The user turns the extension off (runtime/disable-enable): its worker stops and session
 * storage is cleared; local storage, alarms and session DNR rules stay.
 */
export function disableExtension(b: import('./browser.js').Browser, session: Map<string, unknown>) {
  b.worker.stop();
  session.clear();
  b.disabled = true;
}

/**
 * ...and on again: a new worker instance gets runtime.onEnabled, then
 * onExtensionLoaded({ reason: 'enable', previousVersion }). Chrome 158 added previousVersion
 * (runtime/disable-enable); the version doesn't change across an enable, so it is the manifest's.
 */
export async function enableExtension(b: import('./browser.js').Browser) {
  b.disabled = false;
  await b.worker.start('enabled');
  b.event('runtime.onEnabled').dispatch();
  b.event('runtime.onExtensionLoaded').dispatch({ previousVersion: b.manifest.version, reason: 'enable' });
  await b.settle();
}

/** The state a reload, an update or a browser restart clears or keeps. */
export interface LifecycleParts {
  storage: import('./storage.js').StorageState;
  alarms: import('./alarms.js').AlarmState;
  strip: import('./tabs.js').TabStrip;
}

/** The extension's update channel: what is published, and what runtime.requestUpdateCheck has found. */
export interface UpdateState {
  /** requestUpdateCheck calls since the browser started: only the first gets an answer. */
  checks: number;
  /** The newest version on the update server (replica.publishUpdate). */
  published?: import('../manifest.js').Manifest;
  /** Found and downloaded, not yet installed: the next reload or browser start installs it. */
  pending?: import('../manifest.js').Manifest;
}

/** Compare dotted versions ('1.10' > '1.9'), as Chrome compares extension versions. */
export function compareVersions(a: string, b: string): number {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/**
 * The developer publishes a new version on the extension's update server. Nothing happens
 * until the extension asks (runtime.requestUpdateCheck): Chrome's own periodic checks, every
 * few hours, are not modeled.
 */
export function publishUpdate(b: Browser, manifest: import('../manifest.js').Manifest) {
  const same = (k: 'permissions' | 'host_permissions' | 'optional_permissions' | 'optional_host_permissions') =>
    JSON.stringify([...(manifest[k] ?? [])].sort()) === JSON.stringify([...(b.manifest[k] ?? [])].sort());
  if (!same('permissions') || !same('host_permissions') || !same('optional_permissions') || !same('optional_host_permissions')) {
    // An update that asks for more disables the extension until the user agrees: not recorded.
    throw b.unsupported('replica.publishUpdate with different permissions');
  }
  b.updates.published = structuredClone(manifest);
}

/**
 * runtime.requestUpdateCheck. runtime/startup: with nothing newer published, no_update, then
 * throttled. runtime/update-available: a newer version is update_available with its version,
 * and the call after it is throttled. Chrome then downloads and unpacks the new version and
 * fires runtime.onUpdateAvailable with its manifest, and holds it until the extension
 * reloads (runtime/update-available) or the browser restarts (runtime/update-on-restart);
 * a worker stopped and woken keeps the old version (runtime/update-on-stop). The throttle
 * survives a reload (runtime/reload) and starts over with the browser (runtime/startup).
 */
export function requestUpdateCheck(b: Browser): { status: string; version: string } {
  if (b.updates.checks++ > 0) return { status: 'throttled', version: '' };
  const next = b.updates.published;
  if (!next || compareVersions(next.version, (b.updates.pending ?? b.manifest).version) <= 0) return { status: 'no_update', version: '' };
  b.network(() => {
    b.updates.pending = structuredClone(next);
    b.event('runtime.onUpdateAvailable').dispatch(structuredClone(next));
  });
  return { status: 'update_available', version: next.version };
}

/** Install the pending update in place of the running version. Returns the version it replaced. */
function installPending(b: Browser): string | undefined {
  const next = b.updates.pending;
  if (!next) return undefined;
  const previousVersion = b.manifest.version;
  b.manifest = next;
  b.updates.pending = undefined;
  return previousVersion;
}

/** The extension's documents go away: its pages, side panels, popup and offscreen document. */
function closeExtensionPages(b: Browser) {
  for (const ctx of [...b.pageTabs.keys()]) b.contextGone(ctx);
  b.pageTabs.clear();
  b.sidePanels.clear();
  b.popup = undefined;
  b.offscreen = undefined;
}

/**
 * Start the extension's new worker instance, as Chrome does when it loads the extension, and
 * then deliver `events` to it in order. (Dispatched while the worker is still starting, a later
 * event would reach the new instance's listeners before an earlier, queued one.)
 */
async function loadWorker(b: Browser, hadWorker: boolean, reason: string, events: Array<[string, unknown[]]>) {
  if (hadWorker && b.worker.loader) await b.worker.start(reason);
  for (const [name, args] of events) b.event(name).dispatch(...args);
}

/**
 * runtime.reload(): the extension unloads and loads again, with the pending update if there is
 * one. runtime/reload: without one, a new worker instance gets runtime.onExtensionLoaded
 * ({ reason: 'reload' }) and no onInstalled; session storage is gone, while local storage,
 * alarms and session DNR rules stay. runtime/update-available: with one, it gets
 * onInstalled and onExtensionLoaded ({ previousVersion, reason: 'update' }), runs the new
 * version, and its alarms are gone too (session DNR rules still stay).
 */
export async function reloadExtension(b: Browser, parts: LifecycleParts) {
  const hadWorker = b.worker.state !== 'none';
  b.worker.stop();
  closeExtensionPages(b);
  parts.storage.areas.session.clear();
  const previousVersion = installPending(b);
  if (previousVersion === undefined) return loadWorker(b, hadWorker, 'reload', [['runtime.onExtensionLoaded', [{ reason: 'reload' }]]]);
  parts.alarms.alarms.clear();
  const details = { previousVersion, reason: 'update' };
  return loadWorker(b, hadWorker, 'update', [
    ['runtime.onInstalled', [details]],
    ['runtime.onExtensionLoaded', [details]],
  ]);
}

/**
 * The browser quits and starts again on the same profile (runtime/startup): every window
 * and extension document is gone, and with them session storage and session DNR rules;
 * local storage and alarms stay. The extension gets runtime.onStartup, then the startup
 * window's tab (tabs.onCreated, before the tab has a URL), then
 * runtime.onExtensionLoaded({ reason: 'startup' }). With an update pending, Chrome installs it
 * instead (runtime/update-on-restart): no onStartup and no tabs.onCreated, but onInstalled and
 * onExtensionLoaded ({ previousVersion, reason: 'update' }); alarms stay.
 */
export async function restartBrowser(b: Browser, parts: LifecycleParts, startupUrl: string, startupTitle: string) {
  const hadWorker = b.worker.state !== 'none';
  b.worker.stop();
  closeExtensionPages(b);
  for (const id of [...b.tabs.keys()]) b.content.destroy(id);
  b.tabs.clear();
  b.windows.clear();
  b.lastFocusedWindowId = -1;
  b.focusHistory = [];
  b.hiddenFocus = false;
  parts.storage.areas.session.clear();
  if (b.rules) b.rules.session = [];
  b.updates.checks = 0;
  const previousVersion = installPending(b);
  const w = parts.strip.newWindow({ focused: true });
  const t = parts.strip.newTab(w, 0, { url: '', title: '', highlighted: true });
  w.activeTabId = t.id;
  b.lastFocusedWindowId = w.id;
  b.focusHistory.push(w.id);
  const created = parts.strip.toTab(t);
  t.url = startupUrl;
  t.title = startupTitle;
  if (previousVersion !== undefined) {
    const details = { previousVersion, reason: 'update' };
    await loadWorker(b, hadWorker, 'update', [
      ['runtime.onInstalled', [details]],
      ['runtime.onExtensionLoaded', [details]],
    ]);
    return b.settle();
  }
  await loadWorker(b, hadWorker, 'startup', [
    ['runtime.onStartup', []],
    ['tabs.onCreated', [created]],
    ['runtime.onExtensionLoaded', [{ reason: 'startup' }]],
  ]);
  await b.settle();
}

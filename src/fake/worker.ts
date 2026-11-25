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

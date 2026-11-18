import type { Browser } from './browser.js';
import { WORKER } from './context.js';

type Listener = (...args: any[]) => any;

interface Registration {
  fn: Listener;
  /** Execution context that registered the listener (see Browser.contexts). */
  context: string;
}

/**
 * Event arguments are copied per listener, as Chrome serializes them; functions
 * (sendResponse) and live objects (a runtime.Port) are passed as they are.
 */
export function cloneArg(a: unknown): unknown {
  if (typeof a === 'function' || isLive(a)) return a;
  return structuredClone(a);
}

const isLive = (a: unknown) => !!a && typeof a === 'object' && typeof (a as { postMessage?: unknown }).postMessage === 'function';

/**
 * chrome.events.Event. Listeners run synchronously in registration order, each with
 * its own deep copy of the arguments (Chrome serializes event args per listener),
 * inside the context that registered them.
 */
export class FakeEvent<F extends Listener = Listener> {
  private regs: Registration[] = [];

  constructor(
    private readonly browser: Browser,
    readonly name: string,
  ) {}

  toJSON() {
    return {};
  }

  addListener(callback: F): void {
    if (typeof callback !== 'function') {
      throw new TypeError(`Error in invocation of ${this.name}.addListener(function callback): No matching signature.`);
    }
    this.browser.gate(this.name);
    if (this.regs.some((r) => r.fn === callback)) return;
    this.regs.push({ fn: callback, context: this.browser.currentContext() });
  }

  removeListener(callback: F): void {
    this.regs = this.regs.filter((r) => r.fn !== callback);
  }

  hasListener(callback: F): boolean {
    return this.regs.some((r) => r.fn === callback);
  }

  hasListeners(): boolean {
    return this.regs.length > 0;
  }

  addRules(): never {
    throw this.browser.unsupported(`${this.name}.addRules`);
  }
  getRules(): never {
    throw this.browser.unsupported(`${this.name}.getRules`);
  }
  removeRules(): never {
    throw this.browser.unsupported(`${this.name}.removeRules`);
  }

  /** @internal Listeners registered from a given context. */
  listenersIn(pred: (context: string) => boolean): Registration[] {
    return this.regs.filter((r) => pred(r.context));
  }

  /** @internal Drop listeners registered from a context (the worker going idle). */
  dropContext(context: string): void {
    this.regs = this.regs.filter((r) => r.context !== context);
  }

  /** @internal Fire the event. Returns listener return values. */
  dispatch(...args: Parameters<F>): unknown[] {
    return this.dispatchTo(() => true, args);
  }

  /** @internal Fire to listeners whose context passes `pred`. */
  dispatchTo(pred: (context: string) => boolean, args: unknown[], onThrow?: (e: unknown) => void): unknown[] {
    this.browser.recordEvent(this.name, args);
    // A stopped service worker is woken for events it listened to; they are queued for it.
    // When queued, the woken instance gets it from the queue, not from this dispatch.
    const queued = pred(WORKER) && this.browser.worker.intercept(this.name, args);
    const out: unknown[] = [];
    for (const r of [...this.regs]) {
      if (!pred(r.context) || !this.regs.includes(r)) continue;
      if (queued && r.context === WORKER) continue;
      out.push(
        this.browser.runIn(r.context, () => {
          try {
            return r.fn(...args.map(cloneArg));
          } catch (e) {
            if (onThrow) onThrow(e);
            else this.browser.listenerError(this.name, e);
            return undefined;
          }
        }),
      );
    }
    return out;
  }
}

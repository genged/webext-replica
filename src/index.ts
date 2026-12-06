/**
 * webext-replica: an in-memory replica of the Chrome extension APIs for unit tests,
 * verified against real Chrome.
 *
 *   import { replica } from 'webext-replica';
 *
 * `replica` always refers to the current test's replica (the vitest plugin creates a
 * fresh one before each test). `globalThis.chrome` is a stable object that forwards to it,
 * so modules that captured `chrome` at import time keep working across tests.
 */
import { Replica, createReplica, type ReplicaOptions } from './control/index.js';

/**
 * The current replica lives on globalThis, not in this module: Jest loads the background
 * script in an isolated module registry (a fresh instance per test), and the copy of this
 * package that script imports must see the same replica as the test.
 */
const STATE = Symbol.for('webext-replica.current');
const store = globalThis as unknown as { [STATE]?: Replica };

/** Replace the current replica with a fresh one. The vitest and Jest setups call this before each test. */
export function resetReplica(options: ReplicaOptions = {}): Replica {
  store[STATE] = createReplica(options);
  return store[STATE];
}

export function currentReplica(): Replica {
  return (store[STATE] ??= createReplica());
}

/** The test controls. Always the current test's replica. */
export const replica: Replica = new Proxy({} as Replica, {
  get: (_t, k) => {
    const r = currentReplica();
    const v = Reflect.get(r, k, r);
    return typeof v === 'function' ? v.bind(r) : v;
  },
  has: (_t, k) => Reflect.has(currentReplica(), k),
});

const pathProxies = new Map<string, unknown>();

function resolvePath(path: string[]): unknown {
  let v: any = currentReplica().chrome;
  for (const k of path) {
    if (v === undefined || v === null) return undefined;
    v = v[k];
  }
  return v;
}

/** A proxy for `chrome.<path>` that resolves against the current replica on every access. */
function lazy(path: string[]): unknown {
  const key = path.join('.');
  const hit = pathProxies.get(key);
  if (hit) return hit;
  const p = new Proxy(
    {},
    {
      get(_t, k) {
        if (typeof k === 'symbol') return (resolvePath(path) as any)?.[k];
        const v = resolvePath([...path, k]);
        if (v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype) return lazy([...path, k]);
        if (typeof v === 'function') return v.bind(resolvePath(path));
        return v;
      },
      has: (_t, k) => k in ((resolvePath(path) as object) ?? {}),
      ownKeys: () => Reflect.ownKeys((resolvePath(path) as object) ?? {}),
      getOwnPropertyDescriptor: (_t, k) => {
        const target = resolvePath(path) as object | undefined;
        if (!target || !(k in target)) return undefined;
        return { configurable: true, enumerable: true, writable: false, value: (lazy(path) as any)[k] };
      },
    },
  );
  pathProxies.set(key, p);
  return p;
}

/** The stable fake `chrome`. Install it as `globalThis.chrome` with `installChrome()`. */
export const chrome = lazy([]) as typeof globalThis.chrome;

/** Set `globalThis.chrome` (and `globalThis.browser` is left alone: that is Firefox's). */
export function installChrome() {
  (globalThis as any).chrome = chrome;
}

export function uninstallChrome() {
  if ((globalThis as any).chrome === chrome) delete (globalThis as any).chrome;
}

export { Replica, createReplica };
export type { ReplicaOptions, SeedTab, SeedWindowOptions, SeededTab, SeededWindow, PageContext } from './control/index.js';
export { parseDuration } from './control/index.js';
export { ManifestV2Error, UnverifiedError, UnverifiedOptionsError, UnsupportedError } from './errors.js';
export { allBehaviors, statusOf, chromeVersion, type BehaviorStatus } from './status.js';
export type { Manifest } from './manifest.js';

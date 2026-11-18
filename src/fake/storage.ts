/**
 * chrome.storage: local, sync, session, managed.
 *
 * Values are converted the way Chrome's V8ValueConverter does before storing
 * (storage/serialization, storage/edge-values): undefined, functions, symbols, NaN and
 * ±Infinity are dropped from objects and become null in arrays; Dates, RegExps, Maps, Sets
 * and class instances keep only own enumerable properties; -0 becomes 0; typed arrays
 * and ArrayBuffers make set() reject.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Browser } from './browser.js';

type Area = 'local' | 'sync' | 'session' | 'managed';
type Dict = Record<string, unknown>;

const DROP = Symbol('drop');

/** V8ValueConverter::FromV8Value, approximately. */
export function convert(v: unknown, seen = new Set<object>()): unknown {
  if (v === undefined || typeof v === 'function' || typeof v === 'symbol') return DROP;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return DROP;
    return Object.is(v, -0) ? 0 : v;
  }
  if (typeof v === 'bigint') return DROP;
  if (v === null || typeof v !== 'object') return v;
  // storage/edge-values: binary values make the whole set() reject.
  if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) throw new Error('Cannot serialize value to JSON');
  if (seen.has(v)) return DROP;
  seen.add(v);
  try {
    if (Array.isArray(v)) {
      return v.map((x) => {
        const c = convert(x, seen);
        return c === DROP ? null : c;
      });
    }
    const out: Dict = {};
    for (const k of Object.keys(v)) {
      const c = convert((v as Dict)[k], seen);
      if (c !== DROP) out[k] = c;
    }
    return out;
  } finally {
    seen.delete(v);
  }
}

const utf8 = new TextEncoder();
const bytes = (s: string) => utf8.encode(s).length;
/** Size of one item: key length plus the JSON of its value (storage/bytes-in-use). */
const itemSize = (k: string, v: unknown) => bytes(k) + bytes(JSON.stringify(v));

/**
 * storage.session counts heap bytes of the stored base::Value, not JSON length
 * (storage/session-bytes): strings up to 22 bytes fit inline (0); longer strings take
 * ceil((n+1)/16)*16; each list element is 32 bytes; each dict entry is 64 bytes;
 * plus whatever the nested values and dict keys allocate.
 */
const strHeap = (str: string) => {
  const n = bytes(str);
  return n <= 22 ? 0 : Math.ceil((n + 1) / 16) * 16;
};
function heap(v: unknown): number {
  if (typeof v === 'string') return strHeap(v);
  if (Array.isArray(v)) return v.reduce<number>((n, x) => n + 32 + heap(x), 0);
  if (v && typeof v === 'object') return Object.entries(v).reduce<number>((n, [k, x]) => n + 64 + strHeap(k) + heap(x), 0);
  return 0;
}
const sessionItemSize = (k: string, v: unknown) => strHeap(k) + heap(v);

const deepEqual = (a: unknown, b: unknown) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
const sortKeys = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    const o: Dict = {};
    for (const k of Object.keys(v).sort()) o[k] = sortKeys((v as Dict)[k]);
    return o;
  }
  return v;
};
const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

export const QUOTAS = {
  sync: {
    QUOTA_BYTES: 102400,
    QUOTA_BYTES_PER_ITEM: 8192,
    MAX_ITEMS: 512,
    MAX_WRITE_OPERATIONS_PER_HOUR: 1800,
    MAX_WRITE_OPERATIONS_PER_MINUTE: 120,
    MAX_SUSTAINED_WRITE_OPERATIONS_PER_MINUTE: 1000000,
  },
  local: { QUOTA_BYTES: 10485760 },
  session: { QUOTA_BYTES: 10485760 },
};

export class StorageState {
  readonly areas: Record<Area, Map<string, unknown>> = {
    local: new Map(),
    sync: new Map(),
    session: new Map(),
    managed: new Map(),
  };
  /** Timestamps of sync writes, for the per-minute and per-hour write quotas. */
  syncWrites: number[] = [];
  sessionAccessLevel: chrome.storage.AccessLevel = 'TRUSTED_CONTEXTS' as chrome.storage.AccessLevel;
}

export function createStorageApi(b: Browser, state: StorageState) {
  const changed = (area: Area, changes: Record<string, chrome.storage.StorageChange>) => {
    if (!Object.keys(changes).length) return;
    const sorted: Record<string, chrome.storage.StorageChange> = {};
    for (const k of Object.keys(changes).sort()) sorted[k] = changes[k];
    // storage/on-changed: the area's own event fires before storage.onChanged.
    b.event(`storage.${area}.onChanged`).dispatch(sorted);
    b.event('storage.onChanged').dispatch(sorted, area);
  };

  const checkSyncRate = () => {
    const now = b.now;
    state.syncWrites = state.syncWrites.filter((t) => now - t < 3600_000);
    if (state.syncWrites.filter((t) => now - t < 60_000).length >= QUOTAS.sync.MAX_WRITE_OPERATIONS_PER_MINUTE) {
      throw new Error('This request exceeds the MAX_WRITE_OPERATIONS_PER_MINUTE quota.');
    }
    if (state.syncWrites.length >= QUOTAS.sync.MAX_WRITE_OPERATIONS_PER_HOUR) {
      throw new Error('This request exceeds the MAX_WRITE_OPERATIONS_PER_HOUR quota.');
    }
    state.syncWrites.push(now);
  };

  const totalSize = (m: Map<string, unknown>, size = itemSize) => {
    let n = 0;
    for (const [k, v] of m) n += size(k, v);
    return n;
  };

  const makeArea = (area: Area) => {
    const store = state.areas[area];
    const name = (fn: string) => `storage.${area}.${fn}`;
    const def = (fn: string, impl: (...a: any[]) => unknown) => b.api('storage', fn, impl, { owner: 'StorageArea', behavior: name(fn) });
    const readOnly = () => {
      if (area === 'managed') throw new Error('This is a read-only store.');
    };

    const obj: Record<string, unknown> = {
      get: def('get', (keys?: string | string[] | Dict | null) => {
        const out: Dict = {};
        if (keys === undefined || keys === null) {
          for (const k of [...store.keys()].sort()) out[k] = clone(store.get(k));
        } else if (typeof keys === 'string') {
          if (store.has(keys)) out[keys] = clone(store.get(keys));
        } else if (Array.isArray(keys)) {
          for (const k of keys) if (store.has(k)) out[k] = clone(store.get(k));
        } else {
          for (const [k, dflt] of Object.entries(keys)) out[k] = store.has(k) ? clone(store.get(k)) : dflt;
        }
        return out;
      }),

      getKeys: def('getKeys', () => [...store.keys()].sort()),

      getBytesInUse: def('getBytesInUse', (keys?: string | string[] | null) => {
        const list = keys === undefined || keys === null ? [...store.keys()] : typeof keys === 'string' ? [keys] : keys;
        const size = area === 'session' ? sessionItemSize : itemSize;
        let n = 0;
        for (const k of list) if (store.has(k)) n += size(k, store.get(k));
        return n;
      }),

      set: def('set', (items: Dict) => {
        readOnly();
        const next = new Map(store);
        const changes: Record<string, chrome.storage.StorageChange> = {};
        for (const k of Object.keys(items)) {
          const v = convert(items[k]);
          if (v === DROP) continue;
          if (area === 'sync' && itemSize(k, v) > QUOTAS.sync.QUOTA_BYTES_PER_ITEM) {
            throw new Error('Resource::kQuotaBytesPerItem quota exceeded');
          }
          const had = next.has(k);
          const old = next.get(k);
          next.set(k, v);
          if (!had) changes[k] = { newValue: clone(v) };
          else if (!deepEqual(old, v)) changes[k] = { oldValue: clone(old), newValue: clone(v) };
        }
        if (area === 'sync') {
          if (next.size > QUOTAS.sync.MAX_ITEMS) throw new Error('Resource::kMaxItems quota exceeded');
          if (totalSize(next) > QUOTAS.sync.QUOTA_BYTES) throw new Error('Resource::kQuotaBytes quota exceeded');
          checkSyncRate();
        }
        if (area === 'session' && totalSize(next, sessionItemSize) > QUOTAS.session.QUOTA_BYTES) {
          throw new Error('Session storage quota bytes exceeded. Values were not stored.');
        }
        if (area === 'local' && !b.hasPermission('unlimitedStorage') && totalSize(next) > QUOTAS.local.QUOTA_BYTES) {
          throw new Error('Resource::kQuotaBytes quota exceeded');
        }
        store.clear();
        for (const [k, v] of next) store.set(k, v);
        changed(area, changes);
        return undefined;
      }),

      remove: def('remove', (keys: string | string[]) => {
        readOnly();
        if (area === 'sync') checkSyncRate();
        const changes: Record<string, chrome.storage.StorageChange> = {};
        for (const k of typeof keys === 'string' ? [keys] : keys) {
          if (!store.has(k)) continue;
          changes[k] = { oldValue: clone(store.get(k)) };
          store.delete(k);
        }
        changed(area, changes);
        return undefined;
      }),

      clear: def('clear', () => {
        readOnly();
        if (area === 'sync') checkSyncRate();
        const changes: Record<string, chrome.storage.StorageChange> = {};
        for (const [k, v] of store) changes[k] = { oldValue: clone(v) };
        store.clear();
        changed(area, changes);
        return undefined;
      }),

      setAccessLevel: def('setAccessLevel', (opts: { accessLevel: chrome.storage.AccessLevel }) => {
        // storage/edge-values: Chrome accepts this on every area.
        if (area === 'session') state.sessionAccessLevel = opts.accessLevel;
        return undefined;
      }),

      onChanged: b.event(`storage.${area}.onChanged`),
    };
    if (area === 'sync') Object.assign(obj, QUOTAS.sync);
    if (area === 'local') obj.QUOTA_BYTES = QUOTAS.local.QUOTA_BYTES;
    if (area === 'session') obj.QUOTA_BYTES = QUOTAS.session.QUOTA_BYTES;
    return obj;
  };

  return {
    local: makeArea('local'),
    sync: makeArea('sync'),
    session: makeArea('session'),
    managed: makeArea('managed'),
    onChanged: b.event('storage.onChanged'),
    AccessLevel: { TRUSTED_CONTEXTS: 'TRUSTED_CONTEXTS', TRUSTED_AND_UNTRUSTED_CONTEXTS: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' },
  };
}

type JsonSchema = { type?: string; properties?: Record<string, JsonSchema>; items?: JsonSchema; additionalProperties?: JsonSchema };

/** A value against the manifest's managed_schema (Chrome's policy schema subset). */
function fitsSchema(v: unknown, s: JsonSchema | undefined): boolean {
  if (!s?.type) return true;
  switch (s.type) {
    case 'string':
      return typeof v === 'string';
    case 'integer':
      return Number.isInteger(v);
    case 'number':
      return typeof v === 'number';
    case 'boolean':
      return typeof v === 'boolean';
    case 'array':
      return Array.isArray(v) && v.every((x) => fitsSchema(x, s.items));
    case 'object':
      return !!v && typeof v === 'object' && !Array.isArray(v) && Object.entries(v).every(([k, x]) => fitsSchema(x, s.properties?.[k] ?? s.additionalProperties));
    default:
      return true;
  }
}

/**
 * An administrator sets the extension's policy (storage/managed-policy): storage.managed
 * becomes the values that fit the manifest's managed_schema (others are dropped), and
 * onChanged reports the difference, the managed area's event first.
 */
export function setManagedPolicy(b: Browser, state: StorageState, values: Record<string, unknown> | null, schema?: JsonSchema) {
  const props = schema?.properties ?? {};
  const next = new Map<string, unknown>();
  for (const [k, v] of Object.entries(values ?? {})) if (!schema || (k in props && fitsSchema(v, props[k]))) next.set(k, structuredClone(v));
  const area = state.areas.managed;
  const changes: Record<string, chrome.storage.StorageChange> = {};
  for (const k of new Set([...area.keys(), ...next.keys()])) {
    const had = area.has(k);
    const has = next.has(k);
    if (had && has && JSON.stringify(area.get(k)) === JSON.stringify(next.get(k))) continue;
    changes[k] = { ...(had ? { oldValue: area.get(k) } : {}), ...(has ? { newValue: next.get(k) } : {}) };
  }
  area.clear();
  for (const [k, v] of next) area.set(k, v);
  if (!Object.keys(changes).length) return;
  const sorted = Object.fromEntries(Object.keys(changes).sort().map((k) => [k, changes[k]]));
  b.event('storage.managed.onChanged').dispatch(sorted);
  b.event('storage.onChanged').dispatch(sorted, 'managed');
}

/** The manifest's storage.managed_schema, read from the extension's files. */
export function managedSchema(b: Browser): JsonSchema | undefined {
  const file = (b.manifest.storage as { managed_schema?: string } | undefined)?.managed_schema;
  if (!file || !b.options.extensionRoot) return undefined;
  const path = join(b.options.extensionRoot, file);
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as JsonSchema) : undefined;
}

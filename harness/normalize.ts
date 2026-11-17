/**
 * Trace normalization: shared by the recorder and the fake, so both worlds go through
 * exactly the same function before comparison.
 *
 *  - Tab and window IDs become placeholders ($tab1, $win1, ...) in order of first appearance.
 *  - Volatile fields (timestamps, values Chrome derives from the host's screen) are removed.
 *  - Output is canonical JSON: sorted keys, 2-space indent, trailing newline.
 *
 * Every rule here is a claim that a field is not observable behavior. Keep the list short
 * and documented in SPEC.md ("Normalization").
 */
import type { Json, TraceEntry } from './case.js';

type Kind = 'tab' | 'win' | 'group' | 'ext' | 'none';

/**
 * Fields dropped from Tab objects: a timestamp, and geometry that depends on the
 * host's display (headless Chrome resizes new windows after creation).
 */
export const VOLATILE_TAB_FIELDS = ['lastAccessed', 'width', 'height'] as const;
/** Geometry dropped from Window objects, for the same reason. */
export const VOLATILE_WINDOW_FIELDS = ['left', 'top', 'width', 'height'] as const;

/** Keys whose numeric value is an ID of the given kind, wherever they appear. */
const KEY_KINDS: Record<string, Kind> = {
  tabId: 'tab',
  openerTabId: 'tab',
  addedTabId: 'tab',
  removedTabId: 'tab',
  tabIds: 'tab',
  windowId: 'win',
  groupId: 'group',
  oldWindowId: 'win',
  newWindowId: 'win',
};

/** Calls whose result is a bare ID. */
const RESULT_KINDS: Record<string, Kind> = { 'tabs.group': 'group' };

/** Positional argument kinds for calls and events that take bare IDs. */
const POSITIONAL: Record<string, Kind[]> = {
  'tabs.get': ['tab'],
  'tabs.move': ['tab'],
  'tabs.remove': ['tab'],
  'tabs.update': ['tab'],
  'tabs.reload': ['tab'],
  'tabs.duplicate': ['tab'],
  'tabs.discard': ['tab'],
  'tabs.group': [],
  'tabs.ungroup': ['tab'],
  'tabs.sendMessage': ['tab'],
  'tabs.connect': ['tab'],
  'tabGroups.get': ['group'],
  'tabGroups.update': ['group'],
  'tabGroups.move': ['group'],
  'tabGroups.onRemoved': [],
  'tabs.goBack': ['tab'],
  'tabs.goForward': ['tab'],
  'tabs.getZoomSettings': ['tab'],
  'tabs.setZoomSettings': ['tab'],
  'tabs.detectLanguage': ['tab'],
  'tabs.captureVisibleTab': ['win'],
  'tabs.getZoom': ['tab'],
  'tabs.setZoom': ['tab'],
  'action.enable': ['tab'],
  'action.disable': ['tab'],
  'action.isEnabled': ['tab'],
  'windows.get': ['win'],
  'windows.remove': ['win'],
  'windows.update': ['win'],
  'tabs.onCreated': [],
  'tabs.onUpdated': ['tab'],
  'tabs.onMoved': ['tab'],
  'tabs.onRemoved': ['tab'],
  'tabs.onDetached': ['tab'],
  'tabs.onAttached': ['tab'],
  'tabs.onReplaced': ['tab', 'tab'],
  'tabs.onActivated': [],
  'tabs.onHighlighted': [],
  'windows.onRemoved': ['win'],
  'windows.onFocusChanged': ['win'],
};

/** Random UUIDs (e.g. generated notification IDs) become $uuid1, $uuid2, ... */
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g;

/** Extension IDs: 32 chars a-p. Different per install, so never compared. */
const EXT_ID = /\b[a-p]{32}\b/g;

const isTabObject = (o: Record<string, Json>) => 'index' in o && 'windowId' in o;
/** chrome.alarms.Alarm: its scheduledTime is a wall-clock timestamp. */
const isAlarmObject = (o: Record<string, Json>) => 'scheduledTime' in o && 'name' in o;

/** chrome.tabGroups.TabGroup */
const isGroupObject = (o: Record<string, Json>) => 'collapsed' in o && 'color' in o && 'id' in o;

const isWindowObject = (o: Record<string, Json>) => 'alwaysOnTop' in o || ('focused' in o && 'type' in o && 'state' in o);

export class IdMap {
  private maps = new Map<Kind, Map<number, string>>();
  map(kind: Kind, v: Json): Json {
    if (kind === 'none' || typeof v !== 'number') {
      if (Array.isArray(v)) return v.map((x) => this.map(kind, x));
      return v;
    }
    if (v < 0) return v; // TAB_ID_NONE, WINDOW_ID_NONE, WINDOW_ID_CURRENT
    let m = this.maps.get(kind);
    if (!m) this.maps.set(kind, (m = new Map()));
    let p = m.get(v);
    if (!p) m.set(v, (p = `$${kind}${m.size + 1}`));
    return p;
  }
  private docs = new Map<string, string>();
  doc(d: string): string {
    let p = this.docs.get(d);
    if (!p) this.docs.set(d, (p = `$doc${this.docs.size + 1}`));
    return p;
  }

  private uuids = new Map<string, string>();
  uuid(u: string): string {
    let p = this.uuids.get(u);
    if (!p) this.uuids.set(u, (p = `$uuid${this.uuids.size + 1}`));
    return p;
  }

  /** Placeholder for an ID already seen under any kind, or undefined. */
  known(v: number): string | undefined {
    for (const m of this.maps.values()) if (m.has(v)) return m.get(v);
    return undefined;
  }
}

function normValue(v: Json, ids: IdMap, kind: Kind = 'none'): Json {
  if (Array.isArray(v)) return v.map((x) => normValue(x, ids, kind));
  if (typeof v === 'string') return v.replace(EXT_ID, '$ext').replace(UUID, (u) => ids.uuid(u));
  if (v === null || typeof v !== 'object') return ids.map(kind, v);
  const out: Record<string, Json> = {};
  const tab = isTabObject(v);
  const win = !tab && isWindowObject(v);
  const group = !tab && !win && isGroupObject(v);
  for (const [rawKey, x] of Object.entries(v)) {
    const k = rawKey.replace(UUID, (u) => ids.uuid(u));
    if (tab && (VOLATILE_TAB_FIELDS as readonly string[]).includes(k)) continue;
    if (win && (VOLATILE_WINDOW_FIELDS as readonly string[]).includes(k)) continue;
    // webNavigation and webRequest details carry a wall-clock time and a renderer process ID.
    if ((k === 'timeStamp' || k === 'processId') && typeof x === 'number') {
      out[k] = k === 'timeStamp' ? '$time' : '$process';
      continue;
    }
    if ((k === 'parentDocumentId' || k === 'documentId') && typeof x === 'string' && /^[0-9A-F]{32}$/.test(x)) {
      out[k] = ids.doc(x);
      continue;
    }
    if (k === 'documentId' && typeof x === 'string' && /^[0-9A-F]{32}$/.test(x)) {
      out[k] = ids.doc(x);
      continue;
    }
    if (k === 'scheduledTime' && isAlarmObject(v)) {
      out[k] = '$time';
      continue;
    }
    if (k === 'id' && (tab || win || group)) {
      out[k] = ids.map(tab ? 'tab' : win ? 'win' : 'group', x);
    } else if (KEY_KINDS[k]) {
      out[k] = normValue(x, ids, KEY_KINDS[k]);
    } else {
      out[k] = normValue(x, ids);
    }
  }
  return out;
}

function normEntry(e: TraceEntry, ids: IdMap): TraceEntry {
  const out: TraceEntry = {};
  const name = e.call ?? e.event;
  if (e.call !== undefined) out.call = e.call;
  if (e.event !== undefined) out.event = e.event;
  if (e.note !== undefined) out.note = e.note;
  if (e.args) {
    const kinds = POSITIONAL[name!] ?? [];
    out.args = e.args.map((a, i) => normValue(a, ids, kinds[i] ?? 'none'));
    // alarms.create's `when` is a wall-clock timestamp.
    if (name === 'alarms.create') for (const a of out.args) if (a && typeof a === 'object' && !Array.isArray(a) && typeof a.when === 'number') a.when = '$time';
  }
  if ('result' in e) out.result = normValue(e.result ?? null, ids, RESULT_KINDS[name!] ?? 'none');
  if (e.error !== undefined) out.error = e.error
      .replace(/(id: )(\d+)/g, (m, p, n) => p + (ids.known(Number(n)) ?? n))
      // IDs elsewhere in a message ("No frame with id 7 in tab with id 614079604"): long numbers we know.
      .replace(/\b\d{6,}\b/g, (n) => ids.known(Number(n)) ?? n);
  if (e.sync) out.sync = true;
  if ('value' in e) out.value = normValue(e.value ?? null, ids);
  if (e.events) out.events = e.events.map((x) => normEntry(x, ids));
  return out;
}

/**
 * Arrays Chrome treats as sets. Measured: tabs.onHighlighted's tabIds come in a different
 * order from run to run (tabs/highlight), so they are sorted after placeholders are assigned.
 */
function sortSets(e: TraceEntry) {
  if (e.event === 'tabs.onHighlighted' && e.args?.[0] && typeof e.args[0] === 'object') {
    const info = e.args[0] as Record<string, Json>;
    if (Array.isArray(info.tabIds)) info.tabIds = [...info.tabIds].sort(byPlaceholder);
  }
  e.events?.forEach(sortSets);
}

const byPlaceholder = (a: Json, b: Json) => {
  const n = (x: Json) => (typeof x === 'string' ? Number(x.replace(/^\$[a-z]+/, '')) : Number(x));
  return n(a) - n(b);
};

/** Within each events list, regroup `names` events by tab, keeping per-tab order. */
function regroupPerTab(list: TraceEntry[], names: string[]) {
  const slots: number[] = [];
  list.forEach((e, i) => {
    if (e.event && names.includes(e.event)) slots.push(i);
    if (e.events) regroupPerTab(e.events, names);
  });
  const tabOf = (e: TraceEntry) => {
    const a = e.args?.[0];
    if (typeof a === 'string') return byPlaceholderKey(a);
    if (a && typeof a === 'object' && 'tabId' in a) return byPlaceholderKey((a as any).tabId);
    return 0;
  };
  const picked = slots.map((i) => list[i]);
  const sorted = picked.map((e, i) => ({ e, i })).sort((x, y) => tabOf(x.e) - tabOf(y.e) || x.i - y.i).map((x) => x.e);
  slots.forEach((slot, k) => (list[slot] = sorted[k]));
}

const byPlaceholderKey = (x: Json) => (typeof x === 'string' ? Number(x.replace(/^\$[a-z]+/, '')) : Number(x));

export interface NormalizeOptions {
  ordering?: { perTab?: string[] };
}

export function normalizeTrace(trace: TraceEntry[], opts: NormalizeOptions = {}): TraceEntry[] {
  const ids = new IdMap();
  const out = trace.map((e) => normEntry(e, ids));
  out.forEach(sortSets);
  if (opts.ordering?.perTab?.length) {
    regroupPerTab(out, opts.ordering.perTab);
    for (const e of out) if (e.events) regroupPerTab(e.events, opts.ordering.perTab);
  }
  return out;
}

export function canonicalJson(value: unknown): string {
  const sort = (v: any): any => {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === 'object') {
      const o: Record<string, any> = {};
      for (const k of Object.keys(v).sort()) o[k] = sort(v[k]);
      return o;
    }
    return v;
  };
  return JSON.stringify(sort(value), null, 2) + '\n';
}

export interface Recording {
  case: string;
  chrome: string;
  trace: TraceEntry[];
}

export function recordingFile(name: string, chromeVersion: string, trace: TraceEntry[], opts: NormalizeOptions = {}): string {
  return canonicalJson({ case: name, chrome: chromeVersion, trace: normalizeTrace(trace, opts) });
}

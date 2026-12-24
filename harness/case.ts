/**
 * The case harness. A case is written once and runs in two worlds:
 *
 *   - the recorder: inside the recorder extension's service worker in real Chrome
 *   - the fake:    in Node, against webext-replica
 *
 * The harness wraps `chrome` in a recording proxy. Every API call made through it
 * becomes a trace entry `{ call, args, result | error }`. Events from `t.listen`-ed
 * emitters that fire while a call is in flight (or until the world settles after it)
 * are attached to that call as `events: [...]`. That grouping is the ordering rule:
 * the order of events among themselves is a firm guarantee, but whether an event
 * arrives just before or just after the call's promise resolves is not.
 */

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export interface TraceEntry {
  call?: string;
  args?: Json[];
  result?: Json;
  error?: string;
  /** Error was thrown synchronously by the binding (argument validation) rather than rejected. */
  sync?: boolean;
  event?: string;
  events?: TraceEntry[];
  note?: string;
  value?: Json;
}

export interface CaseOptions {
  /**
   * Behaviors this case verifies without calling or listening to them directly, e.g. the
   * onMessage listener in the responder page. Calls and listened events count automatically.
   */
  covers?: string[];
  /**
   * Options this case tests in calls the trace doesn't hold (t.quiet, a 'gesture' HostAction),
   * by function, named as `npm run options` prints them. Only for calls that succeed and
   * whose outcome the case records. Recorded calls count automatically.
   */
  coversOptions?: Record<string, string[]>;
  /**
   * Which recorder extension runs the case. 'full' holds tabs, storage and alarms.
   * 'minimal' holds only storage and a host permission for http://a.test/*. 'packed' holds
   * storage, alarms and declarativeNetRequest, and is really installed: packed to a .crx,
   * force-installed by policy from the recorder's update server, on a new profile each run.
   * Only it survives a browser restart, can reload itself and receive updates.
   */
  extension?: 'full' | 'minimal' | 'packed';
  /**
   * Turn on "Allow User Scripts" for the extension during the case (chrome.userScripts is
   * hidden until the user does). The recorder flips the toggle through chrome://extensions.
   */
  userScripts?: boolean;
  /**
   * Run on a new browser profile each time (and leave a new one after): for cases that change
   * something the extension can't change back, like blocking its notifications.
   */
  freshProfile?: boolean;
  /**
   * A lifecycle case: `fn` is phase 0, then for each later phase the service worker is
   * stopped, `wake` wakes it (a new tab: its top-level tabs.onCreated listener), and the
   * phase runs in the new worker instance.
   */
  lifecycle?: { wake: LifecycleWake; phases: CaseFn[] };
  /**
   * Orderings the case does NOT guarantee. Events listed in `perTab` keep their order
   * within each tab, but events for different tabs may interleave (parallel page loads),
   * so normalization sorts them by tab.
   */
  ordering?: { perTab?: string[] };
  /** Number of runs in the recorder that must agree before a recording is written. */
  runs?: number;
}

export interface World {
  /** 'chrome' in the recorder, 'replica' in the fake. Cases must not branch on this. */
  readonly name: 'chrome' | 'replica';
  /** Wait until no listened event has arrived for a while (Chrome) or drain the task queue (fake). */
  settle(): Promise<void>;
  /** Open an extension page that runs harness/responder.ts. Returns its tab. */
  openPage(): Promise<chrome.tabs.Tab>;
  /** URL served by the recorder's local page server. The fake treats it like any other URL. */
  url(host: string, path?: string): string;
  /** Tell settle() that something happened (port events are not in the recorder's activity hooks). */
  activity?(): void;
  /** Current time: the wall clock in Chrome, the virtual clock in the fake. */
  now(): number;
  /** Let time pass: a real sleep in Chrome, advancing the virtual clock (firing alarms) in the fake. */
  wait(ms: number): Promise<void>;
  /** The details runtime.onInstalled delivered when the extension was installed. */
  installed(): Promise<unknown>;
  /** The current service worker instance (harness/worker-script.ts). */
  worker(): import('./worker-script.js').WorkerInstance;
  /**
   * Do what a person does in the browser's own UI. The recorder does it from Chrome's pages
   * (chrome://extensions, chrome://bookmarks) through Playwright; the fake through
   * replica.user. See HostAction.
   */
  host(action: HostAction): Promise<unknown>;
}

/**
 * Browser-UI actions a case can ask for (World.host). The recorder opens tabs to do most of
 * them, so a case that uses one must not listen to tab or window events. Real keyboard and
 * mouse input goes through the X server (recorder/xinput.ts): CDP input reaches a page, not
 * Chrome's shortcuts or menus (an experiment with Ctrl+T).
 */
/**
 * How a lifecycle case gets from one phase to the next: 'tab' stops the worker and wakes it
 * with a new tab; 'disableEnable' turns the extension off and on again, as the user does on
 * chrome://extensions; 'reload' has the worker call chrome.runtime.reload(); 'restart' quits
 * the browser and starts it again on the same profile. 'reload' and 'restart' need the
 * 'packed' extension: Chrome disables a --load-extension extension that reloads itself and
 * reinstalls it at every launch.
 */
export type LifecycleWake = 'tab' | 'disableEnable' | 'reload' | 'restart';

/**
 * What a 'contextMenu' host action right-clicks instead of the page itself. For the ones in the
 * page, the recorder covers the page with that element for the click: an image, a video or
 * audio player, or a frame, loading `src`; a text field; `text` selected. 'action' is the
 * extension's toolbar button (pinned), 'tab' the active tab in the tab strip.
 */
export type MenuTarget =
  | { kind: 'image' | 'video' | 'audio' | 'frame'; src: string }
  | { kind: 'editable' }
  | { kind: 'selection'; text: string }
  | { kind: 'action' }
  | { kind: 'tab' };

export type HostAction =
  | { op: 'siteAccess'; access: 'ON_CLICK' | 'ON_ALL_SITES' } // chrome://extensions: "Site access"
  | { op: 'grantHost'; origin: string } // chrome://extensions: allow one site (with site access "on click")
  | { op: 'pinAction'; pinned: boolean } // pin or unpin the toolbar button
  | { op: 'sortBookmarks'; folderId: string } // the bookmark manager's "Sort by name"
  | { op: 'gesture'; call: string; args: unknown[] } // click a button on the extension's page, which makes the call (user activation)
  | { op: 'externalMessage'; message: unknown } // another extension's worker sends runtime.sendMessage(thisExtension, message)
  | { op: 'externalConnect'; name: string; messages: unknown[] } // another extension connects, posts, and reports what came back
  | { op: 'pageScript'; tabId: number; action: 'pushState' | 'replaceState' | 'hash' | 'open'; url: string } // the page's own script
  | { op: 'setPolicy'; values: Record<string, unknown> | null } // an administrator sets the extension's policy (storage.managed); null removes it
  | { op: 'keys'; keys: string } // real key presses (XTEST) in the focused window: 'Control+Shift+y'
  | { op: 'type'; text: string } // real key presses (XTEST) typing lowercase text, digits and spaces into what has focus
  | { op: 'contextMenu'; keys: string[]; link?: string; on?: MenuTarget } // a real right-click in the focused window's page (on a link to `link`, or on `on`, if given), then keys in the menu
  | { op: 'clickNotification'; at: 'body' | { button: number } } // a real click on the notification popup
  | { op: 'notificationSettings'; choices: Array<'block' | 'allow'> } // the popup's gear, then its inline settings, then Done
  | { op: 'publishUpdate'; version: string }; // the developer publishes the 'packed' extension again, with this version, on its update server

export interface CaseContext {
  /** Record every firing of this event into the trace. Pass an event reached through the case's `chrome`. */
  /** Record an event's dispatches. Extra arguments go to addListener (webRequest's filter). */
  listen(event: chrome.events.Event<(...args: any[]) => void>, ...addListenerArgs: unknown[]): void;
  /** Record a derived value under a label. */
  record(label: string, value: unknown): void;
  /** Run setup code whose calls are not recorded. Events from listened emitters still are. */
  quiet<T>(fn: () => Promise<T>): Promise<T>;
  /** Create `n` tabs in a window, wait for each to finish loading, return them (not recorded). */
  createTabs(windowId: number, n: number, opts?: { hosts?: string[] }): Promise<chrome.tabs.Tab[]>;
  /** Create a window with one loaded page (not recorded). The window's tabs are returned in `tabs`. */
  createWindow(opts?: { host?: string }): Promise<chrome.windows.Window>;
  /** Open the recorder extension's responder page in a new window (see World.openPage). */
  openPage(): Promise<chrome.tabs.Tab>;
  /** Wait (quietly) until a tab has finished loading. Listened events are recorded. */
  waitForLoad(tabId: number): Promise<void>;
  /**
   * Record a runtime.Port: its postMessage/disconnect calls and onMessage/onDisconnect
   * events go into the trace under `label` (onDisconnect records runtime.lastError).
   */
  port(port: chrome.runtime.Port, label: string): { postMessage(message: unknown): void; disconnect(): void; port: chrome.runtime.Port };
  /** Run a call that is expected to fail. Its error is recorded by the proxy; the case continues. */
  attempt(fn: () => unknown): Promise<void>;
  /** The current service worker instance: see harness/worker-script.ts. */
  worker(): import('./worker-script.js').WorkerInstance;
  /** Do what a person does in the browser's UI (World.host). Not recorded; events it causes are. */
  host(action: HostAction): Promise<unknown>;
  /** See World.now / World.wait / World.installed. */
  now(): number;
  installed(): Promise<unknown>;
  wait(ms: number): Promise<void>;
  /** Wait for in-flight events. */
  settle(): Promise<void>;
  /** A page URL; see `World.url`. */
  url(host: string, path?: string): string;
}

export type CaseFn = (chrome: typeof globalThis.chrome, t: CaseContext) => Promise<void>;

export interface CaseDef {
  name: string;
  fn: CaseFn;
  options: CaseOptions;
}

export function defineCase(name: string, fn: CaseFn, options: CaseOptions = {}): CaseDef {
  return { name, fn, options };
}

const EVENT_PATH = Symbol.for('webext-replica.eventPath');

/** Deep-copy a value into plain JSON, the way it would cross a structured-clone boundary. */
export function toJson(value: unknown): Json {
  if (value === undefined) return null;
  // A callback argument (contextMenus.create reports errors only through one's lastError).
  // Functions inside objects are left out, as JSON.stringify does.
  if (typeof value === 'function') return '$function';
  return JSON.parse(
    JSON.stringify(value, (_k, v) => {
      if (v === undefined) return null;
      if (typeof v === 'string' && v.length > LONG_STRING) return `$string(length=${v.length},fnv=${fnv1a(v)})`;
      return v;
    }),
  ) as Json;
}

/** Strings longer than this are recorded as length + hash, so quota cases keep traces small. */
const LONG_STRING = 200;

function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function errorMessage(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) return String((e as Error).message);
  return String(e);
}

/** Paths whose calls are harness plumbing, never recorded. */
const isEventMethod = (name: string) =>
  name === 'addListener' || name === 'removeListener' || name === 'hasListener' || name === 'hasListeners';

export interface CaseRun {
  trace: TraceEntry[];
  /** Windows created by the case; the runner closes them afterwards. */
  windows: number[];
}

/** Number of phases: 1, or 1 + lifecycle phases. */
export const phaseCount = (def: CaseDef) => 1 + (def.options.lifecycle?.phases.length ?? 0);

export async function runCase(def: CaseDef, realChrome: typeof globalThis.chrome, world: World, phase = 0): Promise<CaseRun> {
  const body = phase === 0 ? def.fn : def.options.lifecycle!.phases[phase - 1];
  const trace: TraceEntry[] = [];
  const windows: number[] = [];
  let quietDepth = 0;
  /** Where events go right now: the latest call's `events`, or the top-level trace before any call. */
  let eventSink: TraceEntry[] | null = null;
  const listeners: Array<{ ev: chrome.events.Event<any>; fn: (...a: any[]) => void }> = [];

  const wrap = (target: any, path: string): any => {
    if (target === null || (typeof target !== 'object' && typeof target !== 'function')) return target;
    return new Proxy(target, {
      get(obj, prop, _recv) {
        if (prop === EVENT_PATH) return path;
        const value = Reflect.get(obj, prop, obj);
        if (typeof prop === 'symbol') return value;
        const childPath = path ? `${path}.${prop}` : prop;
        if (typeof value === 'function') {
          if (isEventMethod(prop)) return value.bind(obj);
          return (...args: any[]) => invoke(childPath, value, obj, args);
        }
        if (value && typeof value === 'object') return wrap(value, childPath);
        return value;
      },
    });
  };

  const invoke = (path: string, fn: Function, self: any, args: any[]) => {
    if (quietDepth > 0) {
      const made = fn.apply(self, args);
      // Quiet windows are closed after the case too: a leftover popup from tabs/group-window
      // shows up in windows.getAll of the cases that run later in the same Chrome.
      if (path === 'windows.create' && typeof made?.then === 'function') {
        made.then((w: chrome.windows.Window | undefined) => { if (typeof w?.id === 'number') windows.push(w.id); }, () => {});
      }
      return made;
    }
    const entry: TraceEntry = { call: path, args: args.map(toJson) as Json[] };
    trace.push(entry);
    let out: any;
    try {
      out = fn.apply(self, args);
    } catch (e) {
      entry.error = errorMessage(e);
      entry.sync = true;
      throw e;
    }
    if (out && typeof out.then === 'function') {
      const events: TraceEntry[] = [];
      entry.events = events;
      // Events belong to the most recently started call until the next call starts,
      // so a late event (a page finishing loading) lands in the same place however
      // slow the machine is.
      eventSink = events;
      return (async () => {
        try {
          const result = await out;
          entry.result = toJson(result);
          if (path === 'windows.create' && result && typeof result.id === 'number') windows.push(result.id);
          return result;
        } catch (e) {
          entry.error = errorMessage(e);
          throw e;
        } finally {
          await world.settle();
        }
      })();
    }
    entry.result = toJson(out);
    // Events that follow a synchronous call (e.g. a Port's messages after runtime.connect)
    // belong to it, until the next call starts.
    entry.events = [];
    eventSink = entry.events;
    return out;
  };

  const wrapped = wrap(realChrome, '');

  const t: CaseContext = {
    listen(ev, ...extra) {
      const path = (ev as any)[EVENT_PATH] as string | undefined;
      if (!path) throw new Error('t.listen: pass an event reached through the case\'s chrome argument');
      const fn = (...args: any[]) => {
        const e: TraceEntry = { event: path, args: args.map(toJson) as Json[] };
        (eventSink ?? trace).push(e);
      };
      (ev.addListener as (...a: unknown[]) => void)(fn, ...extra);
      listeners.push({ ev, fn });
    },
    record(label, value) {
      trace.push({ note: label, value: toJson(value) });
    },
    async quiet(fn) {
      quietDepth++;
      try {
        const r = await fn();
        await world.settle();
        return r;
      } finally {
        quietDepth--;
      }
    },
    async createWindow(opts = {}) {
      return t.quiet(async () => {
        const w = (await realChrome.windows.create({ url: world.url(opts.host ?? 'w.test') }))!;
        windows.push(w.id!);
        await waitLoaded(realChrome, w.tabs![0].id!, world);
        return (await realChrome.windows.get(w.id!, { populate: true }));
      });
    },
    async createTabs(windowId, n, opts = {}) {
      return t.quiet(async () => {
        const out: chrome.tabs.Tab[] = [];
        for (let i = 0; i < n; i++) {
          const host = opts.hosts?.[i] ?? `t${i}.test`;
          const tab = await realChrome.tabs.create({ windowId, url: world.url(host), active: false });
          await waitLoaded(realChrome, tab.id!, world);
          out.push(await realChrome.tabs.get(tab.id!));
        }
        return out;
      });
    },
    async openPage() {
      return t.quiet(async () => {
        const tab = await world.openPage();
        windows.push(tab.windowId);
        return tab;
      });
    },
    async waitForLoad(tabId) {
      await t.quiet(() => waitLoaded(realChrome, tabId, world));
    },
    port(port, label) {
      const push = (e: TraceEntry) => {
        world.activity?.();
        (eventSink ?? trace).push(e);
      };
      port.onMessage.addListener((msg: unknown) => push({ event: 'runtime.Port.onMessage', args: [label, toJson(msg)] }));
      port.onDisconnect.addListener(() => {
        push({ event: 'runtime.Port.onDisconnect', args: [label, { lastError: realChrome.runtime.lastError?.message ?? null }] });
      });
      const call = (name: 'postMessage' | 'disconnect', args: unknown[]) => {
        const entry: TraceEntry = { call: `runtime.Port.${name}`, args: [label, ...args.map(toJson)] as Json[] };
        trace.push(entry);
        try {
          (port[name] as (...a: unknown[]) => void)(...args);
          entry.result = null;
        } catch (e) {
          entry.error = errorMessage(e);
          entry.sync = true;
        }
        entry.events = [];
        eventSink = entry.events;
      };
      return { port, postMessage: (m) => call('postMessage', [m]), disconnect: () => call('disconnect', []) };
    },
    async attempt(fn) {
      try {
        await fn();
      } catch {
        // recorded by the proxy
      }
    },
    settle: () => world.settle(),
    now: () => world.now(),
    installed: () => world.installed(),
    worker: () => world.worker(),
    async host(action) {
      const r = await world.host(action);
      await world.settle();
      return r;
    },
    async wait(ms) {
      await world.wait(ms);
      await world.settle();
    },
    url: (h, p) => world.url(h, p),
  };

  try {
    await body(wrapped, t);
    await world.settle();
  } catch (e) {
    trace.push({ note: 'case threw', value: errorMessage(e) });
  } finally {
    for (const { ev, fn } of listeners) ev.removeListener(fn);
  }
  const prune = (e: TraceEntry) => {
    if (e.events && !e.events.length) delete e.events;
  };
  trace.forEach(prune);
  return { trace, windows };
}

/**
 * Wait until a tab has finished loading and stays loaded. On a slow machine Chrome loads the
 * New Tab page a second time right after the first load completes (tabs/default-urls was
 * unstable on GitHub's runners: a tabs.get just after one 'complete' reading saw 'loading'),
 * so one reading isn't enough: require several in a row, settling in between.
 */
async function waitLoaded(c: typeof chrome, tabId: number, world: World) {
  let streak = 0;
  for (let i = 0; i < 300; i++) {
    const tab = await c.tabs.get(tabId);
    streak = tab.status === 'complete' && !tab.pendingUrl ? streak + 1 : 0;
    if (streak >= 5) return;
    await world.settle();
  }
  throw new Error(`tab ${tabId} did not finish loading`);
}

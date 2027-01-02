/**
 * The in-memory browser: all state behind the fake `chrome` object.
 *
 * One Browser is created per test (the vitest plugin does this in beforeEach).
 * `browser.chrome` is what extension code sees; `createControls(browser)` is `replica`.
 */
import { FakeEvent } from './events.js';
import { fail, signature, validate } from './schema.js';
import { schemas } from '../generated/schemas.js';
import { statusOf, type BehaviorStatus } from '../status.js';
import { UnsupportedError, UnverifiedError, UnverifiedOptionsError } from '../errors.js';
import { functionSchema, optionAndParents, optionsIn, paths, shortName, type FunctionSchema } from './options.js';
import { untestedOptions } from '../generated/untested-options.js';
import { ignoredOptions } from './ignored-options.js';
import { ContextTracker } from './context.js';
import { WorkerHost } from './worker.js';
import { ContentScripts } from './content.js';
import { closePortsOf } from './ports.js';
import type { Manifest } from '../manifest.js';

export interface TabState {
  id: number;
  windowId: number;
  url: string;
  pendingUrl?: string;
  title: string;
  status: 'loading' | 'complete' | 'unloaded';
  pinned: boolean;
  highlighted: boolean;
  openerTabId?: number;
  muted: boolean;
  mutedReason?: 'user' | 'capture' | 'extension';
  audible: boolean;
  discarded: boolean;
  autoDiscardable: boolean;
  frozen: boolean;
  favIconUrl?: string;
  lastAccessed: number;
  /** Zoom factor and settings (tabs/discard-history-zoom). */
  zoom?: number;
  zoomSettings?: { mode: string; scope: string };
  /**
   * Session history. Per entry: whether the user made the navigation to it, whether its page
   * got user activation (a key press), and whether Back and Forward skip it (tabs/go-back-forward).
   */
  history?: { entries: Array<{ url: string; user: boolean; activated?: boolean; skip?: boolean }>; index: number };
  /** Tab group (-1 for none). */
  groupId?: number;
  /** The current document's ID (a new one per navigation). */
  documentId?: string;
  /** The split view the tab is in (tabs.createSplit), or -1. */
  splitViewId?: number;
  /** The network error of the last load, if it failed. */
  navError?: string;
  /** Language tabs.detectLanguage reports ('und' when the page has no text). */
  language?: string;
  /** Load in progress: commits on the next network task. */
  /**
   * The load in progress. `committed`: its document replaced the old one. `idle`: injections
   * waiting for that document to finish loading (scripting/inject-immediately).
   */
  loading?: { url: string; reload: boolean; committed?: boolean; idle?: Array<() => void> };
}

export interface WindowState {
  id: number;
  tabs: number[];
  activeTabId?: number;
  focused: boolean;
  type: string;
  state: string;
  alwaysOnTop: boolean;
  left: number;
  top: number;
  width: number;
  height: number;
}

/** What a downloaded URL answers (BrowserOptions.downloads). Measured by downloads/query-states. */
export interface DownloadFixture {
  body: string;
  mime: string;
  /** Where the URL redirects to. */
  finalUrl?: string;
  /** Send only this many bytes: the download stays in progress. */
  stallAfter?: number;
  /** The download fails before its body arrives (an HTTP error), with this reason. */
  error?: 'SERVER_UNAUTHORIZED' | 'SERVER_FORBIDDEN' | 'SERVER_BAD_CONTENT' | 'SERVER_FAILED';
  /** Chrome finds the file dangerous: it stays in progress until the user keeps it. */
  danger?: 'file';
}

export interface BrowserOptions {
  manifest?: Manifest;
  /** Behaviors allowed even though their SPEC.md status is not verified. '*' allows all. */
  allowUnverified?: string[] | '*';
  /**
   * The extension's directory, to check files the API loads (action.setIcon({path})).
   * Without it, any path is assumed to exist.
   */
  extensionRoot?: string;
  /**
   * Hosts whose page loads fail (the replica's stand-in for an unreachable server), with
   * the network error Chrome would report. The recorder fails fail.test with net::ERR_EMPTY_RESPONSE.
   */
  failingHosts?: Record<string, string>;
  /** The extension's messages per locale (otherwise read from extensionRoot/_locales). */
  messages?: Record<string, Record<string, { message: string; placeholders?: Record<string, { content: string }> }>>;
  /** The browser's UI language. Default 'en-US'. */
  uiLocale?: string;
  /** @internal Where behavior statuses come from (default: SPEC.md's table). Tests of the gate replace it. */
  statusOf?: (behavior: string) => BehaviorStatus | undefined;
  /** @internal Untested options by function (default: untested-options.json). Tests of the option check replace it. */
  untestedOptions?: Readonly<Record<string, readonly string[]>>;
  /** @internal Options the replica ignores (default: ignored-options.ts). Tests of the option check replace it. */
  ignoredOptions?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** Hosts that answer 401 until a webRequest.onAuthRequired listener gives credentials. */
  authHosts?: Record<string, { realm: string; scheme?: string; username?: string; password?: string }>;
  /** Static DNR rules by ruleset id, when the extension's files aren't on disk. */
  staticRules?: Record<string, unknown[]>;
  /** Whether the user allowed the extension file:// URLs (extension.isAllowedFileSchemeAccess). Default true, as for an unpacked extension. */
  fileSchemeAccess?: boolean;
  /** Where chrome.downloads saves files. Default '/home/user/Downloads'. */
  downloadsDir?: string;
  /** What the fake's server answers to downloads, by URL (default: a small HTML page). */
  downloads?: Record<string, DownloadFixture>;
  /** userScripts is only available once the user allows it (developer mode). Default false. */
  userScriptsEnabled?: boolean;
  /** Extension ID. Default: a fixed 32-character ID. */
  extensionId?: string;
  /**
   * Other extensions installed in the browser (chrome.management): IDs are 32 letters a-p,
   * distinct, and not this extension's. `enabled` defaults to true.
   */
  extensions?: Array<{ id: string; manifest: Manifest; enabled?: boolean }>;
}

/** Timers captured at load, so vi.useFakeTimers() in a test cannot freeze the fake. */
const realSetTimeout = globalThis.setTimeout.bind(globalThis);

/** The context the replica's own calls run in (setup, replica.* controls): the checks below skip it. */
export const BROWSER = 'browser';

/** A function's untested and ignored options, for Browser.checkOptions. */
interface OptionCheck {
  f: FunctionSchema;
  untested: ReadonlySet<string>;
  ignored: Readonly<Record<string, string>>;
  /** Where in a call those options can be (options.ts `paths`): the rest isn't looked at. */
  within: ReadonlySet<string>;
}

/**
 * Opt-in names that differ from `function:option`. A dynamic rule's regex needs the same
 * opt-in as Chrome's 2KB limit on regexes does (network.ts), so one name allows both.
 */
function optInAlias(key: string, option: string): string | undefined {
  if (key.startsWith('declarativeNetRequest.') && /(^|\.)condition\.regexFilter$/.test(option)) return 'declarativeNetRequest.regexFilter';
  return undefined;
}
const macrotask = () => new Promise<void>((r) => realSetTimeout(r, 0));

export class Browser {
  readonly options: BrowserOptions;
  readonly extensionId: string;
  /** The browser UI language (i18n.getUILanguage, runtime.getManifest().current_locale). */
  get uiLocale(): string {
    return this.options.uiLocale ?? 'en-US';
  }
  /** runtime.dynamicId: a per-session ID. */
  readonly dynamicId = crypto.randomUUID();
  manifest: Manifest;
  readonly granted = new Set<string>();
  readonly grantedOrigins = new Set<string>();

  /** Tab, window and group IDs. Chrome's are large; starting high keeps small numbers (frame 7) from looking like IDs. */
  nextId = 1_000_000;
  readonly windows = new Map<number, WindowState>();
  readonly tabs = new Map<number, TabState>();
  /** Window that most recently had focus, for currentWindow / lastFocusedWindow. */
  lastFocusedWindowId = -1;
  /** Windows in the order they took focus, oldest first (windows/window-types). */
  focusHistory: number[] = [];
  /** Focus is in a window the extension can't see: an incognito one (windows/create-incognito). */
  hiddenFocus = false;

  /** Virtual time for alarms and timestamps (ms since epoch). */
  now = Date.UTC(2026, 0, 1);

  private pendingNetwork = 0;
  private events = new Map<string, FakeEvent>();
  readonly contexts = new ContextTracker();
  readonly eventLog: Array<{ event: string; args: unknown[] }> = [];
  readonly listenerErrors: Array<{ event: string; error: unknown }> = [];

  chrome!: typeof chrome;
  readonly worker: WorkerHost;
  readonly content: ContentScripts;
  /** Removes tab groups that lost their last tab (set by tabgroups.ts). */
  groupPrune?: () => void;
  /** Set by buildChrome. */
  strip!: import('./tabs.js').TabStrip;
  /** Open runtime.Port ends (src/fake/ports.ts). */
  readonly ports = new Set<import('./ports.js').FakePort>();
  /** Times of recent tabs.captureVisibleTab calls (2 per second, tabs/capture-language). */
  captureTimes: number[] = [];
  /** The update channel: runtime.requestUpdateCheck, replica.publishUpdate (worker.ts). */
  readonly updates: import('./worker.js').UpdateState = { checks: 0 };
  /** The state a reload or a browser restart clears (set by buildChrome). */
  lifecycle?: import('./worker.js').LifecycleParts;
  /** runtime.getContexts' contextId for the service worker. */
  workerContextId = crypto.randomUUID();
  uninstallUrl = '';
  /**
   * permissions.addHostAccessRequest state, by tab ID: the site it is for, the request (with
   * its pattern, if it has one) and when the extension last changed it (permissions.ts).
   */
  readonly hostAccessRequests = new Map<number, { origin: string; request?: { pattern?: string }; changed?: number }>();
  /** Extension pages shown in a tab: context -> the tab and document (their sender carries them). */
  readonly pageTabs = new Map<string, { tabId: number; documentId: string }>();
  /** Loaders for extension pages by path (offscreen documents), like content script loaders. */
  readonly pageLoaders = new Map<string, () => unknown>();
  /** Called when a tab's navigation commits (history visits). */
  /** declarativeNetRequest rules, consulted by page loads. */
  rules?: import('./network.js').RuleState;
  /** The bookmark manager's "Sort by name" for a folder (bookmarks.ts installs it). */
  sortBookmarks?: (folderId: string) => void;
  /** Idle detection (src/fake/profile.ts IdleMonitor); replica.user.setIdleState drives it. */
  idle?: import('./profile.js').IdleMonitor;
  management?: import('./management.js').ExtensionRegistry;
  /** Hooks into profile data for chrome.browsingData (set by the cookies, history and downloads APIs). */
  cookieStore?: { removeWhere(pred: (c: { domain: string; created: number }) => boolean): void };
  historyStore?: { removeSince(since: number): void };
  omnibox?: import('./omnibox.js').Omnibox;
  readingList?: import('./readinglist.js').ReadingList;
  contentSettings?: import('./contentsettings.js').ContentSettingsState;
  downloadStore?: { eraseSince(since: number): void };
  /** The most visited sites (replica.seed.topSites); unset: Chrome's prepopulated list. */
  topSites?: chrome.topSites.MostVisitedURL[];
  /** The user turned the extension off (replica.user.disableExtension). */
  disabled = false;
  /** Called after virtual time moves (advanceClock). */
  readonly clockHooks: Array<() => void> = [];
  readonly commitHooks: Array<(t: TabState) => void> = [];
  /** Run for every new document in a tab, also the error page of a failed load (action/disable-tab). */
  readonly documentHooks: Array<(t: TabState) => void> = [];
  /** Called when a tab is closed on its own, not with its window (sessions). */
  readonly closeHooks: Array<(t: TabState, windowId: number, index: number) => void> = [];
  /** Called when windows.remove closes a window, with its tabs, before they are removed (sessions). */
  readonly windowCloseHooks: Array<(tabs: TabState[]) => void> = [];
  /** Run when a window's active tab changes (tabs.onActivated). */
  readonly activateHooks: Array<(tabId: number, windowId: number) => void> = [];
  /** The open offscreen document, if any. */
  offscreen?: { url: string; documentId: string; reasons: string[] };
  /**
   * Side panels by window (sidePanel.open): the page each shows and its document; the window's
   * own has no tabId. `replaced`: a tab's panel opened in place of the window's, which stays loaded.
   * `closing`: sidePanel.close was called for it while another one was `shown`.
   */
  readonly sidePanels = new Map<number, Array<{ path: string; documentId: string; tabId?: number; shown?: boolean; replaced?: boolean; closing?: boolean }>>();
  /** The popup action.openPopup() opened, with the window it belongs to. */
  popup?: { url: string; windowId: number; documentId: string };
  /** Message channels waiting for a response from these contexts. */
  readonly openChannels = new Set<{ waiting: Set<string>; close: () => void }>();

  /** A context went away: close channels that only it could still answer. */
  contextGone(context: string) {
    closePortsOf(this, context);
    for (const ch of [...this.openChannels]) {
      if (!ch.waiting.delete(context)) continue;
      if (!ch.waiting.size) {
        this.openChannels.delete(ch);
        ch.close();
      }
    }
  }

  constructor(options: BrowserOptions = {}) {
    this.options = options;
    this.manifest = options.manifest ?? { manifest_version: 3, name: 'extension', version: '0.0.0' };
    this.extensionId = options.extensionId ?? 'abcdefghijklmnopabcdefghijklmnop';
    this.worker = new WorkerHost(this);
    this.content = new ContentScripts(this);
    for (const p of this.manifest.permissions ?? []) (isOrigin(p) ? this.grantedOrigins : this.granted).add(p);
    for (const o of this.manifest.host_permissions ?? []) this.grantedOrigins.add(o);
    if (!options.manifest) {
      // No manifest: behave like an extension that holds every permission the fake knows.
      for (const p of ['tabs', 'storage', 'unlimitedStorage', 'alarms', 'notifications']) this.granted.add(p);
      this.grantedOrigins.add('<all_urls>');
    }
  }

  // ---------------------------------------------------------------- ids, events

  id(): number {
    return this.nextId++;
  }

  event<F extends (...a: any[]) => any>(name: string): FakeEvent<F> {
    let ev = this.events.get(name);
    if (!ev) this.events.set(name, (ev = new FakeEvent(this, name)));
    return ev as FakeEvent<F>;
  }

  allEvents(): FakeEvent[] {
    return [...this.events.values()];
  }

  recordEvent(event: string, args: unknown[]) {
    this.eventLog.push({ event, args: args.filter((a) => typeof a !== 'function').map((a) => JSON.parse(JSON.stringify(a ?? null))) });
    if (event === 'tabs.onActivated') {
      const { tabId, windowId } = args[0] as { tabId: number; windowId: number };
      for (const hook of this.activateHooks) hook(tabId, windowId);
    }
  }

  listenerError(event: string, error: unknown) {
    this.listenerErrors.push({ event, error });
  }

  // ---------------------------------------------------------------- contexts

  currentContext(): string {
    return this.contexts.current();
  }

  runIn<T>(context: string, fn: () => T): T {
    return this.contexts.run(context, fn);
  }

  // ---------------------------------------------------------------- scheduling

  /**
   * Work that happens "later" in the browser, like a page finishing loading.
   * It runs on a real macrotask; `settle()` waits for all of it.
   */
  network(fn: () => void) {
    this.pendingNetwork++;
    realSetTimeout(() => {
      this.pendingNetwork--;
      try {
        fn();
      } catch (e) {
        this.listenerError('(browser task)', e);
      }
    }, 0);
  }

  /** Count an in-flight promise as pending browser work until it settles. */
  track(p: Promise<unknown>) {
    this.pendingNetwork++;
    p.then(
      () => this.pendingNetwork--,
      (e) => {
        this.pendingNetwork--;
        this.listenerError('(browser task)', e);
      },
    );
  }

  /** Resolve once no browser work is pending and listener chains have run. */
  async settle(): Promise<void> {
    for (let quiet = 0; quiet < 3; ) {
      await macrotask();
      if (this.pendingNetwork > 0) quiet = 0;
      else quiet++;
    }
  }

  // ---------------------------------------------------------------- permissions

  hasPermission(p: string): boolean {
    return this.granted.has(p);
  }

  /** Whether host permissions cover a URL (match patterns, '<all_urls>'). */
  hasHostAccess(url: string): boolean {
    for (const pattern of this.grantedOrigins) if (matchPattern(pattern, url)) return true;
    return false;
  }

  // ---------------------------------------------------------------- verification

  /**
   * Calls the replica blocked (UnverifiedError, UnsupportedError), in order, including ones the
   * code under test caught. The Vitest and Jest setups fail a test that leaves any here
   * (replica.takeBlocked() takes them, for a test that expects one).
   */
  readonly blocked: Error[] = [];

  private block<E extends Error>(e: E): E {
    this.blocked.push(e);
    return e;
  }

  /** Throw unless `behavior` is verified or explicitly allowed. */
  gate(behavior: string) {
    const status = (this.options.statusOf ?? statusOf)(behavior);
    if (status === 'verified') return;
    if (this.allowed(behavior) || this.currentContext() === BROWSER) return;
    if (status === 'unsupported' || status === undefined) throw this.unsupported(behavior);
    throw this.block(new UnverifiedError(behavior, status));
  }

  /** Throw unless an option of a verified function, which the fake only partly models, is allowed. */
  gateOption(option: string, reason: string) {
    if (this.allowed(option) || this.currentContext() === BROWSER) return;
    throw this.block(new UnverifiedError(option, 'unverified', undefined, reason));
  }

  /**
   * Whether allowUnverified allows a behavior: its exact name, its namespace ('downloads' or
   * 'downloads.*'), '*', or, for an option ('windows.create:width'), the function's name.
   */
  allowed(behavior: string): boolean {
    const a = this.options.allowUnverified;
    if (a === '*') return true;
    if (!a) return false;
    const ns = behavior.split('.')[0];
    const colon = behavior.indexOf(':');
    return a.includes(behavior) || a.includes(ns) || a.includes(`${ns}.*`) || (colon !== -1 && a.includes(behavior.slice(0, colon)));
  }

  private optionChecks = new Map<string, OptionCheck | undefined>();

  private optionCheck(behavior: string): OptionCheck | undefined {
    if (!this.optionChecks.has(behavior)) {
      const f = functionSchema(behavior);
      const untested = f && (this.options.untestedOptions ?? untestedOptions)[f.key];
      const ignored = f && (this.options.ignoredOptions ?? ignoredOptions)[f.key];
      this.optionChecks.set(behavior, f && (untested || ignored) ? { f, untested: new Set(untested ?? []), ignored: ignored ?? {}, within: paths([...(untested ?? []), ...Object.keys(ignored ?? {})]) } : undefined);
    }
    return this.optionChecks.get(behavior);
  }

  /** The name that allows an option: 'windows.create:width'. */
  optInName(behavior: string, f: FunctionSchema, option: string): string {
    return optInAlias(f.key, option) ?? `${behavior}:${shortName(f, option)}`;
  }

  /**
   * Throw before a call does anything if it uses an option no recording uses
   * (untested-options.json), unless allowUnverified allows it, or one the replica is known to
   * ignore (ignored-options.ts), whatever allowUnverified says. `values` has one entry per
   * schema parameter, after Chrome's argument validation. Rules: src/fake/options.ts.
   */
  checkOptions(behavior: string, values: readonly unknown[]) {
    const check = this.optionCheck(behavior);
    if (!check || this.currentContext() === BROWSER) return;
    // Allowed as a whole: only an ignored option could fail.
    if (this.allowed(behavior) && !Object.keys(check.ignored).length) return;
    const used = optionsIn(check.f, values, undefined, check.within);
    for (const o of used) {
      for (const at of optionAndParents(o)) {
        const reason = check.ignored[at];
        if (reason) throw this.unsupported(`${behavior}:${shortName(check.f, at)}`, reason);
      }
    }
    const gaps = [...used].filter((o) => check.untested.has(o));
    if (!gaps.length) return;
    const gapSet = new Set(gaps);
    // Name the outermost untested option: allowing it allows what is inside it.
    const outer = gaps.filter((o) => !optionAndParents(o).slice(1).some((p) => gapSet.has(p)));
    const names = [...new Set(outer.filter((o) => !this.optionAllowed(behavior, check.f, o)).map((o) => this.optInName(behavior, check.f, o)))];
    if (names.length) throw this.block(new UnverifiedOptionsError(behavior, names));
  }

  /** Whether allowUnverified allows this option: by its name, an option it is inside, or the function's. */
  private optionAllowed(behavior: string, f: FunctionSchema, option: string): boolean {
    if (this.allowed(behavior)) return true;
    for (const at of optionAndParents(option)) {
      const alias = optInAlias(f.key, at);
      if (alias && this.allowed(alias)) return true;
      // The short name the error gives, and the full path `npm run options` prints.
      if (this.allowed(`${behavior}:${shortName(f, at)}`) || this.allowed(`${behavior}:${at}`) || this.allowed(`${behavior}:${at.replaceAll('[]', '')}`)) return true;
    }
    return false;
  }

  unsupported(behavior: string, reason?: string): UnsupportedError {
    return this.block(new UnsupportedError(behavior, reason));
  }

  status(behavior: string): BehaviorStatus | undefined {
    return statusOf(behavior);
  }

  // ---------------------------------------------------------------- API plumbing

  lastError: { message: string } | undefined;

  /**
   * Define a schema-validated, promise-or-callback API function.
   * `impl` receives the validated arguments (one per schema parameter). `refuse` checks them
   * further before the call starts: a message it returns is thrown like a schema error.
   */
  api(ns: string, fn: string, impl: (...args: any[]) => unknown, opts: { owner?: string; displayOwner?: boolean; behavior?: string; sync?: boolean; refuse?: (...args: any[]) => string | undefined } = {}) {
    const sig = signature(ns, fn, opts.owner, opts.displayOwner);
    const behavior = opts.behavior ?? sig.qualified;
    const browser = this;
    const f = function (this: unknown, ...raw: unknown[]) {
      browser.gate(behavior);
      const { args, callback } = validate(sig, raw);
      const refused = opts.refuse?.(...args);
      if (refused !== undefined) fail(sig, refused);
      browser.checkOptions(behavior, args);
      if (opts.sync || !sig.async) return impl(...args);
      const context = browser.currentContext();
      const p = (async () => {
        await null;
        return impl(...args);
      })();
      if (callback) {
        p.then(
          (r) => browser.runIn(context, () => callback(r)),
          (e: Error) =>
            browser.runIn(context, () => {
              browser.lastError = { message: e.message };
              try {
                callback();
              } finally {
                browser.lastError = undefined;
              }
            }),
        );
        return undefined;
      }
      return p;
    };
    Object.defineProperty(f, 'name', { value: fn });
    return f;
  }

  /**
   * api() when Chromium's schema for the function is vendored (argument validation),
   * plain() until it is.
   */
  apiOr(ns: string, fn: string, impl: (...args: any[]) => unknown, opts: { sync?: boolean } = {}) {
    const has = (schemas[ns]?.functions ?? []).some((f: { name: string }) => f.name === fn);
    if (has) return this.api(ns, fn, impl, opts);
    if (opts.sync) {
      const browser = this;
      const f = (...raw: unknown[]) => {
        browser.gate(`${ns}.${fn}`);
        return impl(...raw);
      };
      return f;
    }
    return this.plain(`${ns}.${fn}`, impl);
  }

  /**
   * An API function for a namespace whose schema is not vendored (IDL-defined APIs
   * such as alarms). No argument validation; promise or trailing-callback style.
   */
  plain(behavior: string, impl: (...args: any[]) => unknown) {
    const browser = this;
    const f = function (...raw: unknown[]) {
      browser.gate(behavior);
      const callback = typeof raw[raw.length - 1] === 'function' ? (raw.pop() as (...a: unknown[]) => void) : undefined;
      const context = browser.currentContext();
      const p = (async () => {
        await null;
        return impl(...raw);
      })();
      if (callback) {
        p.then(
          (r) => browser.runIn(context, () => callback(r)),
          (e: Error) =>
            browser.runIn(context, () => {
              browser.lastError = { message: e.message };
              try {
                callback();
              } finally {
                browser.lastError = undefined;
              }
            }),
        );
        return undefined;
      }
      return p;
    };
    Object.defineProperty(f, 'name', { value: behavior.split('.').pop() });
    return f;
  }
}

/** @internal */
export interface PlainOpts {
  behavior: string;
}

/** Chrome extension match patterns: <all_urls>, scheme://host/path with * wildcards. */
export function matchPattern(pattern: string, url: string): boolean {
  if (pattern === '<all_urls>') return /^(https?|wss?|ftp|file|data|urn):/.test(url);
  const m = /^(\*|https?|wss?|file|ftp|urn|chrome-extension):\/\/(\*|(?:\*\.)?(?:\[[^\]]*\]|[^/*:]*))(?::(\d+|\*))?(\/.*)$/.exec(pattern);
  if (!m) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const [, scheme, host, port, path] = m;
  const uScheme = u.protocol.slice(0, -1);
  if (scheme === '*' ? !['http', 'https', 'ws', 'wss'].includes(uScheme) : scheme !== uScheme) return false;
  if (host !== '*') {
    if (host.startsWith('*.')) {
      const base = host.slice(2);
      if (u.hostname !== base && !u.hostname.endsWith('.' + base)) return false;
    } else if (u.hostname !== host) return false;
  }
  // scripting/register-injects: a port in the pattern is the URL's port, or its scheme's default.
  if (port && port !== '*' && Number(port) !== Number(u.port || DEFAULT_PORTS[uScheme])) return false;
  const re = new RegExp('^' + path.split('*').map(escapeRe).join('.*') + '$');
  return re.test(u.pathname + u.search);
}

const DEFAULT_PORTS: Record<string, number> = { http: 80, ws: 80, https: 443, wss: 443, ftp: 21 };

export const isOrigin = (p: string) => p === '<all_urls>' || p.includes('://');

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function isValidPattern(pattern: string): boolean {
  return pattern === '<all_urls>' || /^(\*|https?|wss?|file|ftp|urn|chrome-extension):\/\/(\*|\*\.[^/*]+|[^/*]*)(\/.*)$/.test(pattern);
}

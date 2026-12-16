/**
 * `replica`: the test controls real Chrome doesn't have. Tests use `chrome` for the
 * extension API and `replica` to seed state and act as the user and the browser.
 */
import { BROWSER, Browser, type BrowserOptions, type DownloadFixture, type TabState } from '../fake/browser.js';
import { buildChrome, type FakeParts } from '../fake/chrome.js';
import { NEW_TAB_URL, defaultTitle } from '../fake/tabs.js';
import { convert } from '../fake/storage.js';
import { advanceClock } from '../fake/alarms.js';
import { allowSite, grant, revoke, toPermissions } from '../fake/permissions.js';
import { clickNotification, pinAction, pressShortcut, setNotificationsBlocked } from '../fake/ui.js';
import { disableExtension, enableExtension, publishUpdate, restartBrowser } from '../fake/worker.js';
import { clickMenuItem, menuItemBlocked, type MenuClickOptions } from '../fake/menus.js';
import { managedSchema, setManagedPolicy } from '../fake/storage.js';
import { connectExternal, sendExternalMessage } from '../fake/external.js';
import { fragment, historyState, openFromPage } from '../fake/pagescript.js';
import { WORKER, pageContext } from '../fake/context.js';
import type { WorkerLoader, WorkerState } from '../fake/worker.js';
import type { ContentLoader } from '../fake/content.js';
import type { Manifest } from '../manifest.js';

export interface ReplicaOptions {
  /** The extension's manifest. Its permissions are enforced as Chrome would. Without one, all permissions are granted. */
  manifest?: Manifest;
  /** Behaviors to allow even though SPEC.md does not list them as verified. '*' allows all. */
  allowUnverified?: string[] | '*';
  /** Loads the background script. Must return a fresh module instance on each call. */
  background?: WorkerLoader;
  /**
   * Content script loaders, keyed by the js path in the manifest's content_scripts
   * (e.g. { 'content.js': () => import('./src/content') }). Each matching page load runs
   * the loader in a fresh content-script context; it must return a fresh module instance.
   */
  contentScripts?: Record<string, ContentLoader>;
  /**
   * Extension page loaders, keyed by path (e.g. { 'offscreen.html': () => import('./src/offscreen') }).
   * chrome.offscreen.createDocument runs the one for its URL in the offscreen document's context.
   */
  pages?: Record<string, () => unknown>;
  /** The extension's directory on disk: _locales for chrome.i18n, files for action.setIcon and scripting. */
  extensionRoot?: string;
  /** The extension's messages per locale, instead of reading extensionRoot/_locales. */
  messages?: BrowserOptions['messages'];
  /** The browser UI language. Default 'en-US'. */
  uiLocale?: string;
  /** Hosts whose pages fail to load, with the network error (e.g. { 'down.test': 'net::ERR_CONNECTION_REFUSED' }). */
  failingHosts?: Record<string, string>;
  /** The user turned on "Allow User Scripts" for the extension (chrome.userScripts exists only then). */
  userScriptsEnabled?: boolean;
  /** Hosts that answer 401 until a webRequest.onAuthRequired listener gives credentials. */
  authHosts?: BrowserOptions['authHosts'];
  /** Where chrome.downloads saves files. */
  downloadsDir?: string;
  /**
   * What downloaded URLs answer: { 'https://a.test/x.json': { body: '{}', mime: 'application/json' } }.
   * A URL can also redirect (finalUrl), stall (stallAfter), fail (error) or be dangerous (danger).
   */
  downloads?: Record<string, DownloadFixture>;
  /**
   * Other extensions installed in the browser, for chrome.management:
   * [{ id: 'aaaabbbbccccddddeeeeffffgggghhhh', manifest: { manifest_version: 3, name: 'Other', version: '1' } }].
   * IDs are 32 letters a-p, distinct, and not this extension's (`chrome.runtime.id`); anything else
   * throws. `enabled: false` installs one disabled. All of them, and this extension, are
   * unpacked ("development").
   */
  extensions?: BrowserOptions['extensions'];
}

export interface SeedTab {
  url?: string;
  title?: string;
  active?: boolean;
  pinned?: boolean;
  highlighted?: boolean;
  status?: 'loading' | 'complete' | 'unloaded';
  muted?: boolean;
  audible?: boolean;
  discarded?: boolean;
  favIconUrl?: string;
  /** Index into the same seed list, or an existing tab ID via `openerTabId`. */
  openerIndex?: number;
  openerTabId?: number;
}

export interface SeedWindowOptions {
  focused?: boolean;
  state?: 'normal' | 'minimized' | 'maximized' | 'fullscreen';
  type?: 'normal' | 'popup' | 'panel' | 'app';
}

export interface SeededTab {
  id: number;
  index: number;
  windowId: number;
  url: string;
  title: string;
  active: boolean;
  pinned: boolean;
}

export interface SeededWindow {
  id: number;
  focused: boolean;
  tabs: SeededTab[];
}

/** Parse '5m', '30s', '1h', '250ms', '1d' or a number of milliseconds. */
export function parseDuration(d: string | number): number {
  if (typeof d === 'number') return d;
  const m = /^\s*(\d+(?:\.\d+)?)\s*(ms|s|m|h|d)\s*$/.exec(d);
  if (!m) throw new Error(`replica.clock: cannot parse duration '${d}' (use e.g. '500ms', '30s', '5m', '1h')`);
  const n = Number(m[1]);
  return n * { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2] as 'ms']!;
}

/** A handle on an extension page context (popup, options page). */
export interface PageContext {
  readonly name: string;
  /** Run code as this page: its chrome calls and the listeners it registers belong to it. */
  run<T>(fn: () => T | Promise<T>): Promise<T>;
}

export class Replica {
  readonly browser: Browser;
  readonly parts: FakeParts;
  readonly chrome: typeof chrome;

  constructor(readonly options: ReplicaOptions = {}) {
    const bopts: BrowserOptions = {
      manifest: options.manifest,
      allowUnverified: options.allowUnverified,
      extensionRoot: options.extensionRoot,
      messages: options.messages,
      uiLocale: options.uiLocale,
      failingHosts: options.failingHosts,
      downloadsDir: options.downloadsDir,
      authHosts: options.authHosts,
      userScriptsEnabled: options.userScriptsEnabled,
      downloads: options.downloads,
      extensions: options.extensions,
    };
    this.browser = new Browser(bopts);
    const built = buildChrome(this.browser);
    this.chrome = built.chrome;
    this.parts = built.parts;
    if (options.background) this.browser.worker.register(options.background);
    for (const [js, loader] of Object.entries(options.contentScripts ?? {})) this.browser.content.register(js, loader);
    for (const [path, loader] of Object.entries(options.pages ?? {})) this.browser.pageLoaders.set(path.replace(/^\.?\//, ''), loader);
  }

  private get strip() {
    return this.parts.strip;
  }

  private seededTab(t: TabState): SeededTab {
    const w = this.browser.windows.get(t.windowId)!;
    return { id: t.id, index: w.tabs.indexOf(t.id), windowId: w.id, url: t.url, title: t.title, active: w.activeTabId === t.id, pinned: t.pinned };
  }

  private seededWindow(id: number): SeededWindow {
    const w = this.browser.windows.get(id)!;
    return { id: w.id, focused: w.focused, tabs: w.tabs.map((t) => this.seededTab(this.browser.tabs.get(t)!)) };
  }

  /**
   * Quit the browser and start it again on the same profile (runtime/startup). Windows,
   * extension pages, session storage and session DNR rules are gone; local storage and alarms
   * stay. The worker gets runtime.onStartup, then tabs.onCreated for the one New Tab page
   * the browser opens, then runtime.onExtensionLoaded({ reason: 'startup' }). An update that
   * requestUpdateCheck found is installed instead: onInstalled({ reason: 'update' }) and no
   * onStartup (runtime/update-on-restart). requestUpdateCheck's throttle starts over.
   */
  async restartBrowser(): Promise<void> {
    await this.settle();
    await restartBrowser(this.browser, this.parts, NEW_TAB_URL, defaultTitle(NEW_TAB_URL));
  }

  /**
   * Publish a new version of the extension on its update server: `changes` over the current
   * manifest, e.g. { version: '1.1' }. The extension finds it with chrome.runtime.requestUpdateCheck()
   * (runtime/update-available), which fires runtime.onUpdateAvailable, and runs it after
   * chrome.runtime.reload() or replica.restartBrowser(). Chrome's own periodic update checks are
   * not modeled, and an update that changes permissions is unsupported (not recorded).
   */
  publishUpdate(changes: Partial<Manifest> & { version: string }): void {
    publishUpdate(this.browser, { ...this.browser.manifest, ...changes });
  }

  /** Wait until pending browser work (page loads, woken workers, listener chains) is done. */
  settle(): Promise<void> {
    return this.browser.settle();
  }

  /** Every event the fake dispatched, in order. */
  events(filter?: string): Array<{ event: string; args: unknown[] }> {
    return this.browser.eventLog.filter((e) => !filter || e.event === filter || e.event.startsWith(filter + '.'));
  }

  /** Errors thrown by chrome event listeners. The vitest plugin fails the test if any remain. */
  listenerErrors() {
    return this.browser.listenerErrors;
  }

  /**
   * The calls the replica blocked so far (UnverifiedError, UnsupportedError), which it then
   * forgets. The Vitest and Jest setups fail a test that blocked a call, even when the code
   * under test caught the error. A test that expects a block takes it with this:
   *
   *   await expect(chrome.windows.create({ width: 400 })).rejects.toThrow(UnverifiedError);
   *   expect(replica.takeBlocked()).toHaveLength(1);
   */
  takeBlocked(): Error[] {
    return this.browser.blocked.splice(0);
  }

  /** Run code as an extension page (e.g. 'popup', 'options'). */
  page(name: string, opts: { gesture?: boolean } = {}): PageContext {
    const ctx = pageContext(name);
    const run = <T>(fn: () => T | Promise<T>) => this.browser.runIn(ctx, async () => await fn());
    return { name, run: opts.gesture ? (fn) => this.browser.contexts.withGesture(() => run(fn)) : run };
  }

  // ------------------------------------------------------------------ seed

  readonly seed = {
    /**
     * Create a window with tabs, already loaded, without firing events.
     * Defaults to one New Tab page. The window gets focus unless `focused: false`.
     */
    window: async (tabs: SeedTab[] = [{}], opts: SeedWindowOptions = {}): Promise<SeededWindow> => {
      const w = this.strip.newWindow({ type: opts.type ?? 'normal', state: opts.state ?? 'normal' });
      const ids: number[] = [];
      tabs.forEach((spec, i) => ids.push(this.seedTabInto(w.id, spec, i, ids).id));
      if (w.activeTabId === undefined && ids.length) {
        w.activeTabId = ids[0];
        this.browser.tabs.get(ids[0])!.highlighted = true;
      }
      if (opts.focused ?? true) this.strip.focusWindow(w, { silent: true });
      // Seeded pages are already loaded, so their content scripts are already there.
      for (const id of w.tabs) this.injectSeeded(id);
      await this.settle();
      return this.seededWindow(w.id);
    },

    /** Add a loaded tab to a window without firing events. */
    tab: async (windowId: number, spec: SeedTab = {}, index?: number): Promise<SeededTab> => {
      const w = this.strip.window(windowId);
      const t = this.seedTabInto(windowId, spec, index ?? w.tabs.length, []);
      this.injectSeeded(t.id);
      await this.settle();
      return this.seededTab(t);
    },

    /**
     * The user's most visited sites, as chrome.topSites.get() returns them (most visited
     * first). Without this, the list is Chrome's prepopulated one (the Web Store).
     */
    topSites: (sites: Array<{ url: string; title?: string }>) => {
      this.browser.topSites = sites.map((s) => ({ url: s.url, title: s.title ?? s.url }));
    },

    /** Entries already in the reading list (no events). Times default to now. */
    readingList: (entries: Array<{ url: string; title?: string; hasBeenRead?: boolean; creationTime?: number; lastUpdateTime?: number }>) => {
      const rl = this.browser.readingList!;
      for (const e of entries) {
        // The same URLs readingList.addEntry takes (readingList/basics): http and https only.
        let url: string;
        try {
          url = new URL(e.url).href;
        } catch {
          throw new Error(`replica.seed.readingList: "${e.url}" is not a valid URL`);
        }
        if (!/^https?:$/.test(new URL(url).protocol)) throw new Error(`replica.seed.readingList: "${e.url}" is not http or https; Chrome's reading list takes only those`);
        if (rl.entries.has(url)) throw new Error(`replica.seed.readingList: "${e.url}" is listed twice`);
        const created = e.creationTime ?? this.browser.now;
        rl.entries.set(url, { url, title: e.title ?? '', hasBeenRead: !!e.hasBeenRead, creationTime: created, lastUpdateTime: e.lastUpdateTime ?? created });
      }
    },

    /** Put items into storage without firing onChanged. */
    storage: async (items: Partial<Record<'local' | 'sync' | 'session' | 'managed', Record<string, unknown>>>) => {
      for (const [area, values] of Object.entries(items)) {
        const store = this.parts.storage.areas[area as 'local'];
        for (const [k, v] of Object.entries(values ?? {})) store.set(k, convert(v));
      }
    },
  };

  private injectSeeded(tabId: number) {
    const t = this.browser.tabs.get(tabId)!;
    if (t.status !== 'complete') return;
    for (const phase of ['document_start', 'document_end', 'document_idle'] as const) this.browser.content.inject(t, phase);
  }

  /** Content scripts running in a tab, as page contexts you can run code in. */
  readonly content = {
    /** Contexts of the content scripts injected into a tab. */
    contexts: (tabId: number): PageContext[] =>
      this.browser.content.contextsOf(tabId).map((ctx) => ({ name: ctx, run: async (fn) => this.browser.runIn(ctx, async () => await fn()) })),
  };

  private seedTabInto(windowId: number, spec: SeedTab, index: number, siblings: number[]): TabState {
    const w = this.strip.window(windowId);
    // Chrome canonicalizes URLs: 'https://a.com' is reported as 'https://a.com/'.
    const url = spec.url === undefined ? NEW_TAB_URL : this.strip.resolveUrl(spec.url);
    const pinned = !!spec.pinned;
    const at = Math.min(index, w.tabs.length);
    const t = this.strip.newTab(w, pinned ? Math.min(at, this.strip.pinnedCount(w)) : Math.max(at, this.strip.pinnedCount(w)), {
      url,
      title: spec.title ?? defaultTitle(url),
      pinned,
      status: spec.status ?? 'complete',
      muted: !!spec.muted,
      mutedReason: spec.muted ? 'user' : undefined,
      audible: !!spec.audible,
      discarded: !!spec.discarded,
      favIconUrl: spec.favIconUrl ?? (url === NEW_TAB_URL ? '' : undefined),
      openerTabId: spec.openerTabId ?? (spec.openerIndex !== undefined ? siblings[spec.openerIndex] : undefined),
    });
    t.history = { entries: [{ url, user: true }], index: 0 };
    if (spec.active) {
      w.activeTabId = t.id;
      for (const id of w.tabs) this.browser.tabs.get(id)!.highlighted = id === t.id;
    }
    if (spec.highlighted) t.highlighted = true;
    return t;
  }

  // ------------------------------------------------------------------ user

  readonly user = {
    /** Open a tab the way the user does (Ctrl+T, or a link when `openerTabId` is set). */
    openTab: async (opts: { url?: string; windowId?: number; active?: boolean; index?: number; openerTabId?: number } = {}) => {
      const run = () => this.chrome.tabs.create({ url: opts.url, windowId: opts.windowId, active: opts.active ?? true, index: opts.index, openerTabId: opts.openerTabId });
      const tab = await this.asBrowser(run);
      await this.settle();
      return tab;
    },
    closeTab: async (tabId: number) => {
      this.strip.removeTab(this.strip.tab(tabId), false);
      await this.settle();
    },
    closeWindow: async (windowId: number) => {
      this.strip.closeWindow(this.strip.window(windowId), true);
      await this.settle();
    },
    activateTab: async (tabId: number) => {
      this.strip.activate(this.strip.tab(tabId));
      await this.settle();
    },
    /** Drag a tab to an index, optionally into another window. */
    dragTab: async (tabId: number, to: { index: number; windowId?: number }) => {
      const t = this.strip.tab(tabId);
      if (to.windowId !== undefined && to.windowId !== t.windowId) this.strip.moveAcross(t, this.strip.window(to.windowId), to.index);
      else this.strip.moveWithin(t, to.index);
      await this.settle();
    },
    navigate: async (tabId: number, url: string) => {
      this.strip.navigate(this.strip.tab(tabId), this.strip.resolveUrl(url), 'navigate', { user: true });
      await this.settle();
    },
    reload: async (tabId: number) => {
      const t = this.strip.tab(tabId);
      this.strip.navigate(t, t.url, 'reload');
      await this.settle();
    },
    focusWindow: async (windowId: number) => {
      this.strip.focusWindow(this.strip.window(windowId));
      await this.settle();
    },
    /**
     * Click the toolbar button. With a popup set, opens it and returns its page context;
     * otherwise fires action.onClicked with the active tab of the focused window.
     */
    clickAction: async (): Promise<PageContext | undefined> => {
      const w = this.strip.resolveWindow(undefined);
      const tabId = w.activeTabId!;
      const popup = await this.asBrowser(() => this.chrome.action.getPopup({ tabId }));
      if (popup) return this.page('popup', { gesture: true });
      const enabled = await this.asBrowser(() => this.chrome.action.isEnabled(tabId));
      if (!enabled) return undefined;
      const tab = this.strip.toTab(this.browser.tabs.get(tabId)!);
      this.browser.contexts.withGesture(() => this.browser.event('action.onClicked').dispatch(tab));
      await this.settle();
      return undefined;
    },
    /** Block (or unblock) the extension's notifications from a popup's settings (onPermissionLevelChanged). */
    blockNotifications: async (blocked = true) => {
      setNotificationsBlocked(this.browser, this.parts.ui, blocked);
      await this.settle();
    },
    clickNotification: async (id: string, buttonIndex?: number) => {
      clickNotification(this.browser, id, buttonIndex);
      await this.settle();
    },
    /**
     * Click a context menu item (contextMenus.onClicked with Chrome's OnClickData; a checkbox
     * or radio item toggles first). `opts` say what was right-clicked: nothing for the page,
     * `linkUrl` for a link. Throws when Chrome wouldn't let a user click the item there
     * (contextMenus/shown, contextMenus/link): it is disabled or hidden, its
     * documentUrlPatterns don't match the page, or its contexts or targetUrlPatterns don't
     * match what was clicked.
     */
    clickMenuItem: async (menuItemId: string | number, opts: MenuClickOptions = {}) => {
      const blocked = menuItemBlocked(this.browser, this.parts.menus, this.strip, menuItemId, opts);
      if (blocked) throw new Error(`replica.user.clickMenuItem: menu item ${menuItemId} ${blocked}`);
      clickMenuItem(this.browser, this.parts.menus, this.strip, menuItemId, opts);
      await this.settle();
    },
    /** Press keys ('Ctrl+Shift+Y'): the manifest command with that shortcut runs (commands/press). */
    pressKeys: async (keys: string) => {
      if (!pressShortcut(this.browser, this.parts.ui, this.strip, keys)) throw new Error(`replica.user.pressKeys: no command in the manifest has the shortcut ${keys}`);
      await this.settle();
    },
    /** Press a manifest command's shortcut (commands.onCommand with the active tab). */
    pressCommand: async (name: string) => {
      const cmds = (this.browser.manifest.commands ?? {}) as Record<string, unknown>;
      if (!(name in cmds)) throw new Error(`replica.user.pressCommand: the manifest has no command "${name}"`);
      const w = this.strip.resolveWindow(undefined);
      const t = this.browser.tabs.get(w.activeTabId!);
      this.browser.contexts.withGesture(() => this.browser.event('commands.onCommand').dispatch(name, t && this.strip.toTab(t)));
      await this.settle();
    },
    /** Turn the extension off on chrome://extensions: the worker stops, session storage is cleared. */
    disableExtension: async () => {
      disableExtension(this.browser, this.parts.storage.areas.session);
      await this.settle();
    },
    /** ...and on: a new worker instance gets runtime.onEnabled and onExtensionLoaded({ reason: 'enable', previousVersion }). */
    enableExtension: async () => {
      await enableExtension(this.browser);
    },
    /**
     * Allow the extension a site on chrome://extensions (permissions.onAdded). As in Chrome,
     * only a site its required host permissions reach: an optional one isn't granted
     * (permissions/request-gesture). For any other, use replica.permissions.grant.
     */
    grantSite: async (origin: string) => {
      allowSite(this.browser, origin);
      await this.settle();
    },
    /** Pin or unpin the toolbar button (action.onUserSettingsChanged). */
    pinAction: async (pinned: boolean) => {
      pinAction(this.browser, this.parts.ui, pinned);
      await this.settle();
    },
    /** "Sort by name" in the bookmark manager (bookmarks.onChildrenReordered). */
    sortBookmarks: async (folderId: string) => {
      this.browser.sortBookmarks!(folderId);
      await this.settle();
    },
    /**
     * The user comes back ('active'), goes idle, or locks the screen (idle.onStateChanged).
     * Without it the user is idle once the detection interval has passed since the browser started.
     */
    setIdleState: async (state: 'active' | 'idle' | 'locked') => {
      this.browser.idle?.set(state);
      await this.settle();
    },
    /**
     * The user types into the address bar (chrome.omnibox), as recorded in omnibox/input and
     * omnibox/edges: `type('rx hello')` types the keyword, a space and the text, focusing the
     * bar first (Ctrl+L) if it isn't focused. `key('Return')` enters it ('Alt+Return' in a
     * new tab) and takes focus away; `key('Escape')` ends the session but keeps the text
     * (more typing starts a new one), a second Escape clears it; `key('Down')` moves to the
     * extension's next suggestion; `key('Shift+Delete')` deletes the selected deletable one;
     * `key('BackSpace')` edits. `focus()` starts over with an empty bar, as Ctrl+L does.
     */
    omnibox: {
      focus: async () => {
        this.browser.omnibox!.focus();
        await this.settle();
      },
      type: async (text: string) => {
        const box = this.browser.omnibox!;
        if (!(this.browser.manifest.omnibox as { keyword?: string } | undefined)?.keyword) {
          throw new Error('replica.user.omnibox: the manifest has no "omnibox": { "keyword": … }');
        }
        if (!box.focused) box.focus();
        box.type(text);
        await this.settle();
      },
      key: async (key: 'Return' | 'Alt+Return' | 'Escape' | 'Down' | 'Shift+Delete' | 'BackSpace') => {
        this.browser.omnibox!.key(key);
        await this.settle();
      },
    },
    /** Run code as if the user just clicked something (permissions.request needs this). */
    gesture: async <T>(fn: () => T | Promise<T>): Promise<T> => this.browser.contexts.withGesture(async () => await fn()),
    closeNotification: async (id: string) => {
      this.parts.ui.notifications.delete(id);
      this.browser.event('notifications.onClosed').dispatch(id, true);
      await this.settle();
    },
  };

  /** Run the replica's own calls as the browser: the verification checks skip that context (Browser.gate). */
  private async asBrowser<T>(fn: () => T | Promise<T>): Promise<T> {
    return this.browser.runIn(BROWSER, async () => await fn());
  }


  // ------------------------------------------------------------------ worker

  readonly worker = {
    /** Register the background script loader (the vitest plugin does this from `background`). */
    register: (loader: WorkerLoader) => this.browser.worker.register(loader),
    /** Start the service worker. The first start fires runtime.onInstalled. */
    start: async () => {
      await this.browser.worker.start('replica.worker.start');
      await this.settle();
    },
    /** The worker goes idle and shuts down: its listeners and globals are gone. */
    idle: async () => {
      await this.settle();
      this.browser.worker.stop();
    },
    /** The worker is killed without warning, even with work in flight. */
    crash: async () => {
      this.browser.worker.stop();
    },
    /** Start the worker again, as Chrome does when an event arrives. */
    wake: async (reason?: string) => {
      await this.browser.worker.start(reason ?? 'replica.worker.wake');
      await this.settle();
    },
    /** 'none' (never started), 'starting', 'running' or 'stopped'. */
    state: (): WorkerState => this.browser.worker.state,
    /** Run code in the worker's context (as background code). */
    run: async <T>(fn: () => T | Promise<T>): Promise<T> => this.browser.runIn(WORKER, async () => await fn()),
  };

  // ------------------------------------------------------------------ clock

  readonly clock = {
    /** Advance virtual time, firing alarms that come due. Waking the worker if needed. */
    tick: async (d: string | number) => {
      advanceClock(this.browser, this.parts.alarms, parseDuration(d));
      await this.settle();
    },
    now: () => this.browser.now,
    set: (time: number | Date) => {
      this.browser.now = typeof time === 'number' ? time : time.getTime();
    },
  };

  // ------------------------------------------------------------------ permissions

  readonly permissions = {
    grant: (perms: string[] | chrome.permissions.Permissions) => grant(this.browser, toPermissions(perms)),
    revoke: (perms: string[] | chrome.permissions.Permissions) => revoke(this.browser, toPermissions(perms)),
    /** How the simulated user answers chrome.permissions.request(). Default: deny. */
    answerPrompt: (answer: boolean | ((req: chrome.permissions.Permissions) => boolean)) => {
      this.parts.prompt.answer = answer;
    },
    /** Requests the extension made, in order. */
    requests: () => this.parts.prompt.requests,
    has: (p: string) => this.browser.hasPermission(p),
  };

  // ------------------------------------------------------------------ the administrator

  readonly admin = {
    /**
     * Set the extension's enterprise policy (chrome.storage.managed): values that don't fit the
     * manifest's storage.managed_schema are dropped, and storage.onChanged reports the change.
     * null removes the policy.
     */
    setPolicy: async (values: Record<string, unknown> | null) => {
      setManagedPolicy(this.browser, this.parts.storage, values, managedSchema(this.browser));
      await this.settle();
    },
  };

  // ------------------------------------------------------------------ page scripts

  /**
   * What the page in a tab does with its own script (the replica runs no page scripts):
   * history changes, fragment changes and window.open, with Chrome's webNavigation events.
   */
  inPage(tabId: number) {
    const t = () => this.strip.tab(tabId);
    return {
      pushState: async (url: string) => (historyState(this.browser, t(), url, false), this.settle()),
      replaceState: async (url: string) => (historyState(this.browser, t(), url, true), this.settle()),
      setHash: async (hash: string) => (fragment(this.browser, t(), hash), this.settle()),
      open: async (url: string) => {
        const tab = await openFromPage(this.browser, t(), url);
        await this.settle();
        return tab;
      },
    };
  }

  // ------------------------------------------------------------------ other extensions

  /** Another extension messaging this one (runtime.onMessageExternal / onConnectExternal). */
  readonly external = {
    /** Another extension calls runtime.sendMessage(yourId, message). Resolves with your listener's response. */
    sendMessage: async (message: unknown, opts: { extensionId?: string } = {}) => {
      const r = await sendExternalMessage(this.browser, message, opts.extensionId);
      await this.settle();
      return r;
    },
    /** Another extension calls runtime.connect(yourId, { name }). Returns its end of the port. */
    connect: (name = '', opts: { extensionId?: string } = {}) => connectExternal(this.browser, name, opts.extensionId) as unknown as chrome.runtime.Port,
  };

  // ------------------------------------------------------------------ what the user sees

  readonly notifications = {
    /** Every notification shown so far, in order. */
    shown: () => this.parts.ui.shown.map((n) => ({ id: n.id, ...n.options })),
    /** Notifications currently on screen. */
    active: () => [...this.parts.ui.notifications.entries()].map(([id, o]) => ({ id, ...o })),
  };

  /** What the toolbar button shows (reads through chrome.action, without the verification gate). */
  readonly action = {
    badgeText: (tabId?: number) => this.asBrowser(() => this.chrome.action.getBadgeText({ tabId })),
    title: (tabId?: number) => this.asBrowser(() => this.chrome.action.getTitle({ tabId })),
  };
}

/** Create a standalone replica, for use outside the vitest plugin. */
export function createReplica(options: ReplicaOptions = {}): Replica {
  return new Replica(options);
}

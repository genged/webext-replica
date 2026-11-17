/**
 * chrome.tabs and chrome.windows. Behavior notes cite the cases that measured them.
 */
import { Browser, isValidPattern, matchPattern, type TabState, type WindowState } from './browser.js';

export const TAB_WIDTH = 1280;
export const TAB_HEIGHT = 633;
export const WINDOW_WIDTH = 1280;
export const WINDOW_HEIGHT = 720;
export const NEW_TAB_URL = 'chrome://newtab/';

/** The title Chrome shows for a page with no <title> (tabs/on-updated-load, tabs/default-urls). */
export function defaultTitle(url: string): string {
  if (url === NEW_TAB_URL) return 'New Tab';
  try {
    const u = new URL(url);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      const rest = url.slice(u.protocol.length + 2);
      return u.pathname === '/' && !u.search && !u.hash && rest.endsWith('/') ? rest.slice(0, -1) : rest;
    }
  } catch {
    // fall through
  }
  return url;
}

export class TabStrip {
  constructor(private b: Browser) {}

  // ------------------------------------------------------------ lookups

  tab(id: number): TabState {
    const t = this.b.tabs.get(id);
    if (!t) throw new Error(`No tab with id: ${id}.`);
    return t;
  }

  window(id: number): WindowState {
    const w = this.b.windows.get(id);
    if (!w) throw new Error(`No window with id: ${id}.`);
    return w;
  }

  /** Resolve WINDOW_ID_CURRENT / undefined to the current window. */
  resolveWindow(id: number | undefined): WindowState {
    if (id === undefined || id === -2) {
      const w = this.b.windows.get(this.b.lastFocusedWindowId) ?? [...this.b.windows.values()][0];
      if (!w) throw new Error('No current window');
      return w;
    }
    return this.window(id);
  }

  indexOf(t: TabState): number {
    return this.window(t.windowId).tabs.indexOf(t.id);
  }

  pinnedCount(w: WindowState): number {
    return w.tabs.filter((id) => this.b.tabs.get(id)!.pinned).length;
  }

  // ------------------------------------------------------------ serialization

  toTab(t: TabState): chrome.tabs.Tab {
    const w = this.window(t.windowId);
    const out: chrome.tabs.Tab = {
      active: w.activeTabId === t.id,
      audible: t.audible,
      autoDiscardable: t.autoDiscardable,
      discarded: t.discarded,
      frozen: t.frozen,
      groupId: -1,
      height: TAB_HEIGHT,
      highlighted: t.highlighted,
      id: t.id,
      incognito: false,
      index: w.tabs.indexOf(t.id),
      lastAccessed: t.lastAccessed,
      mutedInfo: t.muted ? { muted: true, reason: t.mutedReason ?? 'extension', ...(t.mutedReason === 'extension' || !t.mutedReason ? { extensionId: this.b.extensionId } : {}) } : { muted: false },
      pinned: t.pinned,
      selected: w.activeTabId === t.id,
      status: t.status,
      title: t.title,
      url: t.url,
      width: TAB_WIDTH,
      windowId: t.windowId,
    } as chrome.tabs.Tab;
    (out as any).splitViewId = -1;
    if (t.pendingUrl !== undefined) out.pendingUrl = t.pendingUrl;
    if (t.openerTabId !== undefined) out.openerTabId = t.openerTabId;
    if (t.favIconUrl !== undefined) out.favIconUrl = t.favIconUrl;
    // tabs/no-tabs-permission: url/title/favIconUrl follow access to the committed URL,
    // pendingUrl follows access to the pending one.
    if (!this.canSeeUrl(t)) {
      delete out.url;
      delete out.title;
      delete out.favIconUrl;
    }
    if (t.pendingUrl !== undefined && !this.canAccess(t.pendingUrl)) delete out.pendingUrl;
    return out;
  }

  /** The `tabs` permission or a matching host permission exposes a URL. */
  canAccess(url: string): boolean {
    return this.b.hasPermission('tabs') || this.b.hasHostAccess(url);
  }

  canSeeUrl(t: TabState): boolean {
    return this.canAccess(t.url || t.pendingUrl || '');
  }

  toWindow(w: WindowState, populate: boolean): chrome.windows.Window {
    const out: chrome.windows.Window = {
      alwaysOnTop: w.alwaysOnTop,
      focused: w.focused,
      height: w.height,
      id: w.id,
      incognito: false,
      left: w.left,
      state: w.state as chrome.windows.Window['state'],
      top: w.top,
      type: w.type as chrome.windows.Window['type'],
      width: w.width,
    } as chrome.windows.Window;
    if (populate) out.tabs = w.tabs.map((id) => this.toTab(this.b.tabs.get(id)!));
    return out;
  }

  private ev(name: string, ...args: unknown[]) {
    this.b.event(name).dispatch(...args);
  }

  // ------------------------------------------------------------ mutation primitives

  newWindow(opts: Partial<WindowState> = {}): WindowState {
    const w: WindowState = {
      id: this.b.id(),
      tabs: [],
      focused: false,
      type: 'normal',
      state: 'normal',
      alwaysOnTop: false,
      left: 0,
      top: 0,
      width: WINDOW_WIDTH,
      height: WINDOW_HEIGHT,
      ...opts,
    };
    this.b.windows.set(w.id, w);
    return w;
  }

  newTab(w: WindowState, index: number, init: Partial<TabState>): TabState {
    const t: TabState = {
      id: this.b.id(),
      windowId: w.id,
      url: '',
      title: '',
      status: 'complete',
      pinned: false,
      highlighted: false,
      muted: false,
      audible: false,
      discarded: false,
      autoDiscardable: true,
      frozen: false,
      lastAccessed: this.b.now,
      ...init,
    };
    this.b.tabs.set(t.id, t);
    w.tabs.splice(index, 0, t.id);
    return t;
  }

  /** Begin loading `url` in a tab; the load commits and completes on later browser tasks. */
  navigate(t: TabState, url: string, kind: 'create' | 'navigate' | 'reload' = 'navigate') {
    if (kind === 'create') {
      t.url = '';
      t.title = url === NEW_TAB_URL ? 'New Tab' : '';
    }
    if (kind !== 'reload') t.pendingUrl = url;
    t.status = 'loading';
    const token = (t.loading = { url, reload: kind === 'reload' });
    this.b.network(() => {
      if (t.loading !== token || !this.b.tabs.has(t.id)) return;
      t.url = url;
      delete t.pendingUrl;
      t.title = defaultTitle(url);
      // tabs/default-urls: the New Tab page reports an empty favIconUrl once committed.
      if (url === NEW_TAB_URL) t.favIconUrl = '';
      else delete t.favIconUrl;
      t.status = 'loading';
      // tabs/no-tabs-permission: without access to the new URL, changeInfo has no url.
      const change = kind === 'reload' || !this.canSeeUrl(t) ? { status: 'loading' } : { status: 'loading', url };
      this.ev('tabs.onUpdated', t.id, change, this.toTab(t));
      this.b.network(() => {
        if (t.loading !== token || !this.b.tabs.has(t.id)) return;
        delete t.loading;
        t.status = 'complete';
        this.ev('tabs.onUpdated', t.id, { status: 'complete' }, this.toTab(t));
      });
    });
  }

  /** Make a tab the active tab of its window (tabs/update-active). */
  activate(t: TabState, opts: { silent?: boolean; addToSelection?: boolean } = {}) {
    const w = this.window(t.windowId);
    if (w.activeTabId === t.id) return;
    w.activeTabId = t.id;
    // tabs/highlight-update: activation resets the selection, unless it came from highlighting.
    if (!opts.addToSelection) for (const id of w.tabs) this.b.tabs.get(id)!.highlighted = false;
    t.highlighted = true;
    t.lastAccessed = this.b.now;
    if (opts.silent) return;
    this.ev('tabs.onActivated', { tabId: t.id, windowId: w.id });
    this.ev('tabs.onHighlighted', { windowId: w.id, tabIds: this.selection(w) });
  }

  selection(w: WindowState): number[] {
    return w.tabs.filter((id) => this.b.tabs.get(id)!.highlighted);
  }

  /**
   * Remove a tab (tabs/remove-reindexes, tabs/remove-active, tabs/remove-last-closes-window).
   * The next active tab is the one to the right, or the left neighbor if it was last.
   */
  removeTab(t: TabState, isWindowClosing: boolean) {
    const w = this.window(t.windowId);
    const index = w.tabs.indexOf(t.id);
    const wasActive = w.activeTabId === t.id;
    w.tabs.splice(index, 1);
    this.b.tabs.delete(t.id);
    if (wasActive) w.activeTabId = undefined;
    for (const other of this.b.tabs.values()) if (other.openerTabId === t.id) delete other.openerTabId;
    this.ev('tabs.onRemoved', t.id, { windowId: w.id, isWindowClosing });
    if (isWindowClosing) return;
    if (!w.tabs.length) {
      this.closeWindow(w, false);
      return;
    }
    if (wasActive) this.activate(this.b.tabs.get(w.tabs[Math.min(index, w.tabs.length - 1)])!);
  }

  closeWindow(w: WindowState, removeTabs: boolean) {
    if (removeTabs) {
      // windows/create-remove: tabs are removed last to first, then the window.
      for (const id of [...w.tabs].reverse()) this.removeTab(this.b.tabs.get(id)!, true);
    }
    this.b.windows.delete(w.id);
    if (this.b.lastFocusedWindowId === w.id) {
      const next = [...this.b.windows.values()].pop();
      this.b.lastFocusedWindowId = next?.id ?? -1;
      if (next) next.focused = true;
    }
    this.ev('windows.onRemoved', w.id);
  }

  /** Clamp a target index into the tab's pinned or unpinned region. */
  clampIndex(w: WindowState, t: TabState, index: number, inserting: boolean): number {
    const len = w.tabs.length + (inserting ? 1 : 0);
    const pinned = this.pinnedCount(w) - (!inserting && t.pinned ? 1 : 0);
    let i = index === -1 || index >= len ? len - 1 : index;
    if (t.pinned) i = Math.min(i, pinned);
    else i = Math.max(i, pinned);
    return Math.max(0, Math.min(i, len - 1));
  }

  /** Move within a window (tabs/move-reindexes, tabs/move-multiple, tabs/update-pinned). */
  moveWithin(t: TabState, index: number) {
    const w = this.window(t.windowId);
    const from = w.tabs.indexOf(t.id);
    const to = this.clampIndex(w, t, index, false);
    if (from === to) return;
    w.tabs.splice(from, 1);
    w.tabs.splice(to, 0, t.id);
    this.ev('tabs.onMoved', t.id, { windowId: w.id, fromIndex: from, toIndex: to });
  }

  /** Move to another window (tabs/move-to-window): detach, attach, no onMoved. */
  moveAcross(t: TabState, target: WindowState, index: number) {
    const src = this.window(t.windowId);
    const oldPosition = src.tabs.indexOf(t.id);
    const wasActive = src.activeTabId === t.id;
    src.tabs.splice(oldPosition, 1);
    if (wasActive) src.activeTabId = undefined;
    this.ev('tabs.onDetached', t.id, { oldWindowId: src.id, oldPosition });
    t.windowId = target.id;
    t.highlighted = false;
    const pos = this.clampIndex(target, t, index, true);
    target.tabs.splice(pos, 0, t.id);
    this.ev('tabs.onAttached', t.id, { newWindowId: target.id, newPosition: pos });
    if (!src.tabs.length) this.closeWindow(src, false);
    else if (wasActive) this.activate(this.b.tabs.get(src.tabs[Math.min(oldPosition, src.tabs.length - 1)])!);
  }

  focusWindow(w: WindowState, opts: { silent?: boolean } = {}) {
    if (w.focused) return;
    for (const other of this.b.windows.values()) other.focused = other.id === w.id;
    this.b.lastFocusedWindowId = w.id;
    if (!opts.silent) this.ev('windows.onFocusChanged', w.id);
  }

  resolveUrl(url: string): string {
    try {
      return new URL(url).href;
    } catch {
      return new URL(url, `chrome-extension://${this.b.extensionId}/`).href;
    }
  }
}

// ---------------------------------------------------------------------------- chrome.tabs

export function createTabsApi(b: Browser, strip: TabStrip) {
  const api = b.api.bind(b);
  const toTab = (t: TabState) => strip.toTab(t);

  const query = (q: chrome.tabs.QueryInfo): chrome.tabs.Tab[] => {
    const urls = q.url === undefined ? undefined : Array.isArray(q.url) ? q.url : [q.url];
    for (const u of urls ?? []) if (!isValidPattern(u)) throw new Error(`Invalid url pattern '${u}'`);
    const current = b.windows.get(b.lastFocusedWindowId);
    const out: chrome.tabs.Tab[] = [];
    for (const w of b.windows.values()) {
      if (q.windowId !== undefined && (q.windowId === -2 ? w !== current : w.id !== q.windowId)) continue;
      if (q.currentWindow !== undefined && (w === current) !== q.currentWindow) continue;
      if (q.lastFocusedWindow !== undefined && (w === current) !== q.lastFocusedWindow) continue;
      if (q.windowType !== undefined && w.type !== q.windowType) continue;
      w.tabs.forEach((id, index) => {
        const t = b.tabs.get(id)!;
        if (q.active !== undefined && (w.activeTabId === id) !== q.active) return;
        if (q.pinned !== undefined && t.pinned !== q.pinned) return;
        if (q.highlighted !== undefined && t.highlighted !== q.highlighted) return;
        if (q.audible !== undefined && t.audible !== q.audible) return;
        if (q.muted !== undefined && t.muted !== q.muted) return;
        if (q.discarded !== undefined && t.discarded !== q.discarded) return;
        if (q.autoDiscardable !== undefined && t.autoDiscardable !== q.autoDiscardable) return;
        if (q.frozen !== undefined && t.frozen !== q.frozen) return;
        if (q.status !== undefined && t.status !== q.status) return;
        if (q.index !== undefined && index !== q.index) return;
        if (q.groupId !== undefined && q.groupId !== -1) return;
        if ((q as any).splitViewId !== undefined && (q as any).splitViewId !== -1) return;
        if (q.title !== undefined) {
          if (!strip.canSeeUrl(t) || !globMatch(q.title, t.title)) return;
        }
        if (urls) {
          if (!strip.canSeeUrl(t) || !urls.some((p) => matchPattern(p, t.url))) return;
        }
        out.push(toTab(t));
      });
    }
    return out;
  };

  const tabsApi: Record<string, unknown> = {
    TAB_ID_NONE: -1,
    TAB_INDEX_NONE: -1,
    MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND: 2,

    get: api('tabs', 'get', (tabId: number) => toTab(strip.tab(tabId))),

    getCurrent: api('tabs', 'getCurrent', () => undefined),

    query: api('tabs', 'query', (q: chrome.tabs.QueryInfo) => query(q)),

    create: api('tabs', 'create', (p: chrome.tabs.CreateProperties) => {
      const w = strip.resolveWindow(p.windowId);
      if (p.openerTabId !== undefined) {
        const opener = strip.tab(p.openerTabId);
        if (opener.windowId !== w.id) throw new Error('Tab opener must be in the same window as the updated tab.');
      }
      const url = p.url === undefined ? NEW_TAB_URL : strip.resolveUrl(p.url);
      const pinned = !!p.pinned;
      const draft = { pinned } as TabState;
      const index = strip.clampIndex(w, draft, p.index ?? -1, true);
      const t = strip.newTab(w, index, { pinned, openerTabId: p.openerTabId });
      strip.navigate(t, url, 'create');
      const active = p.active ?? (p as any).selected ?? true;
      if (active || w.tabs.length === 1) {
        // The created tab is reported already active (tabs/create).
        const prev = w.activeTabId;
        w.activeTabId = t.id;
        for (const id of w.tabs) b.tabs.get(id)!.highlighted = id === t.id;
        b.event('tabs.onCreated').dispatch(toTab(t));
        if (prev !== t.id) {
          b.event('tabs.onActivated').dispatch({ tabId: t.id, windowId: w.id });
          b.event('tabs.onHighlighted').dispatch({ windowId: w.id, tabIds: [t.id] });
        }
      } else {
        b.event('tabs.onCreated').dispatch(toTab(t));
      }
      return toTab(t);
    }),

    duplicate: api('tabs', 'duplicate', (tabId: number) => {
      // tabs/duplicate: inserted right after the source, active, opener is the window's active tab.
      const src = strip.tab(tabId);
      const w = strip.window(src.windowId);
      const opener = w.activeTabId;
      const t = strip.newTab(w, w.tabs.indexOf(src.id) + 1, {
        url: src.url,
        title: src.title,
        pinned: src.pinned,
        openerTabId: opener,
      });
      t.pendingUrl = src.url;
      t.status = 'loading';
      const prev = w.activeTabId;
      w.activeTabId = t.id;
      for (const id of w.tabs) b.tabs.get(id)!.highlighted = id === t.id;
      b.event('tabs.onCreated').dispatch(toTab(t));
      if (prev !== t.id) {
        b.event('tabs.onActivated').dispatch({ tabId: t.id, windowId: w.id });
        b.event('tabs.onHighlighted').dispatch({ windowId: w.id, tabIds: [t.id] });
      }
      const result = toTab(t);
      strip.navigate(t, src.url, 'navigate');
      return result;
    }),

    update: api('tabs', 'update', (tabId: number | undefined, p: chrome.tabs.UpdateProperties) => {
      const t = tabId === undefined ? b.tabs.get(strip.resolveWindow(undefined).activeTabId!)! : strip.tab(tabId);
      if (!t) throw new Error('No active tab');
      const w = strip.window(t.windowId);
      if (p.openerTabId !== undefined) {
        const opener = strip.tab(p.openerTabId);
        if (opener.windowId !== t.windowId) throw new Error('Tab opener must be in the same window as the updated tab.');
        t.openerTabId = p.openerTabId;
      }
      if (p.url !== undefined) strip.navigate(t, strip.resolveUrl(p.url));
      if (p.active === true || (p as any).selected === true) strip.activate(t);
      if (p.highlighted !== undefined) {
        if (p.highlighted && w.activeTabId !== t.id) {
          // tabs/highlight-update: highlighting adds the tab to the selection and activates it.
          strip.activate(t, { addToSelection: true });
        } else if (!p.highlighted && t.highlighted && w.activeTabId !== t.id) {
          t.highlighted = false;
          b.event('tabs.onHighlighted').dispatch({ windowId: w.id, tabIds: w.tabs.filter((id) => b.tabs.get(id)!.highlighted) });
        }
      }
      if (p.pinned !== undefined && p.pinned !== t.pinned) {
        // tabs/update-pinned: pinning moves the tab to the end of the pinned region;
        // unpinning moves it to the start of the unpinned region.
        // tabs/pin-events: onUpdated reports the tab at its new index, then onMoved fires.
        const target = p.pinned ? strip.pinnedCount(w) : strip.pinnedCount(w) - 1;
        const from = w.tabs.indexOf(t.id);
        t.pinned = p.pinned;
        w.tabs.splice(from, 1);
        w.tabs.splice(target, 0, t.id);
        b.event('tabs.onUpdated').dispatch(t.id, { pinned: t.pinned }, toTab(t));
        if (from !== target) b.event('tabs.onMoved').dispatch(t.id, { windowId: w.id, fromIndex: from, toIndex: target });
      }
      if (p.muted !== undefined && p.muted !== t.muted) {
        t.muted = p.muted;
        t.mutedReason = p.muted ? 'extension' : undefined;
        b.event('tabs.onUpdated').dispatch(t.id, { mutedInfo: toTab(t).mutedInfo }, toTab(t));
      }
      if (p.autoDiscardable !== undefined && p.autoDiscardable !== t.autoDiscardable) {
        t.autoDiscardable = p.autoDiscardable;
        b.event('tabs.onUpdated').dispatch(t.id, { autoDiscardable: t.autoDiscardable }, toTab(t));
      }
      return toTab(t);
    }),

    move: api('tabs', 'move', (ids: number | number[], p: chrome.tabs.MoveProperties) => {
      const list = Array.isArray(ids) ? ids : [ids];
      const tabs = list.map((id) => strip.tab(id));
      const target = p.windowId === undefined ? undefined : strip.resolveWindow(p.windowId);
      tabs.forEach((t, i) => {
        const index = p.index === -1 ? -1 : p.index + i;
        if (target && target.id !== t.windowId) strip.moveAcross(t, target, index);
        else strip.moveWithin(t, index);
      });
      const out = tabs.map(toTab);
      return Array.isArray(ids) ? out : out[0];
    }),

    remove: api('tabs', 'remove', (ids: number | number[]) => {
      // tabs/remove-multiple: tabs are removed in order until one is missing.
      for (const id of Array.isArray(ids) ? ids : [ids]) strip.removeTab(strip.tab(id), false);
      return undefined;
    }),

    reload: api('tabs', 'reload', (tabId: number | undefined) => {
      const t = tabId === undefined ? b.tabs.get(strip.resolveWindow(undefined).activeTabId!)! : strip.tab(tabId);
      strip.navigate(t, t.url, 'reload');
      return undefined;
    }),

    highlight: api('tabs', 'highlight', (info: chrome.tabs.HighlightInfo) => {
      // tabs/highlight: the first listed index becomes active; the list becomes the selection.
      const w = strip.resolveWindow(info.windowId);
      const indexes = Array.isArray(info.tabs) ? info.tabs : [info.tabs];
      const ids = indexes.map((i) => {
        const id = w.tabs[i];
        if (id === undefined) throw new Error(`No tab at index: ${i}.`);
        return id;
      });
      if (!ids.length) throw new Error('No highlighted tab');
      const before = w.tabs.filter((id) => b.tabs.get(id)!.highlighted);
      const activeChanged = w.activeTabId !== ids[0];
      w.activeTabId = ids[0];
      for (const id of w.tabs) b.tabs.get(id)!.highlighted = ids.includes(id);
      const after = w.tabs.filter((id) => b.tabs.get(id)!.highlighted);
      if (activeChanged) b.event('tabs.onActivated').dispatch({ tabId: ids[0], windowId: w.id });
      if (activeChanged || before.join() !== after.join()) {
        b.event('tabs.onHighlighted').dispatch({ windowId: w.id, tabIds: after });
      }
      return strip.toWindow(w, true);
    }),
  };
  return tabsApi;
}

// ---------------------------------------------------------------------------- chrome.windows

export function createWindowsApi(b: Browser, strip: TabStrip) {
  const api = b.api.bind(b);
  const getInfo = (q: chrome.windows.QueryOptions | undefined) => ({ populate: !!q?.populate, types: q?.windowTypes });
  const visible = (w: WindowState, types?: string[]) => (types ? types.includes(w.type) : w.type === 'normal' || w.type === 'popup' || w.type === 'panel' || w.type === 'app');

  return {
    WINDOW_ID_NONE: -1,
    WINDOW_ID_CURRENT: -2,

    get: api('windows', 'get', (id: number, q?: chrome.windows.QueryOptions) => strip.toWindow(strip.resolveWindow(id), getInfo(q).populate)),

    getCurrent: api('windows', 'getCurrent', (q?: chrome.windows.QueryOptions) => strip.toWindow(strip.resolveWindow(undefined), getInfo(q).populate)),

    getLastFocused: api('windows', 'getLastFocused', (q?: chrome.windows.QueryOptions) => {
      const w = b.windows.get(b.lastFocusedWindowId);
      if (!w) throw new Error('No last-focused window');
      return strip.toWindow(w, getInfo(q).populate);
    }),

    getAll: api('windows', 'getAll', (q?: chrome.windows.QueryOptions) => {
      const { populate, types } = getInfo(q);
      return [...b.windows.values()].filter((w) => visible(w, types)).map((w) => strip.toWindow(w, populate));
    }),

    create: api('windows', 'create', (d: chrome.windows.CreateData = {}) => {
      if ((d.state === 'maximized' || d.state === 'minimized' || d.state === 'fullscreen') && (d.width !== undefined || d.height !== undefined || d.left !== undefined || d.top !== undefined)) {
        throw new Error('Invalid value for state');
      }
      const urls = d.url === undefined ? [] : Array.isArray(d.url) ? d.url : [d.url];
      const moving = d.tabId !== undefined ? strip.tab(d.tabId) : undefined;
      const type = (d.type as string | undefined) ?? 'normal';
      const w = strip.newWindow({
        type,
        state: (d.state as string | undefined) ?? 'normal',
        left: d.left ?? 0,
        top: d.top ?? 0,
        width: d.width ?? WINDOW_WIDTH,
        height: d.height ?? WINDOW_HEIGHT,
      });
      const focused = d.focused ?? true;
      // windows/create-remove: onCreated reports the window before it takes focus.
      b.event('windows.onCreated').dispatch(strip.toWindow(w, false));
      if (moving) {
        strip.moveAcross(moving, w, 0);
        strip.activate(moving, { silent: false });
      } else {
        // tabs/create-events: each tab is created active (its opener is the previous tab),
        // then the first tab is activated again.
        const list = urls.length ? urls.map((u) => strip.resolveUrl(u)) : [NEW_TAB_URL];
        let prev: TabState | undefined;
        let first: TabState | undefined;
        list.forEach((url, i) => {
          const t = strip.newTab(w, i, { openerTabId: prev?.id });
          strip.navigate(t, url, 'create');
          // tabs/create-events: inserting the next tab clears the previous tab's own opener.
          if (prev) delete prev.openerTabId;
          first ??= t;
          prev = t;
          w.activeTabId = t.id;
          for (const id of w.tabs) b.tabs.get(id)!.highlighted = id === t.id;
          b.event('tabs.onCreated').dispatch(strip.toTab(t));
          b.event('tabs.onActivated').dispatch({ tabId: t.id, windowId: w.id });
          b.event('tabs.onHighlighted').dispatch({ windowId: w.id, tabIds: [t.id] });
        });
        if (first && first !== prev) strip.activate(first);
      }
      if (focused) strip.focusWindow(w);
      return strip.toWindow(w, true);
    }),

    update: api('windows', 'update', (id: number, u: chrome.windows.UpdateInfo) => {
      const w = strip.resolveWindow(id);
      if (u.state !== undefined) {
        w.state = u.state as string;
        // windows/focus-state: minimizing drops focus, restoring takes it.
        if (u.state === 'minimized') w.focused = false;
        else if (u.focused !== false) strip.focusWindow(w);
      }
      if (u.left !== undefined) w.left = u.left;
      if (u.top !== undefined) w.top = u.top;
      if (u.width !== undefined) w.width = u.width;
      if (u.height !== undefined) w.height = u.height;
      if (u.focused === true) strip.focusWindow(w);
      return strip.toWindow(w, false);
    }),

    remove: api('windows', 'remove', (id: number) => {
      strip.closeWindow(strip.resolveWindow(id), true);
      return undefined;
    }),
  };
}

function globMatch(pattern: string, s: string): boolean {
  const re = new RegExp('^' + pattern.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i');
  return re.test(s);
}

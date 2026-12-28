/**
 * chrome.tabs and chrome.windows. Behavior notes cite the cases that measured them.
 */
import { faviconRequest, pageRequest } from './network.js';
import { Browser, isValidPattern, matchPattern, type TabState, type WindowState } from './browser.js';
import { deliver, senderFor } from './runtime.js';
import { openPort } from './ports.js';
import { chromeZoomRoundTrip } from './libm.js';
import { WORKER } from './context.js';
import { blankJpeg, blankPng } from './image.js';

export const TAB_WIDTH = 1280;
export const TAB_HEIGHT = 633;
export const WINDOW_WIDTH = 1280;
export const WINDOW_HEIGHT = 720;
export const NEW_TAB_URL = 'chrome://newtab/';
/**
 * What captureVisibleTab captures: the recorder's Chrome shows every new window's page at
 * 1280x720 (tabs/capture-rect), whatever the window's size.
 */
const CAPTURE_WIDTH = 1280;
const CAPTURE_HEIGHT = 720;

export function randomDocumentId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
}


/**
 * The title Chrome shows for a page with no <title> (tabs/on-updated-load, tabs/default-urls):
 * the URL without its scheme and a lone trailing '/', and without a leading "www."
 * (cookies/public-suffix: http://www.example.com/ shows "example.com").
 */
export function defaultTitle(url: string): string {
  if (url === NEW_TAB_URL) return 'New Tab';
  try {
    const u = new URL(url);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      const rest = url.slice(u.protocol.length + 2).replace(/^www\./, '');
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

  /**
   * The window that had focus most recently, among those `match` accepts
   * (windows/window-types: with a popup focused, ['normal'] gives the normal window that
   * had focus before it).
   */
  lastFocused(match: (w: WindowState) => boolean): WindowState | undefined {
    const b = this.b;
    const order = [...b.focusHistory, b.lastFocusedWindowId].reverse();
    for (const id of order) {
      const w = b.windows.get(id);
      if (w && match(w)) return w;
    }
    return [...b.windows.values()].find(match);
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
      groupId: t.groupId ?? -1,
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
    (out as any).splitViewId = t.splitViewId ?? -1;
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
  navigate(t: TabState, url: string, kind: 'create' | 'navigate' | 'reload' | 'history' = 'navigate', opts: { user?: boolean } = {}) {
    // Session history: a new navigation drops forward entries; reload and back/forward don't add one.
    if (kind === 'create' || kind === 'navigate') {
      const h = (t.history ??= { entries: [], index: -1 });
      // tabs/go-back-forward: leaving a page that never had user activation, by a navigation
      // the user didn't make, marks its entry skippable (Chrome's history intervention).
      const left = h.entries[h.index];
      if (left) left.skip = !opts.user && !left.activated;
      h.entries = h.entries.slice(0, h.index + 1);
      h.entries.push({ url, user: !!opts.user });
      h.index = h.entries.length - 1;
    }
    // webRequest/events: a navigation the extension started (tabs.update) has it as initiator.
    const initiator = kind === 'navigate' && !opts.user ? `chrome-extension://${this.b.extensionId}` : undefined;
    if (kind === 'history') kind = 'navigate';
    if (kind === 'create') {
      t.url = '';
      t.title = url === NEW_TAB_URL ? 'New Tab' : '';
    }
    if (kind !== 'reload') t.pendingUrl = url;
    t.status = 'loading';
    const token: NonNullable<TabState['loading']> = (t.loading = { url, reload: kind === 'reload' });
    const transition = kind === 'reload' ? 'reload' : 'link';
    this.b.network(() => {
      if (t.loading !== token || !this.b.tabs.has(t.id)) return;
      // webNavigation/events: onBeforeNavigate, then onCommitted (a new document),
      // onDOMContentLoaded and onCompleted; a failing host gets onErrorOccurred instead.
      const requested = url;
      const nav = (name: string, extra: Record<string, unknown> = {}) =>
        this.ev(`webNavigation.${name}`, {
          ...extra,
          documentLifecycle: 'active',
          frameId: 0,
          frameType: 'outermost_frame',
          parentFrameId: -1,
          processId: 1,
          tabId: t.id,
          timeStamp: this.b.now,
          url,
        });
      url = requested;
      nav('onBeforeNavigate');
      // declarativeNetRequest/rules: a redirect rule sends the load elsewhere; a block rule fails it.
      const req = pageRequest(this.b, t, requested, initiator);
      url = req.url;
      t.documentId = randomDocumentId();
      const failure = req.error;
      t.navError = failure;
      if (failure) nav('onErrorOccurred', { documentId: t.documentId, error: failure });
      else nav('onCommitted', { documentId: t.documentId, transitionQualifiers: [], transitionType: transition });
      t.url = url;
      token.committed = true;
      if (!failure) for (const hook of this.b.commitHooks) hook(t);
      for (const hook of this.b.documentHooks) hook(t);
      delete t.pendingUrl;
      t.title = defaultTitle(url);
      // tabs/default-urls: the New Tab page reports an empty favIconUrl once committed.
      if (url === NEW_TAB_URL) t.favIconUrl = '';
      else delete t.favIconUrl;
      t.status = 'loading';
      // tabs/no-tabs-permission: without access to the new URL, changeInfo has no url.
      const change = kind === 'reload' || !this.canSeeUrl(t) ? { status: 'loading' } : { status: 'loading', url };
      // The old document (and its content scripts) is gone; document_start scripts run now.
      this.b.content.destroy(t.id);
      this.ev('tabs.onUpdated', t.id, change, this.toTab(t));
      // tabs/discard-history-zoom: every new document reports its zoom, even when it didn't change.
      const z = t.zoom ?? 1;
      const zs = t.zoomSettings ?? { mode: 'automatic', scope: 'per-origin' };
      this.ev('tabs.onZoomChange', { newZoomFactor: z, oldZoomFactor: z, tabId: t.id, zoomSettings: { ...zs } });
      if (!t.navError) this.b.content.inject(t, 'document_start');
      this.b.network(() => {
        if (t.loading !== token || !this.b.tabs.has(t.id)) return;
        delete t.loading;
        // declarativeNetRequest/rules: Chrome's error page sets its title before completing.
        if (t.navError) this.ev('tabs.onUpdated', t.id, { title: t.title }, this.toTab(t));
        t.status = 'complete';
        if (!t.navError) {
          for (const name of ['onDOMContentLoaded', 'onCompleted']) {
            // scripting/register-injects: document_end scripts wait until the page has parsed.
            if (name === 'onCompleted') this.b.content.inject(t, 'document_end');
            this.ev(`webNavigation.${name}`, { documentId: t.documentId, documentLifecycle: 'active', frameId: 0, frameType: 'outermost_frame', parentFrameId: -1, processId: 1, tabId: t.id, timeStamp: this.b.now, url: t.url });
          }
        }
        this.ev('tabs.onUpdated', t.id, { status: 'complete' }, this.toTab(t));
        if (!t.navError) this.b.content.inject(t, 'document_idle');
        // scripting/inject-immediately: injections that waited for the document run after it has parsed.
        for (const run of token.idle ?? []) run();
        if (!t.navError) faviconRequest(this.b, t);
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
    this.highlighted(w);
    if (t.discarded) this.undiscard(t);
  }

  /**
   * tabs/discard-history-zoom: discarding replaces the tab, which comes back with a new ID
   * (onReplaced, then onUpdated {discarded, status: 'unloaded'}). Even the active tab can be discarded.
   */
  discard(t: TabState): TabState {
    const w = this.window(t.windowId);
    const oldId = t.id;
    const newId = this.b.id();
    this.b.content.destroy(oldId);
    this.b.tabs.delete(oldId);
    t.id = newId;
    this.b.tabs.set(newId, t);
    w.tabs[w.tabs.indexOf(oldId)] = newId;
    if (w.activeTabId === oldId) w.activeTabId = newId;
    for (const other of this.b.tabs.values()) if (other.openerTabId === oldId) other.openerTabId = newId;
    delete t.loading;
    delete t.pendingUrl;
    t.discarded = true;
    t.status = 'unloaded';
    this.ev('tabs.onReplaced', newId, oldId);
    this.ev('tabs.onUpdated', newId, { discarded: true, status: 'unloaded' }, this.toTab(t));
    return t;
  }

  /** A discarded tab that becomes active reloads its page. */
  undiscard(t: TabState) {
    t.discarded = false;
    this.ev('tabs.onUpdated', t.id, { discarded: false, status: 'unloaded' }, this.toTab(t));
    this.navigate(t, t.url, 'history');
  }

  selection(w: WindowState): number[] {
    return w.tabs.filter((id) => this.b.tabs.get(id)!.highlighted);
  }

  /**
   * Chromium's FixOpeners: when a tab moves or leaves the strip, tabs it opened inherit its
   * own opener (generated/tabs-seq-8).
   */
  fixOpeners(t: TabState) {
    for (const other of this.b.tabs.values()) {
      if (other.openerTabId !== t.id) continue;
      if (t.openerTabId === undefined || t.openerTabId === other.id) delete other.openerTabId;
      else other.openerTabId = t.openerTabId;
    }
  }

  /**
   * Chromium's TabStripModel::DetermineNewSelectedIndex, before the tab leaves the strip:
   * a tab it opened, else the next tab with the same opener, else the opener itself, else
   * the tab to the right (left if it was last). Returns a tab ID.
   */
  successor(w: WindowState, t: TabState): number | undefined {
    const at = w.tabs.indexOf(t.id);
    const openedBy = (opener: number) => {
      for (let i = at + 1; i < w.tabs.length; i++) if (this.b.tabs.get(w.tabs[i])!.openerTabId === opener) return w.tabs[i];
      for (let i = at - 1; i >= 0; i--) if (this.b.tabs.get(w.tabs[i])!.openerTabId === opener) return w.tabs[i];
      return undefined;
    };
    const child = openedBy(t.id);
    if (child !== undefined) return child;
    if (t.openerTabId !== undefined && w.tabs.includes(t.openerTabId)) {
      return openedBy(t.openerTabId) ?? t.openerTabId;
    }
    if (w.tabs.length < 2) return undefined;
    return at + 1 < w.tabs.length ? w.tabs[at + 1] : w.tabs[at - 1];
  }

  forgetAllOpeners(w: WindowState, except: TabState) {
    for (const id of w.tabs) if (id !== except.id) delete this.b.tabs.get(id)!.openerTabId;
  }

  /** Index-based snapshot of a window's selection (Chrome's ListSelectionModel). */
  private selectionKey(w: WindowState): string {
    const active = w.activeTabId === undefined ? -1 : w.tabs.indexOf(w.activeTabId);
    return `${active}|${w.tabs.flatMap((id, i) => (this.b.tabs.get(id)?.highlighted ? [i] : [])).join(',')}`;
  }

  private highlightSeq = new Map<number, number>();

  /**
   * Chrome's selection model is index-based: a move or removal that shifts the selected
   * tabs' indexes fires onHighlighted even though the same tabs stay selected
   * (generated/tabs-seq-*). Insertions don't (tabs/create-events).
   */
  withSelectionGuard<T>(w: WindowState, fn: () => T): T {
    const before = this.selectionKey(w);
    const seq = this.highlightSeq.get(w.id) ?? 0;
    const out = fn();
    if (this.b.windows.has(w.id) && w.tabs.length && (this.highlightSeq.get(w.id) ?? 0) === seq && this.selectionKey(w) !== before) {
      this.highlighted(w);
    }
    return out;
  }

  /** Fire onHighlighted with the window's current selection. */
  highlighted(w: WindowState) {
    this.highlightSeq.set(w.id, (this.highlightSeq.get(w.id) ?? 0) + 1);
    this.ev('tabs.onHighlighted', { windowId: w.id, tabIds: this.selection(w) });
  }

  /**
   * Remove a tab (tabs/remove-reindexes, tabs/remove-active, tabs/remove-last-closes-window).
   * The next active tab is the one to the right, or the left neighbor if it was last.
   */
  removeTab(t: TabState, isWindowClosing: boolean) {
    const w = this.window(t.windowId);
    if (!isWindowClosing) return this.withSelectionGuard(w, () => this.removeTabInner(t, w, false));
    return this.removeTabInner(t, w, true);
  }

  private removeTabInner(t: TabState, w: WindowState, isWindowClosing: boolean) {
    const wasActive = w.activeTabId === t.id;
    const next = wasActive && !isWindowClosing ? this.successor(w, t) : undefined;
    const index = w.tabs.indexOf(t.id);
    if (!isWindowClosing) for (const hook of this.b.closeHooks) hook(t, w.id, index);
    w.tabs.splice(index, 1);
    this.b.tabs.delete(t.id);
    if (wasActive) w.activeTabId = undefined;
    this.fixOpeners(t);
    this.b.content.destroy(t.id);
    this.b.groupPrune?.();
    this.ev('tabs.onRemoved', t.id, { windowId: w.id, isWindowClosing });
    if (isWindowClosing) return;
    if (!w.tabs.length) {
      this.closeWindow(w, false);
      return;
    }
    if (wasActive) this.activateSuccessor(w, next);
  }

  /**
   * After the active tab leaves: inside a multi-selection the lowest-index remaining
   * selected tab takes over and the selection stays (generated/tabs-seq-1); otherwise the
   * successor (generated/windows-seq-*).
   */
  private activateSuccessor(w: WindowState, next: number | undefined) {
    const selected = w.tabs.find((id) => this.b.tabs.get(id)!.highlighted);
    if (selected !== undefined) this.activate(this.b.tabs.get(selected)!, { addToSelection: true });
    else if (next !== undefined) this.activate(this.b.tabs.get(next)!);
  }

  closeWindow(w: WindowState, removeTabs: boolean) {
    if (removeTabs) {
      const tabs = w.tabs.map((id) => this.b.tabs.get(id)!);
      // sessions/changed-on-window-close: sessions.onChanged fires before the tabs' onRemoved.
      for (const hook of this.b.windowCloseHooks) hook(tabs);
      // windows/create-remove: tabs are removed last to first, then the window.
      for (const t of [...tabs].reverse()) this.removeTab(t, true);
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
  moveWithin(t: TabState, index: number): number {
    const w = this.window(t.windowId);
    const from = w.tabs.indexOf(t.id);
    const to = this.clampIndex(w, t, index, false);
    if (from === to) return to;
    this.withSelectionGuard(w, () => {
      this.fixOpeners(t);
      w.tabs.splice(from, 1);
      w.tabs.splice(to, 0, t.id);
      this.ev('tabs.onMoved', t.id, { windowId: w.id, fromIndex: from, toIndex: to });
    });
    return to;
  }

  /** Move to another window (tabs/move-to-window): detach, attach, no onMoved. */
  moveAcross(t: TabState, target: WindowState, index: number): number {
    const src = this.window(t.windowId);
    this.detach(t);
    const pos = this.attach(t, target, index);
    if (!src.tabs.length) this.closeWindow(src, false);
    return pos;
  }

  /**
   * Take a tab out of its window: onDetached, then the window's next active tab. `before`
   * runs when the tab has left the strip and onDetached hasn't fired. Returns whether the
   * tab was the active one.
   */
  detach(t: TabState, before?: () => void): boolean {
    const src = this.window(t.windowId);
    const oldPosition = src.tabs.indexOf(t.id);
    const wasActive = src.activeTabId === t.id;
    const next = wasActive ? this.successor(src, t) : undefined;
    const detach = () => {
      this.fixOpeners(t);
      src.tabs.splice(oldPosition, 1);
      if (wasActive) src.activeTabId = undefined;
      t.highlighted = false;
      before?.();
      this.ev('tabs.onDetached', t.id, { oldWindowId: src.id, oldPosition });
    };
    if (wasActive) detach();
    else this.withSelectionGuard(src, detach);
    // generated/windows-seq-6: the source window picks its new active tab before onAttached.
    if (wasActive && src.tabs.length) this.activateSuccessor(src, next);
    return wasActive;
  }

  /** Put a detached tab into a window: onAttached. The caller closes a window left empty. */
  attach(t: TabState, target: WindowState, index: number): number {
    t.windowId = target.id;
    // generated/windows-seq-2: a tab moved to another window loses its pin and its opener.
    t.pinned = false;
    delete t.openerTabId;
    const pos = this.clampIndex(target, t, index, true);
    target.tabs.splice(pos, 0, t.id);
    this.ev('tabs.onAttached', t.id, { newWindowId: target.id, newPosition: pos });
    return pos;
  }

  focusWindow(w: WindowState, opts: { silent?: boolean } = {}) {
    if (w.focused) return;
    for (const other of this.b.windows.values()) other.focused = other.id === w.id;
    const b = this.b;
    b.focusHistory = b.focusHistory.filter((id) => id !== w.id && id !== b.lastFocusedWindowId && b.windows.has(id));
    if (b.lastFocusedWindowId !== w.id && b.windows.has(b.lastFocusedWindowId)) b.focusHistory.push(b.lastFocusedWindowId);
    b.focusHistory.push(w.id);
    b.lastFocusedWindowId = w.id;
    const fromHidden = b.hiddenFocus;
    b.hiddenFocus = false;
    if (opts.silent) return;
    this.ev('windows.onFocusChanged', w.id);
    // windows/create-incognito: focus that comes back from an incognito window is followed by -1.
    if (fromHidden) this.ev('windows.onFocusChanged', -1);
  }

  /**
   * Focus goes to a window the extension can't see (windows/create-incognito): no window
   * has focus, and onFocusChanged gives -1, twice when focus leaves a window it can see.
   */
  focusHidden() {
    for (const other of this.b.windows.values()) other.focused = false;
    this.ev('windows.onFocusChanged', -1);
    if (!this.b.hiddenFocus) this.ev('windows.onFocusChanged', -1);
    this.b.hiddenFocus = true;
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
        if (q.groupId !== undefined && (t.groupId ?? -1) !== q.groupId) return;
        if ((q as any).splitViewId !== undefined && (t.splitViewId ?? -1) !== (q as any).splitViewId) return;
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

  /**
   * The content-script contexts tabs.sendMessage and tabs.connect reach (content/document-id).
   * The tab must exist. A documentId picks its document in whatever tab it is, in either
   * letter case, and '' counts as none; only with a frameId as well must that document be
   * the frame of this tab. Unknown, malformed and former IDs reach nothing.
   */
  const messageTargets = (tabId: number, to?: { frameId?: number; documentId?: string }): Set<string> => {
    if (!b.tabs.has(tabId)) return new Set();
    if (!to?.documentId) return new Set(b.content.contextsOf(tabId, to?.frameId));
    const id = to.documentId.toUpperCase();
    const doc = [...b.tabs.values()].filter((t) => t.documentId === id).flatMap((t) => b.content.contextsOf(t.id, 0).map((c) => b.content.doc(c)!)).find((d) => d.documentId === id);
    if (!doc || (to.frameId !== undefined && (to.frameId !== 0 || doc.tabId !== tabId))) return new Set();
    return new Set([doc.context]);
  };

  const activeOr = (tabId?: number): TabState => {
    if (tabId !== undefined) return strip.tab(tabId);
    const w = strip.resolveWindow(undefined);
    return b.tabs.get(w.activeTabId!)!;
  };

  /**
   * Back and Forward go to the nearest entry that isn't skippable, in the given tab or the
   * active one (tabs/go-back-forward: both skip second.test, a page left without activation);
   * none fails (tabs/discard-history-zoom).
   */
  const historyMove = (tabId: number | undefined, step: number) => {
    const t = activeOr(tabId);
    const h = t.history;
    let target = h ? h.index + step : -1;
    while (h && target >= 0 && target < h.entries.length && h.entries[target].skip) target += step;
    if (!h || target < 0 || target >= h.entries.length) throw new Error('Cannot find a next page in history.');
    h.index = target;
    strip.navigate(t, h.entries[target].url, 'history');
    return undefined;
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
      // tabs/create-split-with: the new tab goes next to the tab it shares a split view with
      // (after it, unless `index` is that tab's own index), and is pinned if that tab is.
      const splitWith = (p as { splitWithTabId?: number }).splitWithTabId;
      const partner = splitWith === undefined ? undefined : strip.tab(splitWith);
      if (partner) {
        if (partner.windowId !== w.id) throw new Error("Cannot create split view with tabs of mismatching 'windowId' states.");
        if ((partner.splitViewId ?? -1) !== -1) throw new Error(`Tab ID ${partner.id} is already in a split view.`);
      }
      const pinned = partner ? partner.pinned : !!p.pinned;
      const draft = { pinned } as TabState;
      const at = partner ? w.tabs.indexOf(partner.id) : -1;
      const index = strip.clampIndex(w, draft, p.index ?? (partner ? at + 1 : -1), true);
      if (partner && index !== at && index !== at + 1) throw new Error('Cannot create split view with non-adjacent tabs.');
      const t = strip.newTab(w, index, { pinned, openerTabId: p.openerTabId });
      strip.navigate(t, url, 'create');
      const active = p.active ?? (p as any).selected ?? true;
      const split = () => {
        if (!partner) return;
        const id = b.id();
        partner.splitViewId = t.splitViewId = id;
        if (w.activeTabId === t.id) {
          // The active tab's split view is selected as a whole.
          partner.highlighted = true;
          strip.highlighted(w);
        }
        // onUpdated for both tabs, in tab strip order.
        for (const x of index === at ? [t, partner] : [partner, t]) b.event('tabs.onUpdated').dispatch(x.id, { splitViewId: id }, toTab(x));
      };
      if (active || w.tabs.length === 1) {
        // The created tab is reported already active (tabs/create).
        const prev = w.activeTabId;
        w.activeTabId = t.id;
        for (const id of w.tabs) b.tabs.get(id)!.highlighted = id === t.id;
        b.event('tabs.onCreated').dispatch(toTab(t));
        if (prev !== t.id) {
          b.event('tabs.onActivated').dispatch({ tabId: t.id, windowId: w.id });
          strip.highlighted(w);
        }
        split();
        // generated/windows-seq-3/4: an active tab opens with SHOW_WINDOW, focusing its window.
        if (active) strip.focusWindow(w);
      } else {
        b.event('tabs.onCreated').dispatch(toTab(t));
        split();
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
      // Inserting an active tab that inherits its opener forgets every opener in the window
      // first (Chromium's ForgetAllOpeners; generated/tabs-seq-3, generated/tabs-seq-5).
      strip.forgetAllOpeners(w, t);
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
      // tabs/update-selected: `selected` is the old name of `active`, and `active` wins when both are given.
      if (p.active ?? (p as { selected?: boolean }).selected) strip.activate(t);
      if (p.highlighted !== undefined) {
        // generated/tabs-seq-1: highlighting an already highlighted tab does nothing.
        if (p.highlighted && !t.highlighted) {
          // tabs/highlight-update: highlighting adds the tab to the selection and activates it.
          strip.activate(t, { addToSelection: true });
        } else if (!p.highlighted && t.highlighted) {
          if (w.activeTabId !== t.id) {
            t.highlighted = false;
            strip.highlighted(w);
          } else {
            // tabs/update-selected: unselecting the active tab hands over to the lowest-index
            // tab still selected; the only selected tab can't be unselected. What the call
            // did before this (activating the tab) stays done.
            const next = w.tabs.find((id) => id !== t.id && b.tabs.get(id)!.highlighted);
            if (next === undefined) throw new Error('Cannot unhighlight all tabs.');
            t.highlighted = false;
            strip.activate(b.tabs.get(next)!, { addToSelection: true });
          }
        }
      }
      // tabs/update-opener: `muted` is applied before the opener is checked, and `pinned`,
      // `autoDiscardable` and `url` after it, so a bad opener leaves those three undone.
      if (p.muted !== undefined && p.muted !== t.muted) {
        t.muted = p.muted;
        t.mutedReason = p.muted ? 'extension' : undefined;
        b.event('tabs.onUpdated').dispatch(t.id, { mutedInfo: toTab(t).mutedInfo }, toTab(t));
      }
      if (p.openerTabId !== undefined) {
        // tabs/update-opener: no event; a cycle of openers is accepted, the tab itself is not.
        if (p.openerTabId === t.id) throw new Error("Cannot set a tab's opener to itself.");
        const opener = strip.tab(p.openerTabId);
        if (opener.windowId !== t.windowId) throw new Error('Tab opener must be in the same window as the updated tab.');
        t.openerTabId = p.openerTabId;
      }
      if (p.url !== undefined) strip.navigate(t, strip.resolveUrl(p.url));
      if (p.pinned !== undefined && p.pinned !== t.pinned) {
        // tabs/update-pinned: pinning moves the tab to the end of the pinned region;
        // unpinning moves it to the start of the unpinned region.
        // tabs/pin-events: onUpdated reports the tab at its new index, then onMoved fires.
        const target = p.pinned ? strip.pinnedCount(w) : strip.pinnedCount(w) - 1;
        const from = w.tabs.indexOf(t.id);
        const pinned = p.pinned;
        strip.withSelectionGuard(w, () => {
          t.pinned = pinned;
          w.tabs.splice(from, 1);
          w.tabs.splice(target, 0, t.id);
          b.event('tabs.onUpdated').dispatch(t.id, { pinned: t.pinned }, toTab(t));
          // tabGroups/basics: a pinned tab leaves its group.
          if (pinned && (t.groupId ?? -1) !== -1) {
            t.groupId = -1;
            b.event('tabs.onUpdated').dispatch(t.id, { groupId: -1 }, toTab(t));
          }
          if (from !== target) b.event('tabs.onMoved').dispatch(t.id, { windowId: w.id, fromIndex: from, toIndex: target });
          b.groupPrune?.(); // a group left empty is removed, as after tabs.ungroup (tabGroups/basics)
        });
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
      // Each tab goes right after where the previous one actually landed (generated/tabs-seq-12),
      // and each result is the tab as it was right after its own move (generated/tabs-seq-3).
      let index = p.index;
      const out = tabs.map((t) => {
        const landed = target && target.id !== t.windowId ? strip.moveAcross(t, target, index) : strip.moveWithin(t, index);
        if (index !== -1) index = landed + 1;
        return toTab(t);
      });
      // generated/tabs-seq-6: a one-element array gets a single Tab back.
      return out.length === 1 ? out[0] : out;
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

    discard: api('tabs', 'discard', (tabId?: number) => {
      const t = tabId === undefined ? [...b.tabs.values()].find((x) => !x.discarded && strip.window(x.windowId).activeTabId !== x.id) : strip.tab(tabId);
      if (!t) return undefined;
      return toTab(strip.discard(t));
    }),

    goBack: api('tabs', 'goBack', (tabId?: number) => historyMove(tabId, -1)),
    goForward: api('tabs', 'goForward', (tabId?: number) => historyMove(tabId, +1)),

    getZoom: api('tabs', 'getZoom', (tabId?: number) => activeOr(tabId).zoom ?? 1),
    setZoom: api('tabs', 'setZoom', (tabId: number | undefined, factor: number) => {
      const t = activeOr(tabId);
      // tabs/zoom-modes
      if (t.zoomSettings?.mode === 'disabled') throw new Error('Cannot zoom a tab in disabled mode.');
      const old = t.zoom ?? 1;
      // Chrome stores a zoom level and converts back (see libm.ts); 0 means the default.
      t.zoom = factor === 0 ? 1 : chromeZoomRoundTrip(factor);
      const zs = t.zoomSettings ?? { mode: 'automatic', scope: 'per-origin' };
      b.event('tabs.onZoomChange').dispatch({ newZoomFactor: t.zoom, oldZoomFactor: old, tabId: t.id, zoomSettings: { ...zs } });
      return undefined;
    }),
    getZoomSettings: api('tabs', 'getZoomSettings', (tabId?: number) => {
      const zs = activeOr(tabId).zoomSettings ?? { mode: 'automatic', scope: 'per-origin' };
      return { defaultZoomFactor: 1, ...zs };
    }),
    setZoomSettings: api('tabs', 'setZoomSettings', (tabId: number | undefined, settings: { mode?: string; scope?: string }) => {
      const t = activeOr(tabId);
      const mode = settings.mode ?? 'automatic';
      const scope = settings.scope ?? (mode === 'automatic' ? 'per-origin' : 'per-tab');
      if (scope === 'per-origin' && mode !== 'automatic') throw new Error('Can only set scope to "per-origin" in "automatic" mode.');
      // tabs/zoom-modes: settings that don't change fire nothing; 'disabled' puts the zoom back to 1.
      const was = t.zoomSettings ?? { mode: 'automatic', scope: 'per-origin' };
      if (was.mode === mode && was.scope === scope) return undefined;
      t.zoomSettings = { mode, scope };
      const old = t.zoom ?? 1;
      if (mode === 'disabled') t.zoom = 1;
      b.event('tabs.onZoomChange').dispatch({ newZoomFactor: t.zoom ?? 1, oldZoomFactor: old, tabId: t.id, zoomSettings: { mode, scope } });
      return undefined;
    }),

    captureVisibleTab: api('tabs', 'captureVisibleTab', (windowId?: number, options?: { format?: string; rect?: { x: number; y: number; width: number; height: number }; scale?: number }) => {
      strip.resolveWindow(windowId);
      if (!b.hasHostAccess('https://any.test/') && !b.hasPermission('activeTab')) {
        throw new Error("Either the '<all_urls>' or 'activeTab' permission is required.");
      }
      // tabs/capture-language: at most MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND (2) per second.
      // tabs/capture-rect: a capture that fails counts too.
      b.captureTimes = b.captureTimes.filter((t) => b.now - t < 1000);
      if (b.captureTimes.length >= 2) throw new Error('This request exceeds the MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND quota.');
      b.captureTimes.push(b.now);
      // tabs/capture-rect: the image is `rect` times `scale`, in 32-bit floats, rounded outward
      // to whole pixels, and then cut to the view. Nothing left: the capture fails. A rect that
      // is empty (no width or height, or a scale of 0) is no rect, and so is `scale` without one:
      // those capture the whole view at its own size.
      let [width, height] = [CAPTURE_WIDTH, CAPTURE_HEIGHT];
      const r = options?.rect;
      if (r) {
        const scale = Math.fround(options?.scale ?? 1);
        const low = (n: number) => Math.floor(Math.fround(n * scale));
        const high = (n: number) => Math.ceil(Math.fround(n * scale));
        const [left, top, right, bottom] = [low(r.x), low(r.y), high(r.x + r.width), high(r.y + r.height)];
        if (right > left && bottom > top) {
          width = Math.min(right, CAPTURE_WIDTH) - left;
          height = Math.min(bottom, CAPTURE_HEIGHT) - top;
          if (width <= 0 || height <= 0) throw new Error('Failed to capture tab: image readback failed');
        }
      }
      // The replica renders nothing: a blank image of that size. jpeg by default (tabs/capture-language).
      return (options?.format ?? 'jpeg') === 'png' ? `data:image/png;base64,${blankPng(width, height)}` : `data:image/jpeg;base64,${blankJpeg(width, height)}`;
    }),

    // tabs/split: two tabs share a split view; unsplit puts both back to -1.
    createSplit: b.apiOr('tabs', 'createSplit', (tabIds: number[]) => {
      const tabs = tabIds.map((id) => strip.tab(id));
      const id = b.id();
      for (const t of tabs) t.splitViewId = id;
      // tabs/query-state: a split view holding the active tab is selected as a whole, so its
      // other tab becomes highlighted (as with tabs.create({ splitWithTabId })).
      const w = b.windows.get(tabs[0].windowId)!;
      if (tabs.some((t) => t.id === w.activeTabId)) {
        for (const t of tabs) t.highlighted = true;
        strip.highlighted(w);
      }
      return id;
    }),
    unsplit: b.apiOr('tabs', 'unsplit', (splitViewId: number) => {
      const tabs = [...b.tabs.values()].filter((t) => t.splitViewId === splitViewId);
      if (!tabs.length) throw new Error(`No split view with id: ${splitViewId}.`);
      for (const t of tabs) t.splitViewId = -1;
      return undefined;
    }),
    detectLanguage: api('tabs', 'detectLanguage', (tabId?: number) => activeOr(tabId).language ?? 'und'),

    sendMessage: api('tabs', 'sendMessage', (tabId: number, message: unknown, options?: { frameId?: number; documentId?: string }) => {
      // content/send-message: only that tab's content scripts receive it; a tab without one,
      // a frame without one, or a missing tab all fail with "Receiving end does not exist".
      const from = b.currentContext();
      const targets = messageTargets(tabId, options);
      return deliver(b, 'runtime.onMessage', from, message, senderFor(b, from, { toContentScript: true }), (c) => targets.has(c));
    }),

    connect: api('tabs', 'connect', (tabId: number, info?: { name?: string; frameId?: number; documentId?: string }) => {
      // ports/content-script, ports/no-receiver: only that tab's (frame's) content scripts answer.
      const from = b.currentContext();
      const targets = messageTargets(tabId, info);
      return openPort(b, from, info?.name ?? '', (c) => targets.has(c), senderFor(b, from, { toContentScript: true }));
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
      if (activeChanged || before.join() !== after.join()) strip.highlighted(w);
      return strip.toWindow(w, true);
    }),
  };
  return tabsApi;
}

// ---------------------------------------------------------------------------- chrome.windows

/** A state that sets the window's size (maximized, minimized, fullscreen) together with bounds. */
const stateWithBounds = (d: { state?: string; left?: number; top?: number; width?: number; height?: number }) =>
  (d.state === 'maximized' || d.state === 'minimized' || d.state === 'fullscreen') && (d.width !== undefined || d.height !== undefined || d.left !== undefined || d.top !== undefined);

export function createWindowsApi(b: Browser, strip: TabStrip) {
  const api = b.api.bind(b);
  const getInfo = (q: chrome.windows.QueryOptions | undefined) => ({ populate: !!q?.populate, types: q?.windowTypes });
  // windows/window-types: an empty windowTypes list is no filter.
  const visible = (w: WindowState, types?: string[]) => (types?.length ? types.includes(w.type) : w.type === 'normal' || w.type === 'popup' || w.type === 'panel' || w.type === 'app');

  return {
    WINDOW_ID_NONE: -1,
    WINDOW_ID_CURRENT: -2,

    // windows/window-types: windowTypes filters all three. A window of another type is as
    // if it weren't there: get fails, and getCurrent and getLastFocused give the window of a
    // listed type that had focus most recently.
    get: api('windows', 'get', (id: number, q?: chrome.windows.QueryOptions) => {
      const { populate, types } = getInfo(q);
      const w = strip.resolveWindow(id);
      if (types?.length && !visible(w, types)) throw new Error(`No window with id: ${w.id}.`);
      return strip.toWindow(w, populate);
    }),

    getCurrent: api('windows', 'getCurrent', (q?: chrome.windows.QueryOptions) => {
      const { populate, types } = getInfo(q);
      if (!types?.length) return strip.toWindow(strip.resolveWindow(undefined), populate);
      const w = strip.lastFocused((x) => visible(x, types));
      if (!w) throw new Error('No current window');
      return strip.toWindow(w, populate);
    }),

    getLastFocused: api('windows', 'getLastFocused', (q?: chrome.windows.QueryOptions) => {
      const { populate, types } = getInfo(q);
      const w = types?.length ? strip.lastFocused((x) => visible(x, types)) : b.windows.get(b.lastFocusedWindowId);
      if (!w) throw new Error('No last-focused window');
      return strip.toWindow(w, populate);
    }),

    getAll: api('windows', 'getAll', (q?: chrome.windows.QueryOptions) => {
      const { populate, types } = getInfo(q);
      return [...b.windows.values()].filter((w) => visible(w, types)).map((w) => strip.toWindow(w, populate));
    }),

    create: api('windows', 'create', (d: chrome.windows.CreateData = {}) => {
      if (stateWithBounds(d)) throw new Error('Invalid value for state');
      // windows/create-state: locking needs a permission only allowlisted extensions get.
      if ((d.state as string | undefined) === 'locked-fullscreen') throw new Error('Cannot lock window to fullscreen or close a locked fullscreen window without lockWindowFullscreenPrivate manifest permission');
      // windows/create-opener: a service worker has no window to be the opener. From a page,
      // true and false look the same to the API (no event, no openerTabId).
      if (d.setSelfAsOpener && b.currentContext() === WORKER) throw new Error('Cannot specify setSelfAsOpener Service Worker extension.');
      const urls = d.url === undefined ? [] : Array.isArray(d.url) ? d.url : [d.url];
      const moving = d.tabId !== undefined ? strip.tab(d.tabId) : undefined;
      if (d.incognito) {
        // windows/create-incognito: the extension isn't allowed in incognito. Chrome opens the
        // window, but the extension gets null and no window or tab events, and can't find
        // the window afterwards. It only sees focus leave.
        if (moving) throw new Error('Tabs can only be moved between windows in the same profile.');
        if (d.focused ?? true) strip.focusHidden();
        return null;
      }
      // windows/create-state: Chrome has no panels any more; one is made a popup.
      const type = (d.type as string | undefined) === 'panel' ? 'popup' : ((d.type as string | undefined) ?? 'normal');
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
      if (!moving || urls.length) {
        // tabs/create-events: each tab is created active (its opener is the previous tab),
        // then the first tab is activated again.
        const list = urls.length ? urls.map((u) => strip.resolveUrl(u)) : [NEW_TAB_URL];
        let prev: TabState | undefined;
        let first: TabState | undefined;
        list.forEach((url, i) => {
          const t = strip.newTab(w, i, { openerTabId: prev?.id });
          strip.navigate(t, url, 'create');
          // tabs/create-events: each insertion forgets the window's other openers.
          if (prev) strip.forgetAllOpeners(w, t);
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
      if (moving) {
        // windows/create-tab-id: the tab moves in after the URLs' tabs, and is active only
        // without them. A window left without tabs closes after the tab is activated.
        const src = strip.window(moving.windowId);
        // windows/create-tab-id: a pinned tab is unpinned as it leaves its window, before
        // onDetached; onUpdated shows it out of the strip (index -1), active, not highlighted.
        strip.detach(moving, () => {
          if (!moving.pinned) return;
          moving.pinned = false;
          b.event('tabs.onUpdated').dispatch(moving.id, { pinned: false }, { ...strip.toTab(moving), active: true, selected: true });
        });
        strip.attach(moving, w, urls.length);
        if (!urls.length) strip.activate(moving, { silent: false });
        if (!src.tabs.length) strip.closeWindow(src, false);
      }
      if (focused) strip.focusWindow(w);
      return strip.toWindow(w, true);
    }),

    update: api('windows', 'update', (id: number, u: chrome.windows.UpdateInfo) => {
      const w = strip.resolveWindow(id);
      // windows/create-state: as in create, a state other than normal takes no bounds, and a
      // minimized window can't take focus.
      if (stateWithBounds(u) || (u.state === 'minimized' && u.focused === true)) throw new Error('Invalid value for state');
      if (u.state !== undefined) {
        w.state = u.state as string;
        // windows/focus-state: minimizing drops focus, restoring takes it.
        if (u.state === 'minimized') w.focused = false;
        else if (u.focused !== false) strip.focusWindow(w);
      }
      // windows/bounds: a real change of position or size fires onBoundsChanged once.
      const before = [w.left, w.top, w.width, w.height].join();
      if (u.left !== undefined) w.left = u.left;
      if (u.top !== undefined) w.top = u.top;
      if (u.width !== undefined) w.width = u.width;
      if (u.height !== undefined) w.height = u.height;
      if ([w.left, w.top, w.width, w.height].join() !== before) b.event('windows.onBoundsChanged').dispatch(strip.toWindow(w, false));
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

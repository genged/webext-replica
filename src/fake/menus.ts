/** chrome.commands and chrome.sidePanel (and chrome.contextMenus, in context-menus.ts): browser UI the extension configures. */
import type { Browser } from './browser.js';
import { randomDocumentId, type TabStrip } from './tabs.js';

export * from './context-menus.js';

interface ManifestCommand {
  description?: string;
  suggested_key?: Record<string, string>;
}

/** commands/get-all: the manifest's commands, sorted by name, with their Linux shortcut. */
export function createCommandsApi(b: Browser) {
  return {
    getAll: b.api('commands', 'getAll', () => {
      const cmds = (b.manifest.commands ?? {}) as Record<string, ManifestCommand>;
      return Object.keys(cmds)
        .sort()
        .map((name) => {
          const key = cmds[name].suggested_key;
          return { description: cmds[name].description ?? '', name, shortcut: key?.linux ?? key?.default ?? '' };
        });
    }),
    onCommand: b.event('commands.onCommand'),
  };
}

interface PanelOptions {
  enabled?: boolean;
  path?: string;
}

/** sidePanel/options: global options from the manifest's side_panel; per-tab ones override. */
export function createSidePanelApi(b: Browser, strip: TabStrip) {
  const global: PanelOptions = { enabled: true };
  const perTab = new Map<number, PanelOptions>();
  let openPanelOnActionClick = false;
  const slashed = (path: string) => '/' + path.replace(/^\//, '');
  /**
   * sidePanel/close-tab: the page of a tab's own panel. It has one after setOptions with its
   * tabId and a path, until it is disabled.
   */
  const ownPath = (tabId?: number) => {
    const own = tabId !== undefined ? perTab.get(tabId) : undefined;
    return own?.path !== undefined && own.enabled !== false ? slashed(own.path) : undefined;
  };
  const panelsOf = (windowId: number) => b.sidePanels.get(windowId) ?? [];
  const isActive = (tabId: number) => strip.window(strip.tab(tabId).windowId).activeTabId === tabId;
  /** The panel a window shows: its active tab's own, or else the window's. */
  const shownIn = (windowId: number) => {
    const active = b.windows.get(windowId)?.activeTabId;
    return panelsOf(windowId).find((p) => p.tabId !== undefined && p.tabId === active) ?? panelsOf(windowId).find((p) => p.tabId === undefined && !p.replaced);
  };
  /** sidePanel/close-tab: the tab is looked up first, then checked against the window, which may not exist. */
  const windowOfTab = (tabId: number, windowId?: number) => {
    const t = strip.tab(tabId);
    if (windowId !== undefined && windowId !== t.windowId) throw new Error('The specified tab does not belong to the specified window.');
    return t.windowId;
  };
  type Panel = ReturnType<typeof panelsOf>[number];
  const closed = (windowId: number, { path, tabId }: Panel) =>
    b.event('sidePanel.onClosed').dispatch({ path, ...(tabId !== undefined ? { tabId } : {}), windowId });
  /**
   * sidePanel/close-tab-and-window: closing a tab's panel also unloads the window's that it
   * replaced, without another onClosed.
   */
  const close = (windowId: number, panel: Panel) => {
    b.sidePanels.set(windowId, panelsOf(windowId).filter((p) => p !== panel && !(panel.tabId !== undefined && p.replaced)));
    closed(windowId, panel);
  };
  // sidePanel/close-tab, sidePanel/close-tab-and-window: closing the tab closes its panel, and
  // closing the window closes the one it shows.
  b.closeHooks.push((t, windowId) => {
    const own = panelsOf(windowId).find((p) => p.tabId === t.id);
    if (own) close(windowId, own);
  });
  b.windowCloseHooks.push((tabs) => {
    const windowId = tabs[0]?.windowId;
    const shown = windowId !== undefined ? shownIn(windowId) : undefined;
    if (shown) closed(windowId, shown);
    b.sidePanels.delete(windowId);
  });
  const manifestPath = () => (b.manifest.side_panel as { default_path?: string } | undefined)?.default_path;
  return {
    getOptions: b.api('sidePanel', 'getOptions', (o: { tabId?: number }) => {
      const g = { enabled: global.enabled ?? true, ...((global.path ?? manifestPath()) !== undefined ? { path: global.path ?? manifestPath() } : {}) };
      if (o.tabId === undefined || !perTab.has(o.tabId)) return g;
      return { ...g, ...perTab.get(o.tabId), tabId: o.tabId };
    }),
    // sidePanel/options: neither a missing tab nor a missing file is an error.
    setOptions: b.api('sidePanel', 'setOptions', (o: { tabId?: number; enabled?: boolean; path?: string }) => {
      const { tabId, ...rest } = o;
      const target = tabId === undefined ? global : (perTab.get(tabId) ?? perTab.set(tabId, {}).get(tabId)!);
      Object.assign(target, rest);
      // sidePanel/close-tab: a tab's open panel loads its new page, and closes when disabled.
      const windowId = tabId !== undefined ? b.tabs.get(tabId)?.windowId : undefined;
      const panel = windowId !== undefined ? panelsOf(windowId).find((p) => p.tabId === tabId) : undefined;
      const path = ownPath(tabId);
      if (panel && path === undefined) close(windowId!, panel);
      else if (panel && path !== panel.path) Object.assign(panel, { path, documentId: randomDocumentId() });
      return undefined;
    }),
    getPanelBehavior: b.api('sidePanel', 'getPanelBehavior', () => ({ openPanelOnActionClick })),
    setPanelBehavior: b.api('sidePanel', 'setPanelBehavior', (o: { openPanelOnActionClick?: boolean }) => {
      if (o.openPanelOnActionClick !== undefined) openPanelOnActionClick = o.openPanelOnActionClick;
      return undefined;
    }),
    // sidePanel/open-close: onOpened and onClosed report the panel's page and window.
    open: b.api('sidePanel', 'open', (o: { windowId?: number; tabId?: number }) => {
      if (!b.contexts.inGesture()) throw new Error('`sidePanel.open()` may only be called in response to a user gesture.');
      const windowId = o.tabId !== undefined ? windowOfTab(o.tabId, o.windowId) : o.windowId;
      if (windowId === undefined || !b.windows.has(windowId)) throw new Error(`No window with id: ${o.windowId}.`);
      // sidePanel/open-tab: a tab without options of its own gets the window's panel, and the
      // event has no tabId. sidePanel/close-tab: one whose options have no path, or are
      // disabled, gets none. sidePanel/close-tab-and-window: opening the window's panel opens
      // the active tab's own, if it has one.
      const tabId = o.tabId ?? b.windows.get(windowId)!.activeTabId;
      const own = ownPath(tabId);
      if (o.tabId !== undefined && perTab.has(o.tabId) && own === undefined) throw new Error(`No active side panel for tabId: ${o.tabId}`);
      if (own !== undefined && !isActive(tabId!)) b.gateOption('sidePanel.open:inactiveTab', "opening a tab's own side panel while another tab is active isn't recorded");
      const shown = shownIn(windowId);
      if (shown && (own === undefined || shown.tabId === tabId)) return undefined;
      const panel: Panel = own !== undefined ? { path: own, documentId: randomDocumentId(), tabId } : { path: slashed(global.path ?? manifestPath() ?? ''), documentId: randomDocumentId() };
      // sidePanel/close-tab-and-window: a tab's panel replaces the window's, which stays loaded.
      if (shown) {
        shown.replaced = true;
        closed(windowId, shown);
      }
      b.sidePanels.set(windowId, [...panelsOf(windowId), panel]);
      b.event('sidePanel.onOpened').dispatch({ path: panel.path, ...(own !== undefined ? { tabId } : {}), windowId });
      return undefined;
    }),
    getLayout: b.apiOr('sidePanel', 'getLayout', () => ({ side: 'right' })),
    // sidePanel/close: closing a window's panel succeeds even when none is open. sidePanel/close-tab:
    // so does closing a tab's, if the tab has one of its own; neither closes the other's.
    close: b.api('sidePanel', 'close', (o: { tabId?: number; windowId?: number }) => {
      if (o.tabId === undefined && o.windowId === undefined) throw new Error('At least one of `tabId` and `windowId` must be provided');
      if (o.tabId === undefined) {
        if (!b.windows.has(o.windowId!)) throw new Error(`No window with id: ${o.windowId}.`);
        const shown = shownIn(o.windowId!);
        if (shown && shown.tabId === undefined) close(o.windowId!, shown);
        return undefined;
      }
      const windowId = windowOfTab(o.tabId, o.windowId);
      if (ownPath(o.tabId) === undefined) throw new Error(`No active tab-specific side panel for tabId: ${o.tabId}`);
      const panel = panelsOf(windowId).find((p) => p.tabId === o.tabId);
      if (panel && !isActive(o.tabId)) b.gateOption('sidePanel.close:inactiveTab', "closing a tab's side panel while another tab is active isn't recorded");
      if (panel) close(windowId, panel);
      return undefined;
    }),
    onOpened: b.event('sidePanel.onOpened'),
    onClosed: b.event('sidePanel.onClosed'),
  };
}

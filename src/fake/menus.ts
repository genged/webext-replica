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
  /** Windows whose side panel is open, with the page it shows (runtime.getContexts lists them). */
  const open = b.sidePanels;
  const panelPath = (tabId?: number) => {
    const p = (tabId !== undefined ? perTab.get(tabId)?.path : undefined) ?? global.path ?? manifestPath() ?? '';
    return '/' + p.replace(/^\//, '');
  };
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
      const windowId = o.windowId ?? (o.tabId !== undefined ? strip.tab(o.tabId).windowId : undefined);
      if (windowId === undefined || !b.windows.has(windowId)) throw new Error(`No window with id: ${o.windowId}.`);
      if (!open.has(windowId)) {
        const path = panelPath(o.tabId);
        open.set(windowId, { path, documentId: randomDocumentId() });
        // sidePanel/open-tab: a tab without a panel of its own (setOptions with its tabId) gets
        // the window's panel, and the event has no tabId. A tab-specific panel isn't recorded.
        const tabSpecific = o.tabId !== undefined && perTab.get(o.tabId)?.path !== undefined;
        b.event('sidePanel.onOpened').dispatch({ path, ...(tabSpecific ? { tabId: o.tabId } : {}), windowId });
      }
      return undefined;
    }),
    getLayout: b.apiOr('sidePanel', 'getLayout', () => ({ side: 'right' })),
    // sidePanel/close: closing a window's panel succeeds even when none is open; a tab's needs
    // a tab-specific panel that is open (open() needs a user gesture, so none ever is).
    close: b.api('sidePanel', 'close', (o: { tabId?: number; windowId?: number }) => {
      if (o.tabId === undefined && o.windowId === undefined) throw new Error('At least one of `tabId` and `windowId` must be provided');
      if (o.windowId !== undefined && !b.windows.has(o.windowId)) throw new Error(`No window with id: ${o.windowId}.`);
      if (o.tabId !== undefined) throw new Error(`No active tab-specific side panel for tabId: ${o.tabId}`);
      const path = open.get(o.windowId!)?.path;
      if (path !== undefined) {
        open.delete(o.windowId!);
        b.event('sidePanel.onClosed').dispatch({ path, windowId: o.windowId });
      }
      return undefined;
    }),
    onOpened: b.event('sidePanel.onOpened'),
    onClosed: b.event('sidePanel.onClosed'),
  };
}

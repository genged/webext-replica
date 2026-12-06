/** chrome.contextMenus, chrome.commands and chrome.sidePanel: browser UI the extension configures. */
import { isValidPattern, matchPattern, type Browser } from './browser.js';
import { randomDocumentId, type TabStrip } from './tabs.js';

export interface MenuItem {
  id: string;
  parentId?: string;
  [prop: string]: unknown;
}

export class MenuState {
  items = new Map<string, MenuItem>();
}

const PATTERN_PROPS = ['documentUrlPatterns', 'targetUrlPatterns'] as const;

/** contextMenus/patterns: the first invalid pattern's error, document patterns before target patterns. */
function patternError(props: Record<string, unknown>, key: (typeof PATTERN_PROPS)[number]): string | undefined {
  const bad = ((props[key] as string[] | undefined) ?? []).find((p) => !isValidPattern(p));
  return bad === undefined ? undefined : `Invalid url pattern '${bad}'`;
}

/** What the pointer was over when the menu opened. */
export interface MenuTarget {
  linkUrl?: string;
}

/**
 * Whether a right-click on `target` in a page at `pageUrl` shows the item.
 * contextMenus/shown: not when `visible` is false, or when it has documentUrlPatterns and none
 * matches the page; an empty list is no restriction. contextMenus/link: on a link, an "all"
 * item is shown whatever its targetUrlPatterns; a "link" item when it has no
 * targetUrlPatterns or one matches the link's URL; a "page" item (the default) is not. On the
 * page itself, "page" and "all" items are shown and targetUrlPatterns are ignored.
 */
export function menuShows(item: MenuItem, pageUrl: string | undefined, target: MenuTarget = {}): boolean {
  if (item.visible === false) return false;
  const contexts = (item.contexts as string[] | undefined) ?? ['page'];
  const matches = (patterns: unknown, url: string | undefined) => {
    const list = (patterns as string[] | undefined) ?? [];
    return list.length === 0 || (url !== undefined && list.some((p) => matchPattern(p, url)));
  };
  const inContext =
    contexts.includes('all') ||
    (target.linkUrl !== undefined ? contexts.includes('link') && matches(item.targetUrlPatterns, target.linkUrl) : contexts.includes('page'));
  return inContext && matches(item.documentUrlPatterns, pageUrl);
}

/**
 * contextMenus/items: create returns the ID synchronously and reports errors through the
 * callback's runtime.lastError; update and remove reject. Error texts have no period.
 */
export function createContextMenusApi(b: Browser, s: MenuState) {
  const notFound = (id: unknown) => new Error(`Cannot find menu item with id ${id}`);
  const create = b.api('contextMenus', 'create', () => undefined, { sync: true });
  const removeTree = (id: string) => {
    for (const child of [...s.items.values()].filter((i) => i.parentId === id)) removeTree(child.id);
    s.items.delete(id);
  };
  return {
    ACTION_MENU_TOP_LEVEL_LIMIT: 6,
    create: Object.assign(
      function (props: Record<string, unknown>, callback?: () => void) {
        create(props, callback); // argument validation (throws synchronously)
        const context = b.currentContext();
        let error: string | undefined;
        if (props.id === undefined) {
          error = 'Extensions using event pages or Service Workers must pass an id parameter to chrome.contextMenus.create';
        } else if (s.items.has(String(props.id))) error = `Cannot create item with duplicate id ${props.id}`;
        // contextMenus/patterns: an invalid pattern is reported after a duplicate id and before a
        // missing parent, and the item is not created.
        else if ((error = patternError(props, 'documentUrlPatterns') ?? patternError(props, 'targetUrlPatterns'))) void 0;
        else if (props.parentId !== undefined && !s.items.has(String(props.parentId))) error = `Cannot find menu item with id ${props.parentId}`;
        if (!error) {
          // contextMenus/items: onclick is accepted (and never called: clicks go to onClicked).
          const { onclick: _ignored, ...rest } = props;
          s.items.set(String(props.id), { ...rest, id: String(props.id), ...(props.parentId !== undefined ? { parentId: String(props.parentId) } : {}) });
        }
        if (callback) {
          b.track(
            Promise.resolve().then(() =>
              b.runIn(context, () => {
                b.lastError = error ? { message: error } : undefined;
                try {
                  callback();
                } finally {
                  b.lastError = undefined;
                }
              }),
            ),
          );
        }
        return props.id;
      },
      {},
    ),
    update: b.api('contextMenus', 'update', (id: string | number, props: Record<string, unknown>) => {
      const item = s.items.get(String(id));
      if (!item) throw notFound(id);
      const { onclick: _ignored, documentUrlPatterns: _doc, targetUrlPatterns: _target, ...rest } = props;
      Object.assign(item, rest);
      // contextMenus/patterns: an update with an invalid pattern rejects, but what came before
      // the bad list has been applied: the other properties, and valid documentUrlPatterns
      // when it's the targetUrlPatterns that are invalid.
      for (const key of PATTERN_PROPS) {
        const error = patternError(props, key);
        if (error) throw new Error(error);
        if (props[key] !== undefined) item[key] = props[key];
      }
      return undefined;
    }),
    remove: b.api('contextMenus', 'remove', (id: string | number) => {
      if (!s.items.has(String(id))) throw notFound(id);
      removeTree(String(id));
      return undefined;
    }),
    removeAll: b.api('contextMenus', 'removeAll', () => {
      s.items.clear();
      return undefined;
    }),
    onClicked: b.event('contextMenus.onClicked'),
  };
}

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

export interface MenuClickOptions {
  tabId?: number;
  selectionText?: string;
  linkUrl?: string;
  srcUrl?: string;
  mediaType?: string;
  editable?: boolean;
}

/**
 * The user clicks a context menu item (contextMenus/click): onClicked gets the item, the page
 * and frame URLs and frame 0, with the tab; a checkbox or radio item toggles first.
 * (contextMenus/link: a click on a link adds its linkUrl.)
 */
export function clickMenuItem(b: Browser, s: MenuState, strip: TabStrip, menuItemId: string | number, opts: MenuClickOptions = {}) {
  const item = s.items.get(String(menuItemId));
  if (!item) throw new Error(`replica.user.clickMenuItem: no menu item with id ${menuItemId}`);
  const w = strip.resolveWindow(undefined);
  const t = b.tabs.get(opts.tabId ?? w.activeTabId!);
  const info: Record<string, unknown> = { editable: opts.editable ?? false, frameId: 0, frameUrl: t?.url, menuItemId: item.id, pageUrl: t?.url };
  if (item.parentId !== undefined) info.parentMenuItemId = item.parentId;
  for (const k of ['selectionText', 'linkUrl', 'srcUrl', 'mediaType'] as const) if (opts[k] !== undefined) info[k] = opts[k];
  if (item.type === 'checkbox' || item.type === 'radio') {
    info.wasChecked = !!item.checked;
    item.checked = item.type === 'radio' ? true : !item.checked;
    info.checked = item.checked;
  }
  const tab = t && strip.toTab(t);
  b.contexts.withGesture(() => b.event('contextMenus.onClicked').dispatch(info, tab));
}

/**
 * Why a user couldn't click the item (replica.user.clickMenuItem throws it), or undefined.
 * contextMenus/shown and contextMenus/link measured a right-click on a page and on a link, so
 * the item's contexts and targetUrlPatterns are only checked for those two, and for top-level
 * items: for a child item, or with a selection, media or an editable field in `opts`, only
 * `enabled`, `visible` and documentUrlPatterns are.
 */
export function menuItemBlocked(b: Browser, s: MenuState, strip: TabStrip, menuItemId: string | number, opts: MenuClickOptions = {}): string | undefined {
  const item = s.items.get(String(menuItemId));
  if (!item) return undefined; // clickMenuItem reports it
  const pageUrl = b.tabs.get(opts.tabId ?? strip.resolveWindow(undefined).activeTabId!)?.url;
  if (item.visible === false) return 'is hidden (visible: false)';
  if (item.enabled === false) return 'is disabled (enabled: false)';
  const anywhere = { ...item, contexts: ['all'] };
  if (!menuShows(anywhere, pageUrl)) return `has documentUrlPatterns that don't match the page ${pageUrl}`;
  if (item.parentId !== undefined || opts.selectionText !== undefined || opts.srcUrl !== undefined || opts.mediaType !== undefined || opts.editable) return undefined;
  if (menuShows(item, pageUrl, { linkUrl: opts.linkUrl })) return undefined;
  const contexts = JSON.stringify((item.contexts as string[] | undefined) ?? ['page']);
  if (opts.linkUrl === undefined) return `has contexts ${contexts}, which a right-click on the page itself doesn't show (pass linkUrl, selectionText, srcUrl or editable for what was clicked)`;
  if (!menuShows({ ...item, targetUrlPatterns: undefined }, pageUrl, { linkUrl: opts.linkUrl })) return `has contexts ${contexts}, which a right-click on a link doesn't show`;
  return `has targetUrlPatterns that don't match the link ${opts.linkUrl}`;
}

/**
 * A right-click in the page (on a link, with `target.linkUrl`), then keys in the menu: a
 * letter picks the extension's top-level item whose title starts with it, if the menu shows
 * it (menuShows) and it is enabled (contextMenus/shown: a disabled item can't be picked), and
 * the menu closes; later keys go to the page (contextMenus/click's Return, after its letter).
 * Chrome's own items are not modeled (tests should pick a letter none of them starts with),
 * nor is the submenu Chrome makes when the extension has several top-level items.
 */
export function contextMenuKeys(b: Browser, s: MenuState, strip: TabStrip, keys: string[], target: MenuTarget = {}) {
  const pageUrl = b.tabs.get(strip.resolveWindow(undefined).activeTabId!)?.url;
  const shown = [...s.items.values()].filter((i) => i.parentId === undefined && menuShows(i, pageUrl, target));
  for (const k of keys) {
    if (k.length !== 1) return; // Escape closes the menu; Return with nothing selected does nothing
    const picked = shown.find((i) => i.enabled !== false && String(i.title ?? '').toLowerCase().startsWith(k.toLowerCase()));
    if (picked) return clickMenuItem(b, s, strip, picked.id, target);
  }
}

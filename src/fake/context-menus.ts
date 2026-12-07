/** chrome.contextMenus: the items, what a right-click shows, and what a click on one reports. */
import { isValidPattern, matchPattern, type Browser } from './browser.js';
import type { TabStrip } from './tabs.js';

export interface MenuItem {
  id: string;
  parentId?: string;
  [prop: string]: unknown;
}

/** The items, in the order Chrome lists them: a moved item goes to the end (MenuState.move). */
export class MenuState {
  items = new Map<string, MenuItem>();

  /** An item's siblings, itself included, in order. */
  siblings(parentId: string | undefined): MenuItem[] {
    return [...this.items.values()].filter((i) => i.parentId === parentId);
  }

  /** The run of adjacent radio items `item` is in (contextMenus/radio: a separator or normal item ends one). */
  run(item: MenuItem): MenuItem[] {
    if (item.type !== 'radio') return [];
    const list = this.siblings(item.parentId);
    let start = list.indexOf(item);
    let end = start;
    while (start > 0 && list[start - 1].type === 'radio') start--;
    while (end < list.length - 1 && list[end + 1].type === 'radio') end++;
    return list.slice(start, end + 1);
  }

  /** A radio item checked: the others in its run are unchecked (contextMenus/radio: create, update and a click). */
  select(item: MenuItem) {
    for (const other of this.run(item)) other.checked = other === item;
  }

  /**
   * The first item of each run in the list with none checked is checked: after a create, a
   * remove or a move, every run in the list, not only the item's (contextMenus/radio-runs:
   * "split, then a new run created after", "split, then Bay removed"; radio-moves).
   */
  sanitize(parentId: string | undefined) {
    const seen = new Set<MenuItem>();
    for (const item of this.siblings(parentId)) {
      if (item.type !== 'radio' || seen.has(item)) continue;
      const run = this.run(item);
      run.forEach((i) => seen.add(i));
      if (!run.some((i) => i.checked)) run[0].checked = true;
    }
  }

  /** Move an item (and so its subtree) to the end of a new parent's children. */
  move(item: MenuItem, parentId: string) {
    this.items.delete(item.id);
    item.parentId = parentId;
    this.items.set(item.id, item);
  }

  isDescendant(id: string, of: string): boolean {
    for (let p = this.items.get(id)?.parentId; p !== undefined; p = this.items.get(p)?.parentId) if (p === of) return true;
    return false;
  }
}

const PATTERN_PROPS = ['documentUrlPatterns', 'targetUrlPatterns'] as const;

/** contextMenus/patterns: the first invalid pattern's error, document patterns before target patterns. */
function patternError(props: Record<string, unknown>, key: (typeof PATTERN_PROPS)[number]): string | undefined {
  const bad = ((props[key] as string[] | undefined) ?? []).find((p) => !isValidPattern(p));
  return bad === undefined ? undefined : `Invalid url pattern '${bad}'`;
}

/** contextMenus/contexts: only 'launcher' is refused (MV3 accepts browser_action and page_action, which never show). */
function contextsError(props: Record<string, unknown>): string | undefined {
  return (props.contexts as string[] | undefined)?.includes('launcher') ? "Only packaged apps are allowed to use 'launcher' context" : undefined;
}

/**
 * What was right-clicked: the page itself (nothing set), or in it a link, selected text, a
 * text field, an image, video or audio player, or a subframe (`frame`: its frameId and URL;
 * the replica has no subframes of its own); or, with `on`, the extension's toolbar button
 * or a tab in the tab strip.
 */
export interface MenuTarget {
  linkUrl?: string;
  selectionText?: string;
  editable?: boolean;
  srcUrl?: string;
  mediaType?: 'image' | 'video' | 'audio';
  frame?: { frameId: number; url: string };
  on?: 'action' | 'tab';
}

/**
 * The contexts a right-click on `target` shows (contextMenus/targets-*): "all" everywhere but
 * on a tab, so on the toolbar button too; "page" on the page or in a frame, but not on a link,
 * selected text, a text field or media; "frame" in a frame; the others on what they name.
 * "browser_action" and "page_action" never show in MV3. (Combinations, like a link in a
 * frame, weren't recorded: they are each context that applies.)
 */
function contextsOf(target: MenuTarget): string[] {
  if (target.on === 'action') return ['action', 'all'];
  if (target.on === 'tab') return ['tab'];
  const out = ['all'];
  if (target.linkUrl !== undefined) out.push('link');
  if (target.selectionText !== undefined) out.push('selection');
  if (target.editable) out.push('editable');
  if (target.mediaType) out.push(target.mediaType);
  if (out.length === 1) out.push('page');
  if (target.frame) out.push('frame');
  return out;
}

/**
 * Whether a right-click on `target` in a page at `pageUrl` shows the item.
 * contextMenus/shown: not when `visible` is false, or when it has documentUrlPatterns and none
 * matches the document (contextMenus/targets-frame: in a frame, the frame's URL); an empty
 * list is no restriction. On the toolbar button or a tab, both kinds of pattern are ignored
 * (contextMenus/targets-ui).
 * targetUrlPatterns restrict a "link" item to links (contextMenus/link) and an "image",
 * "video" or "audio" item to media (contextMenus/targets-media) whose URL matches; an "all"
 * item, and every other context, ignore them.
 */
export function menuShows(item: MenuItem, pageUrl: string | undefined, target: MenuTarget = {}): boolean {
  if (item.visible === false) return false;
  const contexts = (item.contexts as string[] | undefined) ?? ['page'];
  const matches = (patterns: unknown, url: string | undefined) => {
    const list = (patterns as string[] | undefined) ?? [];
    return list.length === 0 || (url !== undefined && list.some((p) => matchPattern(p, url)));
  };
  const offered = contextsOf(target);
  const targetUrl = (ctx: string) => (ctx === 'link' ? target.linkUrl : ctx === target.mediaType ? target.srcUrl : undefined);
  const inContext = contexts.some((ctx) => {
    if (!offered.includes(ctx)) return false;
    const url = targetUrl(ctx);
    return ctx === 'all' || url === undefined || matches(item.targetUrlPatterns, url);
  });
  return inContext && (target.on !== undefined || matches(item.documentUrlPatterns, target.frame?.url ?? pageUrl));
}

/**
 * contextMenus/items: create returns the ID synchronously and reports errors through the
 * callback's runtime.lastError; update and remove reject. Error texts have no period.
 */
export function createContextMenusApi(b: Browser, s: MenuState) {
  const notFound = (id: unknown) => new Error(`Cannot find menu item with id ${id}`);
  const create = b.api('contextMenus', 'create', () => undefined, { sync: true });
  const removeTree = (id: string) => {
    for (const child of s.siblings(id)) removeTree(child.id);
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
        // contextMenus/contexts: 'launcher' after a duplicate id, before an invalid pattern.
        // contextMenus/patterns: an invalid pattern is reported after a duplicate id and before a
        // missing parent, and the item is not created.
        else if ((error = contextsError(props) ?? patternError(props, 'documentUrlPatterns') ?? patternError(props, 'targetUrlPatterns'))) void 0;
        else if (props.parentId !== undefined && !s.items.has(String(props.parentId))) error = `Cannot find menu item with id ${props.parentId}`;
        if (!error) {
          // contextMenus/items: onclick is accepted (and never called: clicks go to onClicked).
          // contextMenus/radio: `checked` on a normal item is kept (it shows if it becomes a checkbox).
          const { onclick: _ignored, ...rest } = props;
          const item: MenuItem = { ...rest, id: String(props.id), ...(props.parentId !== undefined ? { parentId: String(props.parentId) } : {}) };
          s.items.set(item.id, item);
          // contextMenus/radio: a new checked radio item unchecks the rest of its run; a run
          // with none checked gets its first item checked.
          if (item.type === 'radio') {
            if (item.checked) s.select(item);
            s.sanitize(item.parentId);
          }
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
    /**
     * Properties apply in order, and one that fails rejects the update with what came before
     * it applied: type, title, checked (contextMenus/radio: title before it), visible and
     * enabled, contexts (contextMenus/update-type: 'launcher'), parentId
     * (contextMenus/update-parent), then the URL patterns (contextMenus/patterns).
     */
    update: b.api('contextMenus', 'update', (id: string | number, props: Record<string, unknown>) => {
      const item = s.items.get(String(id));
      if (!item) throw notFound(id);
      let radioChanged = false;
      if (props.type !== undefined && props.type !== (item.type ?? 'normal')) {
        radioChanged = props.type === 'radio' || item.type === 'radio';
        item.type = props.type;
      }
      if (props.title !== undefined) item.title = props.title;
      if (props.checked !== undefined) {
        if (props.checked && item.type !== 'checkbox' && item.type !== 'radio') throw new Error('Only items with type "radio" or "checkbox" can be checked');
        if (!!props.checked !== !!item.checked) {
          item.checked = props.checked;
          radioChanged ||= item.type === 'radio';
        }
      }
      if (props.visible !== undefined) item.visible = props.visible;
      if (props.enabled !== undefined) item.enabled = props.enabled;
      const contextsErr = contextsError(props);
      if (contextsErr) throw new Error(contextsErr);
      if (props.contexts !== undefined) item.contexts = props.contexts;
      if (props.parentId !== undefined) {
        const parentId = String(props.parentId);
        if (!s.items.has(parentId)) throw notFound(props.parentId);
        // contextMenus/update-parent: into itself or its own subtree fails, with no message of its own.
        if (parentId === item.id || s.isDescendant(parentId, item.id)) throw new Error('Unknown error.');
        const from = item.parentId;
        s.move(item, parentId);
        // contextMenus/radio-moves: a checked radio item moved in unchecks the others in its
        // new run, and the run it left gets one checked.
        if (item.type === 'radio' && item.checked) s.select(item);
        s.sanitize(from);
        s.sanitize(parentId);
      }
      for (const key of PATTERN_PROPS) {
        const error = patternError(props, key);
        if (error) throw new Error(error);
        if (props[key] !== undefined) item[key] = props[key];
      }
      // contextMenus/radio-runs: a radio item that became checked unchecks the rest of its run.
      // One left unchecked (by update, or made a radio item) in a run with none checked is
      // checked again: unchecking the only checked item does nothing. Other runs in the list,
      // and the runs around an item that stops being a radio item, are left as they are.
      if (radioChanged && item.type === 'radio') {
        if (item.checked || !s.run(item).some((i) => i.checked)) s.select(item);
      }
      return undefined;
    }),
    remove: b.api('contextMenus', 'remove', (id: string | number) => {
      const item = s.items.get(String(id));
      if (!item) throw notFound(id);
      removeTree(item.id);
      // contextMenus/radio-runs: the checked item removed, the first of its run is checked.
      s.sanitize(item.parentId);
      return undefined;
    }),
    removeAll: b.api('contextMenus', 'removeAll', () => {
      s.items.clear();
      return undefined;
    }),
    onClicked: b.event('contextMenus.onClicked'),
  };
}

export interface MenuClickOptions extends MenuTarget {
  tabId?: number;
}

/**
 * The user clicks a context menu item (contextMenus/click): onClicked gets the item, the page
 * and frame URLs and frame 0, with the tab; a checkbox toggles first, and a radio item is
 * checked and the rest of its run unchecked (contextMenus/radio). What was right-clicked
 * adds to it (contextMenus/targets-*): a link's linkUrl, the selectionText, media's
 * mediaType and srcUrl, `editable: true` for a text field, and a subframe's frameId and URL.
 * On the toolbar button there is no page or frame; on a tab, the tab's pageUrl and no frame.
 */
export function clickMenuItem(b: Browser, s: MenuState, strip: TabStrip, menuItemId: string | number, opts: MenuClickOptions = {}) {
  const item = s.items.get(String(menuItemId));
  if (!item) throw new Error(`replica.user.clickMenuItem: no menu item with id ${menuItemId}`);
  const w = strip.resolveWindow(undefined);
  const t = b.tabs.get(opts.tabId ?? w.activeTabId!);
  const info: Record<string, unknown> = { editable: opts.editable ?? false, menuItemId: item.id };
  if (opts.on !== 'action') info.pageUrl = t?.url;
  if (opts.on === undefined) Object.assign(info, { frameId: opts.frame?.frameId ?? 0, frameUrl: opts.frame?.url ?? t?.url });
  if (item.parentId !== undefined) info.parentMenuItemId = item.parentId;
  for (const k of ['selectionText', 'linkUrl', 'srcUrl', 'mediaType'] as const) if (opts[k] !== undefined) info[k] = opts[k];
  if (item.type === 'checkbox' || item.type === 'radio') {
    info.wasChecked = !!item.checked;
    if (item.type === 'radio') s.select(item);
    else item.checked = !item.checked;
    info.checked = item.checked;
  }
  const tab = t && strip.toTab(t);
  b.contexts.withGesture(() => b.event('contextMenus.onClicked').dispatch(info, tab));
}

/**
 * Why a user couldn't click the item (replica.user.clickMenuItem throws it), or undefined:
 * it is hidden or disabled, a parent of it isn't shown, or a right-click on `opts` doesn't
 * show it (menuShows).
 */
export function menuItemBlocked(b: Browser, s: MenuState, strip: TabStrip, menuItemId: string | number, opts: MenuClickOptions = {}): string | undefined {
  const item = s.items.get(String(menuItemId));
  if (!item) return undefined; // clickMenuItem reports it
  const pageUrl = b.tabs.get(opts.tabId ?? strip.resolveWindow(undefined).activeTabId!)?.url;
  if (item.visible === false) return 'is hidden (visible: false)';
  if (item.enabled === false) return 'is disabled (enabled: false)';
  if (item.type === 'separator') return 'is a separator';
  const docUrl = opts.frame?.url ?? pageUrl;
  if (opts.on === undefined && !menuShows({ ...item, contexts: ['all'] }, pageUrl, opts)) return `has documentUrlPatterns that don't match the ${opts.frame ? 'frame' : 'page'} ${docUrl}`;
  for (let p = item.parentId; p !== undefined; p = s.items.get(p)?.parentId) {
    const parent = s.items.get(p)!;
    if (!menuShows(parent, pageUrl, opts) || parent.enabled === false || !isSubmenu(parent)) return `is under ${p}, which this right-click doesn't open`;
  }
  if (menuShows(item, pageUrl, opts)) return undefined;
  const contexts = JSON.stringify((item.contexts as string[] | undefined) ?? ['page']);
  const clicked = opts.on === 'action' ? 'the toolbar button' : opts.on === 'tab' ? 'a tab' : `${describe(opts)}`;
  if (!menuShows({ ...item, targetUrlPatterns: undefined }, pageUrl, opts)) {
    return `has contexts ${contexts}, which a right-click on ${clicked} doesn't show (pass linkUrl, selectionText, srcUrl and mediaType, editable, frame or on for what was clicked)`;
  }
  return opts.linkUrl !== undefined ? `has targetUrlPatterns that don't match the link ${opts.linkUrl}` : `has targetUrlPatterns that don't match the ${opts.mediaType} ${opts.srcUrl}`;
}

function describe(opts: MenuTarget) {
  const media = opts.mediaType === 'image' ? 'an image' : opts.mediaType === 'video' ? 'a video' : 'an audio player';
  const what = opts.linkUrl !== undefined ? 'a link' : opts.selectionText !== undefined ? 'selected text' : opts.editable ? 'a text field' : opts.mediaType ? media : 'the page itself';
  return opts.frame ? `${what} in a frame` : what;
}

/**
 * contextMenus/update-type: an item with children opens a submenu only while it is a normal
 * item (a checkbox with children is clicked like any checkbox; a separator isn't offered).
 */
function isSubmenu(item: MenuItem) {
  return item.type === undefined || item.type === 'normal';
}

/**
 * A right-click on `target`, then keys in the menu (contextMenus/shown, link, radio and
 * targets-*): a letter picks the extension's item whose title starts with it, at the
 * current level, if the menu shows it (menuShows) and it is enabled; the menu closes. An
 * item with children opens its submenu instead, and the next letter picks in that one
 * (contextMenus/update-parent); a submenu with nothing to pick shows "(empty)"
 * (contextMenus/update-type). Two items starting with the letter: neither is picked
 * (contextMenus/update-parent, "Rose" and "Rue"). Another key ends it: Escape closes the
 * menu; Return with nothing selected does nothing, and later keys go to the page
 * (contextMenus/click). Chrome's own items are not modeled (tests should pick a letter none
 * of them starts with), nor is the submenu Chrome makes when the extension has several
 * top-level items. Children are filtered like top-level items (not recorded on their own).
 */
export function contextMenuKeys(b: Browser, s: MenuState, strip: TabStrip, keys: string[], target: MenuTarget = {}) {
  const pageUrl = b.tabs.get(strip.resolveWindow(undefined).activeTabId!)?.url;
  let level: string | undefined = undefined;
  for (const k of keys) {
    if (k.length !== 1) return;
    const offered: MenuItem[] = s.siblings(level).filter((i) => i.type !== 'separator' && i.enabled !== false && menuShows(i, pageUrl, target));
    const matching: MenuItem[] = offered.filter((i) => String(i.title ?? '').toLowerCase().startsWith(k.toLowerCase()));
    if (matching.length > 1) return;
    const picked: MenuItem | undefined = matching[0];
    if (!picked) continue;
    if (isSubmenu(picked) && s.siblings(picked.id).length > 0) {
      level = picked.id;
      continue;
    }
    return clickMenuItem(b, s, strip, picked.id, target);
  }
}

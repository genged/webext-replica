/** chrome.notifications and chrome.action: what the user sees and clicks. */
import type { Browser } from './browser.js';
import { randomDocumentId, type TabStrip } from './tabs.js';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

type RGBA = [number, number, number, number];
type Scope = number | 'default';

export class UiState {
  notifications = new Map<string, chrome.notifications.NotificationOptions>();
  /** Every notification shown so far, in order. */
  shown: Array<{ id: string; options: chrome.notifications.NotificationOptions }> = [];
  badgeText = new Map<Scope, string>();
  badgeColor = new Map<Scope, RGBA>();
  badgeTextColor = new Map<Scope, RGBA>();
  title = new Map<Scope, string>();
  popup = new Map<Scope, string>();
  enabled = new Map<Scope, boolean>();
  /** The user blocked the extension's notifications (notifications/settings). */
  notificationsBlocked = false;
  /** Whether the user pinned the toolbar button (action.getUserSettings). */
  onToolbar = false;
  /** The popup action.openPopup() opened, if any. */
  popupOpen?: string;
}

interface Bitmap {
  width: number;
  height: number;
  data?: ArrayBuffer | ArrayBufferView;
}
type Options = Omit<chrome.notifications.NotificationOptions, 'buttons'> & {
  iconBitmap?: Bitmap;
  imageBitmap?: Bitmap;
  appIconMaskBitmap?: Bitmap;
  appIconMaskUrl?: string;
  buttons?: Array<{ title: string; iconUrl?: string; iconBitmap?: Bitmap }>;
};

/** A caller's bitmaps that no URL of the same image replaces (Chrome loads the URL into it). */
function ownBitmaps(o: Options): Bitmap[] {
  const own = [!o.iconUrl && o.iconBitmap, !o.imageUrl && o.imageBitmap, !o.appIconMaskUrl && o.appIconMaskBitmap, ...(o.buttons ?? []).map((x) => !x.iconUrl && x.iconBitmap)];
  return own.filter((x): x is Bitmap => !!x);
}

/**
 * notifications/bitmaps, from the service worker: a bitmap with data (an ArrayBuffer or any
 * view, of any size) makes create and update resolve undefined and change nothing, even
 * for a notification that isn't there. Chrome never shows it.
 */
const bitmapWithData = (o: Options) => ownBitmaps(o).some((x) => x.data !== undefined);

/** notifications/bitmaps: without data, an iconBitmap or appIconMaskBitmap makes update false. */
const refusedOnUpdate = (o: Options) => (!o.iconUrl && !!o.iconBitmap) || (!o.appIconMaskUrl && !!o.appIconMaskBitmap);

/**
 * notifications/bitmaps: otherwise a bitmap is no image. On create, a notification whose
 * only icon is an iconBitmap without data has no icon (not shown); one with an imageBitmap
 * without data has no picture.
 */
function withoutBitmaps(o: Options): Options {
  const { iconBitmap: _i, imageBitmap: _m, appIconMaskBitmap: _a, ...rest } = o;
  if (rest.buttons) rest.buttons = rest.buttons.map(({ iconBitmap: _b, ...x }) => x);
  return rest;
}

/**
 * What a notification's type lets it have, on create and on update (notifications/priority,
 * notifications/update-fields): no priority below 0, a picture only on an image notification,
 * progress (0 to 100) only on a progress one, items only on a list. An empty list of items
 * is no items.
 */
function allowed(o: Options): boolean {
  if (o.priority !== undefined && o.priority < 0) return false;
  if (o.imageUrl && o.type !== 'image') return false;
  if (o.progress !== undefined && (o.type !== 'progress' || o.progress < 0 || o.progress > 100)) return false;
  if (o.items?.length && o.type !== 'list') return false;
  return true;
}

/**
 * Whether Chrome would display a new notification. notifications/lifecycle: an incomplete
 * one (no icon or message, a list without items) still resolves with its ID but is never
 * shown or listed. notifications/update-fields: nor is an image notification without a
 * picture; a progress notification doesn't need its progress.
 */
function displayable(o: Options): boolean {
  if (!o.type || o.title === undefined || o.message === undefined || !o.iconUrl) return false;
  if (o.type === 'list' && !o.items?.length) return false;
  if (o.type === 'image' && !o.imageUrl) return false;
  return allowed(o);
}

/** Image files by their first bytes: PNG, JPEG, GIF, WebP, BMP, ICO; and SVG by its name. */
function isImageFile(file: string): boolean {
  if (/\.svg$/i.test(file)) return true;
  const head = readFileSync(file).subarray(0, 12);
  const starts = (...bytes: number[]) => bytes.every((x, i) => head[i] === x);
  return starts(0x89, 0x50, 0x4e, 0x47) || starts(0xff, 0xd8, 0xff) || starts(0x47, 0x49, 0x46, 0x38) || (starts(0x52, 0x49, 0x46, 0x46) && head.subarray(8, 12).toString('latin1') === 'WEBP') || starts(0x42, 0x4d) || starts(0, 0, 1, 0);
}

/**
 * Chrome loads every image a notification names before anything else (notifications/image-urls):
 * iconUrl, imageUrl, appIconMaskUrl and each button's iconUrl. A file missing from the
 * extension, a file that isn't an image and a data: URL that isn't one fail the call; an
 * empty URL is no image. Files are checked when the replica knows the extension's folder
 * (extensionRoot). An image on the web is taken to load: the replica can't know.
 */
function loadImages(b: Browser, o: Options) {
  const own = `chrome-extension://${b.extensionId}/`;
  for (const url of [o.iconUrl, o.imageUrl, o.appIconMaskUrl, ...(o.buttons ?? []).map((x) => x.iconUrl)]) {
    if (!url) continue;
    let ok = true;
    if (url.startsWith('data:')) ok = url.startsWith('data:image/');
    else if (url.startsWith(own) || !/^[a-z][a-z0-9+.-]*:/i.test(url)) {
      if (!b.options.extensionRoot) continue;
      const path = (url.startsWith(own) ? url.slice(own.length) : url).replace(/^\//, '').replace(/[?#].*$/, '');
      const file = join(b.options.extensionRoot, decodeURIComponent(path));
      ok = existsSync(file) && statSync(file).isFile() && isImageFile(file);
    }
    if (!ok) throw new Error('Unable to download all specified images.');
  }
}

export function createNotificationsApi(b: Browser, s: UiState) {
  const api = b.api.bind(b);
  return {
    create: api('notifications', 'create', (id: string | undefined, options: Options) => {
      // notifications/settings: while blocked, create quietly shows nothing and gives no ID.
      if (s.notificationsBlocked) return undefined;
      loadImages(b, options);
      if (bitmapWithData(options)) return undefined;
      // notifications/lifecycle: a generated ID is a random UUID; reusing an ID replaces the notification.
      const nid = id || crypto.randomUUID();
      const o = structuredClone(withoutBitmaps(options));
      if (displayable(o)) {
        s.notifications.set(nid, o);
        s.shown.push({ id: nid, options: structuredClone(o) });
      }
      return nid;
    }),
    update: api('notifications', 'update', (id: string, options: Options) => {
      // notifications/image-urls: an image that doesn't load fails the call even when there
      // is no such notification.
      loadImages(b, options);
      if (bitmapWithData(options)) return undefined;
      const cur = s.notifications.get(id);
      if (!cur || refusedOnUpdate(options)) return false;
      options = withoutBitmaps(options);
      // notifications/update-fields, notifications/priority: the type changes first, then what
      // the options bring has to fit it. A refused update is false and changes nothing. An
      // update can leave a notification without what create needs (a list without items).
      const next: Options = { ...cur, ...structuredClone(options) };
      if (!allowed({ ...options, type: next.type })) return false;
      s.notifications.set(id, next);
      return true;
    }),
    clear: api('notifications', 'clear', (id: string) => {
      if (s.notificationsBlocked) throw new Error('Unknown error.');
      if (!s.notifications.delete(id)) return false;
      // notifications/lifecycle: clearing fires onClosed with byUser false.
      b.event('notifications.onClosed').dispatch(id, false);
      return true;
    }),
    getAll: api('notifications', 'getAll', () => {
      if (s.notificationsBlocked) throw new Error('Unknown error.');
      // notifications/update-fields: listed in order of their IDs, not of creation.
      return Object.fromEntries([...s.notifications.keys()].sort().map((k) => [k, true]));
    }),
    getPermissionLevel: api('notifications', 'getPermissionLevel', () => (s.notificationsBlocked ? 'denied' : 'granted')),
    onClicked: b.event('notifications.onClicked'),
    onClosed: b.event('notifications.onClosed'),
    onButtonClicked: b.event('notifications.onButtonClicked'),
  };
}

/** The user pins or unpins the toolbar button (action/user-settings). */
export function pinAction(b: Browser, s: UiState, pinned: boolean) {
  if (s.onToolbar === pinned) return;
  s.onToolbar = pinned;
  b.event('action.onUserSettingsChanged').dispatch({ isOnToolbar: pinned });
}

/**
 * The user clicks a notification's body or one of its buttons (notifications/click):
 * onClicked(id) or onButtonClicked(id, index), inside a user gesture. The notification stays.
 */
export function clickNotification(b: Browser, id: string, buttonIndex?: number) {
  b.contexts.withGesture(() => {
    if (buttonIndex === undefined) b.event('notifications.onClicked').dispatch(id);
    else b.event('notifications.onButtonClicked').dispatch(id, buttonIndex);
  });
}

/**
 * The user blocks or unblocks the extension's notifications (the popup gear's inline
 * settings, notifications/settings): onPermissionLevelChanged, then blocking closes every
 * open notification (onClosed, byUser false). Unblocking isn't recorded: in Chrome a blocked
 * extension shows no popup to unblock from.
 */
export function setNotificationsBlocked(b: Browser, s: UiState, blocked: boolean) {
  if (s.notificationsBlocked === blocked) return;
  s.notificationsBlocked = blocked;
  b.event('notifications.onPermissionLevelChanged').dispatch(blocked ? 'denied' : 'granted');
  if (!blocked) return;
  for (const id of [...s.notifications.keys()]) {
    s.notifications.delete(id);
    b.event('notifications.onClosed').dispatch(id, false);
  }
}

/** Badge colors: '#rgb', '#rrggbb', 'rgb()/rgba()' strings, or [r, g, b, a]. */
export function parseColor(c: string | number[]): RGBA {
  if (Array.isArray(c)) return [c[0], c[1], c[2], c[3] ?? 255] as RGBA;
  const s = c.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(s);
  if (m) return [...m[1]].map((h) => parseInt(h + h, 16)).concat(255) as RGBA;
  m = /^#([0-9a-f]{6})$/.exec(s);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16)).concat(255) as RGBA;
  m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(s);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 255 : Math.round(Number(m[4]) * 255)];
  throw new Error('The color specification could not be parsed.');
}

/** chrome.action, verified by cases/action/badge-title-popup. Per-tab values override the global one. */
export function createActionApi(b: Browser, s: UiState, strip: TabStrip) {
  const api = b.api.bind(b);
  const scope = (tabId?: number): Scope => {
    if (tabId === undefined) return 'default';
    strip.tab(tabId); // "No tab with id: N."
    return tabId;
  };
  const read = <T>(m: Map<Scope, T>, d: { tabId?: number } | undefined, dflt: () => T): T => {
    const k = scope(d?.tabId);
    return (m.has(k) ? m.get(k) : m.has('default') ? m.get('default') : dflt()) as T;
  };
  const write = <T>(m: Map<Scope, T>, tabId: number | undefined, v: T | undefined) => {
    const k = scope(tabId);
    if (v === undefined || (k !== 'default' && v === ('' as unknown))) m.delete(k);
    else m.set(k, v);
  };
  const setEnabled = (tabId: number | undefined, on: boolean) => {
    // (null is no tabId: action/disable-tab's disable(null).)
    const k = scope(tabId ?? undefined);
    const now = s.enabled.has(k) ? s.enabled.get(k) : (s.enabled.get('default') ?? true);
    if (now !== on) s.enabled.set(k, on);
  };
  // action/disable-tab: a new document in a tab (a navigation, also one that fails, or a reload; not a
  // fragment change) drops everything set for that tab: enabled state, popup, title, badge text and colors.
  b.documentHooks.push((t) => {
    for (const m of [s.enabled, s.popup, s.title, s.badgeText, s.badgeColor, s.badgeTextColor] as Array<Map<Scope, unknown>>) m.delete(t.id);
  });
  const manifestAction = () => (b.manifest.action ?? {}) as { default_title?: string; default_popup?: string };
  // action/icon-path: setIcon doesn't check the tab (a missing one succeeds), unlike the badge setters.
  const setIcon = api('action', 'setIcon', (d: { path?: string | Record<string, string>; imageData?: unknown; tabId?: number }) => {
    if (d.path !== undefined && b.options.extensionRoot) {
      const paths = typeof d.path === 'string' ? [d.path] : Object.values(d.path);
      for (const p of paths) {
        if (!existsSync(join(b.options.extensionRoot, p.replace(/^\//, '')))) throw new Error(`Failed to set icon '${p}': Failed to fetch`);
      }
    }
    return undefined;
  });
  const popupUrl = (p: string) => (p ? `chrome-extension://${b.extensionId}/${p.replace(/^\//, '')}` : '');
  return {
    setBadgeText: api('action', 'setBadgeText', (d: { text?: string; tabId?: number }) => write(s.badgeText, d.tabId, d.text)),
    // declarativeNetRequest/feedback: with displayActionCountAsBadgeText, a tab without its own
    // badge text shows how many rules matched in it.
    getBadgeText: api('action', 'getBadgeText', (d: { tabId?: number }) => {
      const count = d.tabId !== undefined && b.rules?.countAsBadge ? b.rules.actionCount.get(d.tabId) : undefined;
      if (count && !s.badgeText.has(d.tabId!)) return String(count);
      return read(s.badgeText, d, () => '');
    }),
    setBadgeBackgroundColor: api('action', 'setBadgeBackgroundColor', (d: { color: string | number[]; tabId?: number }) => write(s.badgeColor, d.tabId, parseColor(d.color))),
    getBadgeBackgroundColor: api('action', 'getBadgeBackgroundColor', (d: { tabId?: number }) => [...read(s.badgeColor, d, () => [0, 0, 0, 0] as RGBA)]),
    setBadgeTextColor: api('action', 'setBadgeTextColor', (d: { color: string | number[]; tabId?: number }) => write(s.badgeTextColor, d.tabId, parseColor(d.color))),
    getBadgeTextColor: api('action', 'getBadgeTextColor', (d: { tabId?: number }) => [...read(s.badgeTextColor, d, () => [0, 0, 0, 0] as RGBA)]),
    setTitle: api('action', 'setTitle', (d: { title: string; tabId?: number }) => {
      const k = scope(d.tabId);
      s.title.set(k, d.title);
    }),
    getTitle: api('action', 'getTitle', (d: { tabId?: number }) => read(s.title, d, () => manifestAction().default_title ?? b.manifest.name)),
    setPopup: api('action', 'setPopup', (d: { popup: string; tabId?: number }) => {
      s.popup.set(scope(d.tabId), popupUrl(d.popup));
    }),
    getPopup: api('action', 'getPopup', (d: { tabId?: number }) => read(s.popup, d, () => popupUrl(manifestAction().default_popup ?? ''))),
    // action/disable-tab: enable and disable do nothing when the tab (or the global state) already
    // reads that way; otherwise they store the value for that scope. So enable(tab) on an enabled
    // tab doesn't shield it from a later disable(), and enable(tab) after disable(tab) does.
    enable: api('action', 'enable', (tabId?: number) => setEnabled(tabId, true)),
    disable: api('action', 'disable', (tabId?: number) => setEnabled(tabId, false)),
    isEnabled: api('action', 'isEnabled', (tabId?: number) => read(s.enabled, { tabId }, () => true)),
    getUserSettings: api('action', 'getUserSettings', () => ({ isOnToolbar: s.onToolbar })),
    setIcon: Object.assign(
      (details: { path?: unknown; imageData?: unknown; tabId?: number }, ...rest: unknown[]) => {
        // action/icon-popup: neither path nor imageData is a synchronous error.
        if (details && typeof details === 'object' && details.path === undefined && details.imageData === undefined) {
          throw new Error('Either the path or imageData property must be specified.');
        }
        return setIcon(details, ...rest);
      },
      { [Symbol.for('webext-replica.unsupported')]: false },
    ),
    openPopup: api('action', 'openPopup', (options?: { windowId?: number }) => {
      let w = [...b.windows.values()].find((x) => x.focused);
      // action/open-popup-window: with a windowId (WINDOW_ID_CURRENT too), that window has to
      // exist and have the focus; it is its active tab that needs a popup.
      if (options?.windowId !== undefined) {
        w = options.windowId === -2 ? strip.resolveWindow(-2) : strip.window(options.windowId);
        if (!w.focused) throw new Error('Cannot show popup for an inactive window. To show the popup for this window, first call `chrome.windows.update` with `focused` set to true.');
      }
      if (!w) throw new Error('Could not find an active browser window.');
      const tabId = w.activeTabId;
      const popup = (tabId !== undefined && s.popup.get(tabId)) || s.popup.get('default') || popupUrl(manifestAction().default_popup ?? '');
      if (!popup) throw new Error('Extension does not have a popup on the active tab.');
      s.popupOpen = popup;
      // runtime/get-contexts-filters: the popup is a POPUP context until its window closes.
      b.popup = { url: popup, windowId: w.id, documentId: randomDocumentId() };
      return undefined;
    }),
    onClicked: b.event('action.onClicked'),
  };
}

/**
 * The user clicks the toolbar button with no popup set (commands/press, via _execute_action's
 * shortcut): action.onClicked with the focused window's active tab, inside a user gesture.
 * Returns false when there is a popup to open instead, or the action is disabled.
 */
export function clickActionButton(b: Browser, s: UiState, strip: TabStrip): boolean {
  const w = strip.resolveWindow(undefined);
  const tabId = w.activeTabId!;
  const popup = s.popup.get(tabId) ?? s.popup.get('default') ?? ((b.manifest.action as { default_popup?: string } | undefined)?.default_popup ?? '');
  if (popup) return false;
  if ((s.enabled.has(tabId) ? s.enabled.get(tabId) : s.enabled.get('default')) === false) return false;
  const tab = strip.toTab(b.tabs.get(tabId)!);
  b.contexts.withGesture(() => b.event('action.onClicked').dispatch(tab));
  return true;
}

/** Normalized key chord: 'Control+Shift+y' and 'Ctrl+Shift+Y' are the same. */
const chord = (k: string) =>
  k
    .split('+')
    .map((p) => p.trim().toLowerCase().replace(/^control$/, 'ctrl').replace(/^command$/, 'ctrl'))
    .sort()
    .join('+');

/**
 * The user presses a key chord (commands/press): the manifest command it is the shortcut for
 * fires commands.onCommand with the active tab; _execute_action clicks the toolbar button.
 * Returns the command's name, or undefined if no command has that shortcut.
 */
export function pressShortcut(b: Browser, s: UiState, strip: TabStrip, keys: string): string | undefined {
  const cmds = (b.manifest.commands ?? {}) as Record<string, { suggested_key?: Record<string, string> }>;
  const name = Object.keys(cmds).find((n) => {
    const k = cmds[n].suggested_key;
    const shortcut = k?.linux ?? k?.default;
    return shortcut !== undefined && chord(shortcut) === chord(keys);
  });
  if (!name) return undefined;
  if (name === '_execute_action') {
    clickActionButton(b, s, strip);
    return name;
  }
  const w = strip.resolveWindow(undefined);
  const t = b.tabs.get(w.activeTabId!);
  b.contexts.withGesture(() => b.event('commands.onCommand').dispatch(name, t && strip.toTab(t)));
  return name;
}

/**
 * A key press no shortcut takes goes to the page in the focused window's active tab and gives
 * it user activation, so its history entry isn't skipped later (tabs/go-back-forward).
 */
export function userActivate(b: Browser, strip: TabStrip) {
  const t = b.tabs.get(strip.resolveWindow(undefined).activeTabId!);
  const entry = t?.history?.entries[t.history.index];
  if (entry) entry.activated = true;
}

/** chrome.notifications and chrome.action: what the user sees and clicks. */
import type { Browser } from './browser.js';
import { randomDocumentId, type TabStrip } from './tabs.js';
import { existsSync } from 'node:fs';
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

/**
 * Whether Chrome would display a notification. notifications/lifecycle: an incomplete one
 * (no icon or message, a list without items, progress out of range) still resolves with
 * its ID but is never shown or listed.
 */
function displayable(o: chrome.notifications.NotificationOptions): boolean {
  if (!o.type || o.title === undefined || o.message === undefined || !(o.iconUrl || (o as any).iconBitmap)) return false;
  if (o.type === 'list' && !o.items?.length) return false;
  if (o.type === 'image' && !(o.imageUrl || (o as any).imageBitmap)) return false;
  if (o.type === 'progress' && (o.progress === undefined || o.progress < 0 || o.progress > 100)) return false;
  return true;
}

export function createNotificationsApi(b: Browser, s: UiState) {
  const api = b.api.bind(b);
  return {
    create: api('notifications', 'create', (id: string | undefined, options: chrome.notifications.NotificationOptions) => {
      // notifications/settings: while blocked, create quietly shows nothing and gives no ID.
      if (s.notificationsBlocked) return undefined;
      // notifications/lifecycle: a generated ID is a random UUID; reusing an ID replaces the notification.
      const nid = id || crypto.randomUUID();
      const o = structuredClone(options);
      if (displayable(o)) {
        s.notifications.set(nid, o);
        s.shown.push({ id: nid, options: structuredClone(o) });
      }
      return nid;
    }),
    update: api('notifications', 'update', (id: string, options: chrome.notifications.NotificationOptions) => {
      const cur = s.notifications.get(id);
      if (!cur) return false;
      s.notifications.set(id, { ...cur, ...structuredClone(options) });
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
      return Object.fromEntries([...s.notifications.keys()].map((k) => [k, true]));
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
  const manifestAction = () => (b.manifest.action ?? {}) as { default_title?: string; default_popup?: string };
  const setIcon = api('action', 'setIcon', (d: { path?: string | Record<string, string>; imageData?: unknown; tabId?: number }) => {
    if (d.tabId !== undefined) strip.tab(d.tabId);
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
    enable: api('action', 'enable', (tabId?: number) => void s.enabled.set(scope(tabId), true)),
    disable: api('action', 'disable', (tabId?: number) => void s.enabled.set(scope(tabId), false)),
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
    openPopup: api('action', 'openPopup', () => {
      const w = [...b.windows.values()].find((x) => x.focused);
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

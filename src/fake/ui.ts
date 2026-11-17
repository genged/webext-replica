/** chrome.notifications and chrome.action: what the user sees and clicks. */
import type { Browser } from './browser.js';

export class UiState {
  notifications = new Map<string, chrome.notifications.NotificationOptions>();
  /** Every notification ever shown, in order. */
  shown: Array<{ id: string; options: chrome.notifications.NotificationOptions }> = [];
  badgeText = new Map<number | 'default', string>();
  badgeColor = new Map<number | 'default', string>();
  title = new Map<number | 'default', string>();
  popup = new Map<number | 'default', string>();
  nextNotification = 1;
}

export function createNotificationsApi(b: Browser, s: UiState) {
  return {
    create: b.plain('notifications.create', (idOrOptions: string | chrome.notifications.NotificationOptions, maybe?: chrome.notifications.NotificationOptions) => {
      const id = typeof idOrOptions === 'string' && idOrOptions ? idOrOptions : `notification-${s.nextNotification++}`;
      const options = (typeof idOrOptions === 'string' ? maybe : idOrOptions)!;
      s.notifications.set(id, structuredClone(options));
      s.shown.push({ id, options: structuredClone(options) });
      return id;
    }),
    update: b.plain('notifications.update', (id: string, options: chrome.notifications.NotificationOptions) => {
      const cur = s.notifications.get(id);
      if (!cur) return false;
      s.notifications.set(id, { ...cur, ...structuredClone(options) });
      return true;
    }),
    clear: b.plain('notifications.clear', (id: string) => s.notifications.delete(id)),
    getAll: b.plain('notifications.getAll', () => Object.fromEntries([...s.notifications.keys()].map((k) => [k, true]))),
    onClicked: b.event('notifications.onClicked'),
    onClosed: b.event('notifications.onClosed'),
    onButtonClicked: b.event('notifications.onButtonClicked'),
  };
}

export function createActionApi(b: Browser, s: UiState) {
  const key = (d?: { tabId?: number }) => (d?.tabId ?? 'default') as number | 'default';
  const getter = (m: Map<number | 'default', string>, dflt: () => string) => (d?: { tabId?: number }) => m.get(key(d)) ?? m.get('default') ?? dflt();
  return {
    setBadgeText: b.plain('action.setBadgeText', (d: { text?: string; tabId?: number }) => void s.badgeText.set(key(d), d.text ?? '')),
    getBadgeText: b.plain('action.getBadgeText', getter(s.badgeText, () => '')),
    setBadgeBackgroundColor: b.plain('action.setBadgeBackgroundColor', (d: { color: string; tabId?: number }) => void s.badgeColor.set(key(d), String(d.color))),
    setTitle: b.plain('action.setTitle', (d: { title: string; tabId?: number }) => void s.title.set(key(d), d.title)),
    getTitle: b.plain('action.getTitle', getter(s.title, () => b.manifest.name)),
    setPopup: b.plain('action.setPopup', (d: { popup: string; tabId?: number }) => void s.popup.set(key(d), d.popup)),
    getPopup: b.plain('action.getPopup', getter(s.popup, () => ((b.manifest.action as any)?.default_popup ? `chrome-extension://${b.extensionId}/${(b.manifest.action as any).default_popup}` : ''))),
    onClicked: b.event('action.onClicked'),
  };
}

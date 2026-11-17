/**
 * A small extension used by the test suite: the kind of background code people write.
 */

/** Close tabs whose URL duplicates another tab in the same window, keeping the active one. */
export async function closeDuplicateTabs() {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const byUrl = new Map<string, chrome.tabs.Tab[]>();
  for (const t of tabs) byUrl.set(t.url!, [...(byUrl.get(t.url!) ?? []), t]);
  const close: number[] = [];
  for (const group of byUrl.values()) {
    if (group.length < 2) continue;
    const keep = group.find((t) => t.active) ?? group[0];
    for (const t of group) if (t !== keep) close.push(t.id!);
  }
  if (close.length) await chrome.tabs.remove(close);
}

// In-memory state: lost when the service worker shuts down.
let sessionCount = 0;

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'save-session') {
    sessionCount++;
    chrome.storage.session.set({ session: { count: sessionCount } }).then(() => sendResponse({ ok: true, inMemory: sessionCount }));
    return true;
  }
  if (msg?.type === 'count') {
    sendResponse({ inMemory: sessionCount });
    return;
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'remind') {
    chrome.notifications.create({ type: 'basic', title: 'Reminder', message: 'Time to tidy your tabs', iconUrl: 'icon.png' });
  }
});

chrome.tabs.onCreated.addListener(async () => {
  const { opened = 0 } = (await chrome.storage.local.get('opened')) as { opened?: number };
  await chrome.storage.local.set({ opened: opened + 1 });
});

chrome.action.onClicked.addListener(() => closeDuplicateTabs());

/**
 * Tab Tidy's service worker.
 *  - Clicking the toolbar button closes duplicate tabs in the current window.
 *  - With "auto" mode on, a tab that finishes loading a URL already open elsewhere
 *    in its window is closed.
 *  - The popup asks for stats over runtime messaging.
 */

export interface Stats {
  closed: number;
}

/** Close tabs that duplicate another tab's URL in the same window. Keeps the active one. */
export async function tidyWindow(windowId: number): Promise<number> {
  const tabs = await chrome.tabs.query({ windowId });
  const keep = new Map<string, chrome.tabs.Tab>();
  const close: number[] = [];
  for (const tab of tabs.sort((a, b) => a.index - b.index)) {
    const seen = keep.get(tab.url!);
    if (!seen) keep.set(tab.url!, tab);
    else if (tab.active) {
      close.push(seen.id!);
      keep.set(tab.url!, tab);
    } else close.push(tab.id!);
  }
  if (close.length) await chrome.tabs.remove(close);
  await addClosed(close.length);
  return close.length;
}

async function addClosed(n: number) {
  if (!n) return;
  const { closed = 0 } = (await chrome.storage.local.get('closed')) as Partial<Stats>;
  await chrome.storage.local.set({ closed: closed + n });
}

chrome.action.onClicked.addListener((tab) => {
  void tidyWindow(tab.windowId);
});

chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (change.status !== 'complete') return;
  const { auto = false } = (await chrome.storage.sync.get('auto')) as { auto?: boolean };
  if (!auto) return;
  const others = await chrome.tabs.query({ windowId: tab.windowId, url: tab.url });
  if (others.some((t) => t.id !== tabId)) {
    await chrome.tabs.remove(tabId);
    await addClosed(1);
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'stats') {
    chrome.storage.local.get('closed').then(({ closed = 0 }) => sendResponse({ closed }));
    return true; // keep the channel open for the async response
  }
});

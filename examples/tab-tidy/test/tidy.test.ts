import { expect, test } from 'vitest';
import { replica } from 'webext-replica';
import { tidyWindow } from '../src/background';

test('closes duplicates and keeps the active tab', async () => {
  const win = await replica.seed.window([
    { url: 'https://news.test/' },
    { url: 'https://mail.test/' },
    { url: 'https://news.test/', active: true },
  ]);

  expect(await tidyWindow(win.id)).toBe(1);

  const tabs = await chrome.tabs.query({ windowId: win.id });
  expect(tabs.map((t) => [t.index, t.url, t.active])).toEqual([
    [0, 'https://mail.test/', false],
    [1, 'https://news.test/', true], // indexes shifted after the close, as in Chrome
  ]);
  expect(await chrome.storage.local.get('closed')).toEqual({ closed: 1 });
});

test('clicking the toolbar button tidies the current window', async () => {
  await replica.seed.window([{ url: 'https://a.test/' }, { url: 'https://a.test/', active: true }]);
  await replica.user.clickAction();
  expect(await chrome.tabs.query({})).toHaveLength(1);
});

test('auto mode closes a tab once it finishes loading a duplicate URL', async () => {
  const win = await replica.seed.window([{ url: 'https://docs.test/' }]);
  await chrome.storage.sync.set({ auto: true });

  // The user opens a new tab: it loads (status "loading", then "complete"), then closes.
  await replica.user.openTab({ windowId: win.id, url: 'https://docs.test/' });

  expect(await chrome.tabs.query({ windowId: win.id })).toHaveLength(1);
  expect(await chrome.storage.local.get('closed')).toEqual({ closed: 1 });
});

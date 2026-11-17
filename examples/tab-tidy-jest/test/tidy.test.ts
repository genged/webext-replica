import { expect, test } from '@jest/globals';
import { replica } from 'webext-replica';
import { tidyWindow } from '../../tab-tidy/src/background';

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
    [1, 'https://news.test/', true],
  ]);
  expect(await chrome.storage.local.get('closed')).toEqual({ closed: 1 });
});

test('the toolbar button tidies the current window (via the service worker)', async () => {
  const win = await replica.seed.window([{ url: 'https://a.test/' }, { url: 'https://a.test/', active: true }]);
  await replica.user.clickAction();
  expect(await chrome.tabs.query({ windowId: win.id })).toHaveLength(1);
});

test('every test starts from a fresh browser', async () => {
  expect(await chrome.storage.local.get(null)).toEqual({});
  expect(await chrome.tabs.query({})).toEqual([]); // no windows until a test seeds or opens one
});

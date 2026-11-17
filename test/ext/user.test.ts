import { expect, test } from 'vitest';
import { replica } from '../../src/index.js';

test('user actions fire the same events as Chrome', async () => {
  const win = await replica.seed.window([{ url: 'https://a.test/' }, { url: 'https://b.test/' }, { url: 'https://c.test/' }]);
  const [a, b, c] = win.tabs;
  const moved: unknown[] = [];
  chrome.tabs.onMoved.addListener((id, info) => void moved.push([id, info.fromIndex, info.toIndex]));
  await replica.user.dragTab(a.id, { index: 2 });
  expect(moved).toEqual([[a.id, 0, 2]]);

  const activated: number[] = [];
  chrome.tabs.onActivated.addListener((info) => void activated.push(info.tabId));
  await replica.user.activateTab(c.id);
  await replica.user.closeTab(c.id); // c was active, now at index 1: its right neighbor (a) takes over
  expect(activated).toEqual([c.id, a.id]);
  expect((await chrome.tabs.query({ windowId: win.id })).map((t) => t.id)).toEqual([b.id, a.id]);
});

test('opening a tab loads it: loading, then complete', async () => {
  const win = await replica.seed.window();
  const updates: unknown[] = [];
  chrome.tabs.onUpdated.addListener((_id, info) => void updates.push(info));
  const tab = await chrome.tabs.create({ windowId: win.id, url: 'https://example.com/' });
  expect(tab).toMatchObject({ status: 'loading', url: '', pendingUrl: 'https://example.com/' });
  await replica.settle();
  expect(updates).toEqual([{ status: 'loading', url: 'https://example.com/' }, { status: 'complete' }]);
  expect(await chrome.tabs.get(tab.id!)).toMatchObject({ status: 'complete', title: 'example.com' });
});

test('clicking the action fires action.onClicked with the active tab', async () => {
  await replica.seed.window([{ url: 'https://dup.test/' }, { url: 'https://dup.test/', active: true }]);
  await replica.user.clickAction();
  expect(await chrome.tabs.query({})).toHaveLength(1);
});

test('seeded storage does not fire onChanged; API writes do', async () => {
  const changes: unknown[] = [];
  chrome.storage.onChanged.addListener((c, area) => void changes.push([area, c]));
  await replica.seed.storage({ local: { theme: 'dark' } });
  expect(await chrome.storage.local.get('theme')).toEqual({ theme: 'dark' });
  await chrome.storage.local.set({ theme: 'light' });
  expect(changes).toEqual([['local', { theme: { oldValue: 'dark', newValue: 'light' } }]]);
});

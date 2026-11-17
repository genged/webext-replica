import { expect, test } from 'vitest';
import { createReplica, replica } from '../../src/index.js';

const manifest = (permissions: string[], extra: Record<string, unknown> = {}) => ({ manifest_version: 3, name: 'x', version: '1', permissions, ...extra });

test('without "tabs", tabs carry no url or title unless a host permission covers them', async () => {
  const r = createReplica({ manifest: manifest([], { host_permissions: ['https://a.test/*'] }) });
  await r.seed.window([{ url: 'https://a.test/' }, { url: 'https://b.test/' }]);
  const tabs = await r.chrome.tabs.query({});
  expect(tabs[0]).toMatchObject({ url: 'https://a.test/', title: 'a.test' });
  expect(tabs[1].url).toBeUndefined();
  expect(tabs[1].title).toBeUndefined();
});

test('namespaces need their permission', () => {
  const r = createReplica({ manifest: manifest(['tabs']) });
  expect(r.chrome.storage).toBeUndefined();
  expect('storage' in r.chrome).toBe(false);
  r.permissions.grant(['storage']);
  expect(r.chrome.storage).toBeDefined();
});

test('replica.permissions.grant changes what tab objects expose', async () => {
  const win = await replica.seed.window([{ url: 'https://a.test/' }]);
  replica.permissions.revoke(['tabs', '<all_urls>']);
  expect((await chrome.tabs.get(win.tabs[0].id)).url).toBeUndefined();
  replica.permissions.grant(['tabs']);
  expect((await chrome.tabs.get(win.tabs[0].id)).url).toBe('https://a.test/');
});

test('permission prompts are answered by the simulated user', async () => {
  const r = createReplica({ manifest: manifest(['tabs'], { optional_permissions: ['bookmarks'] }) });
  const request = (permissions: string[]) => r.chrome.permissions.request({ permissions: permissions as any });
  // As in Chrome, request() needs a user gesture.
  await expect(request(['bookmarks'])).rejects.toThrow('This function must be called during a user gesture');
  await expect(r.user.gesture(() => request(['bookmarks']))).resolves.toBe(false);
  r.permissions.answerPrompt(true);
  await expect(r.user.gesture(() => request(['bookmarks']))).resolves.toBe(true);
  await expect(r.chrome.permissions.contains({ permissions: ['bookmarks'] })).resolves.toBe(true);
  await expect(r.user.gesture(() => request(['history']))).rejects.toThrow('Only permissions specified in the manifest may be requested.');
  expect(r.permissions.requests()).toHaveLength(2);
});

test('a listener for a user action has a gesture: requesting from action.onClicked works', async () => {
  // action.onClicked can't be recorded (no API clicks the toolbar button), so it stays unverified.
  const r = createReplica({ manifest: manifest(['tabs'], { optional_permissions: ['bookmarks'], action: {} }), allowUnverified: ['action.onClicked'] });
  r.permissions.answerPrompt(true);
  await r.seed.window();
  let granted: boolean | undefined;
  r.chrome.action.onClicked.addListener(async () => {
    granted = await r.chrome.permissions.request({ permissions: ['bookmarks'] });
  });
  await r.user.clickAction();
  expect(granted).toBe(true);
});

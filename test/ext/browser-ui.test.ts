import { expect, test } from 'vitest';
import { createReplica } from '../../src/index.js';

const manifest = {
  manifest_version: 3,
  name: 'ui',
  version: '1',
  permissions: ['contextMenus', 'tabGroups', 'scripting', 'offscreen', 'sidePanel', 'webNavigation'],
  host_permissions: ['<all_urls>'],
  commands: { 'open-thing': { description: 'Open', suggested_key: { default: 'Ctrl+Shift+O' } } },
  default_locale: 'en',
};

test('context menu clicks reach onClicked with the item and the tab', async () => {
  const r = createReplica({ manifest, });
  const win = await r.seed.window([{ url: 'https://a.test/' }]);
  const clicks: unknown[] = [];
  r.chrome.contextMenus.onClicked.addListener((info, tab) => void clicks.push([info, tab?.id]));
  r.chrome.contextMenus.create({ id: 'save', title: 'Save', contexts: ['selection'] });
  r.chrome.contextMenus.create({ id: 'on', title: 'On', type: 'checkbox', checked: false });
  await r.user.clickMenuItem('save', { selectionText: 'hi' });
  await r.user.clickMenuItem('on');
  expect(clicks).toEqual([
    [{ editable: false, frameId: 0, frameUrl: 'https://a.test/', menuItemId: 'save', pageUrl: 'https://a.test/', selectionText: 'hi' }, win.tabs[0].id],
    [{ checked: true, editable: false, frameId: 0, frameUrl: 'https://a.test/', menuItemId: 'on', pageUrl: 'https://a.test/', wasChecked: false }, win.tabs[0].id],
  ]);
});

test('commands come from the manifest; pressing one fires onCommand', async () => {
  const r = createReplica({ manifest, allowUnverified: ['commands.onCommand'] });
  await r.seed.window([{ url: 'https://a.test/' }]);
  expect(await r.chrome.commands.getAll()).toEqual([{ description: 'Open', name: 'open-thing', shortcut: 'Ctrl+Shift+O' }]);
  const pressed: string[] = [];
  r.chrome.commands.onCommand.addListener((name) => void pressed.push(name));
  await r.user.pressCommand('open-thing');
  expect(pressed).toEqual(['open-thing']);
});

test('tab groups: group, update, and pinning a tab takes it out', async () => {
  const r = createReplica({ manifest });
  const win = await r.seed.window([{ url: 'https://a.test/' }, { url: 'https://b.test/' }]);
  const groupId = await r.chrome.tabs.group({ tabIds: [win.tabs[1].id] });
  await r.chrome.tabGroups.update(groupId, { title: 'Work', color: 'blue' });
  expect(await r.chrome.tabGroups.query({ title: 'Work' })).toMatchObject([{ id: groupId, color: 'blue', windowId: win.id }]);
  await r.chrome.tabs.update(win.tabs[1].id, { pinned: true });
  expect((await r.chrome.tabs.get(win.tabs[1].id)).groupId).toBe(-1);
  expect(await r.chrome.tabGroups.query({})).toEqual([]);
});

test('scripting.executeScript runs the function and returns its result per frame', async () => {
  const r = createReplica({ manifest });
  const win = await r.seed.window([{ url: 'https://a.test/' }]);
  const [res] = await r.chrome.scripting.executeScript({ target: { tabId: win.tabs[0].id }, func: (x: number) => x * 2, args: [21] });
  expect(res).toMatchObject({ frameId: 0, result: 42 });
});

test('an offscreen document runs its page loader and answers messages', async () => {
  const r = createReplica({
    manifest,
    pages: {
      'offscreen.html': () => {
        r.chrome.runtime.onMessage.addListener((m, _s, reply) => void reply({ parsed: String(m).toUpperCase() }));
      },
    },
    background: () => ({}),
  });
  await r.worker.start();
  const reply = await r.worker.run(async () => {
    await r.chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['DOM_PARSER' as chrome.offscreen.Reason], justification: 'parse' });
    return r.chrome.runtime.sendMessage('hello');
  });
  expect(reply).toEqual({ parsed: 'HELLO' });
});

test('i18n reads messages given in the options', () => {
  const r = createReplica({ manifest, messages: { en: { greet: { message: 'Hi, $1!' } } } } as any);
  expect(r.chrome.i18n.getMessage('greet', 'Ada')).toBe('Hi, Ada!');
});

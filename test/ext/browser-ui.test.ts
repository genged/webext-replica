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

test('clicking a menu item a user could not click throws', async () => {
  const r = createReplica({ manifest });
  await r.seed.window([{ url: 'https://a.test/' }]);
  const clicks: unknown[] = [];
  r.chrome.contextMenus.onClicked.addListener((info) => void clicks.push([info.menuItemId, info.linkUrl]));
  const create = (props: object) => r.chrome.contextMenus.create({ title: 'x', ...props } as chrome.contextMenus.CreateProperties);
  create({ id: 'disabled', enabled: false });
  create({ id: 'hidden', visible: false });
  create({ id: 'elsewhere', documentUrlPatterns: ['https://b.test/*'] });
  create({ id: 'link', contexts: ['link'], targetUrlPatterns: ['https://l.test/*'] });
  create({ id: 'page' });
  create({ id: 'all', contexts: ['all'], targetUrlPatterns: ['https://nowhere.test/*'] });
  create({ id: 'selection', contexts: ['selection'], documentUrlPatterns: ['https://b.test/*'] });
  const click = (...args: Parameters<typeof r.user.clickMenuItem>) => r.user.clickMenuItem(...args);
  await expect(click('disabled')).rejects.toThrow('menu item disabled is disabled (enabled: false)');
  await expect(click('hidden')).rejects.toThrow('menu item hidden is hidden (visible: false)');
  await expect(click('elsewhere')).rejects.toThrow("documentUrlPatterns that don't match the page https://a.test/");
  await expect(click('link')).rejects.toThrow('has contexts ["link"], which a right-click on the page itself doesn\'t show');
  await expect(click('link', { linkUrl: 'https://other.test/' })).rejects.toThrow("targetUrlPatterns that don't match the link https://other.test/");
  await expect(click('page', { linkUrl: 'https://l.test/' })).rejects.toThrow('has contexts ["page"], which a right-click on a link doesn\'t show');
  await expect(click('selection', { selectionText: 'hi' })).rejects.toThrow("documentUrlPatterns that don't match the page");
  expect(clicks).toEqual([]);
  // The same items once a user could click them.
  await r.chrome.contextMenus.update('disabled', { enabled: true });
  await r.chrome.contextMenus.update('hidden', { visible: true });
  await r.chrome.contextMenus.update('elsewhere', { documentUrlPatterns: ['https://a.test/*'] });
  for (const id of ['disabled', 'hidden', 'elsewhere', 'page', 'all']) await click(id);
  await click('link', { linkUrl: 'https://l.test/x' });
  await click('all', { linkUrl: 'https://l.test/x' });
  expect(clicks).toEqual([['disabled', undefined], ['hidden', undefined], ['elsewhere', undefined], ['page', undefined], ['all', undefined], ['link', 'https://l.test/x'], ['all', 'https://l.test/x']]);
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

test('menu clicks on media, a frame, the toolbar button and a tab, and radio items', async () => {
  const r = createReplica({ manifest });
  const win = await r.seed.window([{ url: 'https://a.test/' }]);
  const clicks: unknown[] = [];
  r.chrome.contextMenus.onClicked.addListener((info) => void clicks.push(info));
  const create = (props: object) => r.chrome.contextMenus.create({ title: 'x', ...props } as chrome.contextMenus.CreateProperties);
  create({ id: 'img', contexts: ['image'], targetUrlPatterns: ['https://img.test/*'] });
  create({ id: 'frame', contexts: ['frame'], documentUrlPatterns: ['https://f.test/*'] });
  create({ id: 'action', contexts: ['action'] });
  create({ id: 'tab', contexts: ['tab'] });
  create({ id: 'r1', type: 'radio' });
  create({ id: 'r2', type: 'radio' });
  await r.user.clickMenuItem('img', { mediaType: 'image', srcUrl: 'https://img.test/a.png' });
  await expect(r.user.clickMenuItem('img', { mediaType: 'image', srcUrl: 'https://other.test/a.png' })).rejects.toThrow("targetUrlPatterns that don't match the image https://other.test/a.png");
  await expect(r.user.clickMenuItem('img')).rejects.toThrow('which a right-click on the page itself doesn\'t show');
  await r.user.clickMenuItem('frame', { frame: { frameId: 3, url: 'https://f.test/inner' } });
  await r.user.clickMenuItem('action', { on: 'action' });
  await expect(r.user.clickMenuItem('action', { on: 'tab' })).rejects.toThrow('which a right-click on a tab doesn\'t show');
  await r.user.clickMenuItem('tab', { on: 'tab' });
  await r.user.clickMenuItem('r2');
  await r.user.clickMenuItem('r1');
  expect(clicks).toEqual([
    { editable: false, frameId: 0, frameUrl: 'https://a.test/', mediaType: 'image', menuItemId: 'img', pageUrl: 'https://a.test/', srcUrl: 'https://img.test/a.png' },
    { editable: false, frameId: 3, frameUrl: 'https://f.test/inner', menuItemId: 'frame', pageUrl: 'https://a.test/' },
    { editable: false, menuItemId: 'action' },
    { editable: false, menuItemId: 'tab', pageUrl: 'https://a.test/' },
    // The first radio item of a run starts checked; a click checks one and unchecks the rest.
    { checked: true, editable: false, frameId: 0, frameUrl: 'https://a.test/', menuItemId: 'r2', pageUrl: 'https://a.test/', wasChecked: false },
    { checked: true, editable: false, frameId: 0, frameUrl: 'https://a.test/', menuItemId: 'r1', pageUrl: 'https://a.test/', wasChecked: false },
  ]);
  void win;
});

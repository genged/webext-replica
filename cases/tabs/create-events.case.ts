import { defineCase } from '../../harness/case.js';

/**
 * Every tabs event, in order, for creating tabs and windows.
 * Window focus is not observed here: headless Chrome's focus model differs from a desktop's.
 */
export default defineCase(
  'tabs/create-events',
  async (chrome, t) => {
    const win = await t.createWindow();
    for (const ev of [chrome.tabs.onCreated, chrome.tabs.onUpdated, chrome.tabs.onActivated, chrome.tabs.onHighlighted, chrome.tabs.onMoved, chrome.windows.onCreated]) t.listen(ev);
    const a = await chrome.tabs.create({ windowId: win.id, url: t.url('one.test'), active: true });
    await t.waitForLoad(a.id!);
    const b = await chrome.tabs.create({ windowId: win.id, url: t.url('two.test'), active: false, pinned: true });
    await t.waitForLoad(b.id!);
    const w2 = (await chrome.windows.create({ url: [t.url('three.test'), t.url('four.test')] }))!;
    for (const tab of w2.tabs!) await t.waitForLoad(tab.id!);
    const w3 = (await chrome.windows.create({ url: [t.url('five.test'), t.url('six.test'), t.url('seven.test')], focused: false }))!;
    for (const tab of w3.tabs!) await t.waitForLoad(tab.id!);
  },
  { ordering: { perTab: ['tabs.onUpdated'] } },
);

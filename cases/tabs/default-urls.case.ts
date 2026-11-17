import { defineCase } from '../../harness/case.js';

/** Tabs created without a URL, and with about:blank. */
export default defineCase('tabs/default-urls', async (chrome, t) => {
  const win = await t.createWindow();
  const a = await chrome.tabs.create({ windowId: win.id, active: false });
  await t.waitForLoad(a.id!);
  await chrome.tabs.get(a.id!);
  const b = await chrome.tabs.create({ windowId: win.id, url: 'about:blank', active: false });
  await t.waitForLoad(b.id!);
  await chrome.tabs.get(b.id!);
  const w = (await chrome.windows.create({}))!;
  await t.waitForLoad(w.tabs![0].id!);
  await chrome.windows.get(w.id!, { populate: true });
});

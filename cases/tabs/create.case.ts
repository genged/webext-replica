import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/create', async (chrome, t) => {
  const win = await t.createWindow();
  await t.createTabs(win.id!, 2);
  t.listen(chrome.tabs.onCreated);
  t.listen(chrome.tabs.onActivated);
  t.listen(chrome.tabs.onHighlighted);
  t.listen(chrome.tabs.onMoved);
  await chrome.tabs.create({ windowId: win.id, url: t.url('new.test'), active: false, index: 1 });
  await chrome.tabs.create({ windowId: win.id, url: t.url('new2.test'), active: true });
  await chrome.tabs.create({ windowId: win.id, url: t.url('new3.test'), index: 99, active: false });
  await t.settle();
  await chrome.tabs.query({ windowId: win.id });
});

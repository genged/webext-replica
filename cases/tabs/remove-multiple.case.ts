import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/remove-multiple', async (chrome, t) => {
  const win = await t.createWindow();
  const [a, b, c, d] = await t.createTabs(win.id!, 4);
  await t.quiet(() => chrome.tabs.update(b.id!, { active: true }));
  t.listen(chrome.tabs.onRemoved);
  t.listen(chrome.tabs.onActivated);
  await chrome.tabs.remove([a.id!, b.id!, d.id!]);
  await chrome.tabs.query({ windowId: win.id });
  await t.attempt(() => chrome.tabs.remove([c.id!, 987654321]));
  await chrome.tabs.query({ windowId: win.id });
});

import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/update-active', async (chrome, t) => {
  const win = await t.createWindow();
  const [a] = await t.createTabs(win.id!, 2);
  t.listen(chrome.tabs.onActivated);
  t.listen(chrome.tabs.onHighlighted);
  await chrome.tabs.update(a.id!, { active: true });
  await chrome.tabs.query({ windowId: win.id });
  await chrome.tabs.update(a.id!, { active: true });
});
